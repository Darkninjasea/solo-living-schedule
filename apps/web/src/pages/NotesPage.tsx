import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Ellipsis,
  MessageSquareReply,
  NotebookPen,
  Pencil,
  Pin,
  PinOff,
  SmilePlus,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  NOTE_KIND_LABELS,
  NOTE_KINDS,
  REACTIONS,
  type MessageDTO,
  type NoteDTO,
  type NoteKind,
  type ThreadSummaryDTO,
  type ThreadType,
} from '@sls/shared';
import { noteInputSchema } from '@sls/validation';
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Switch,
  Textarea,
  cn,
  toast,
} from '@sls/ui';
import { PageTitle } from '../components/PageTitle';
import { useAccess } from '../hooks/useAccess';
import { useFormErrors } from '../hooks/useFormErrors';
import { errorMessage } from '../services/api';
import { messagesApi, notesApi } from '../services/endpoints';
import { IS_CLAUDE } from '../services/platform';
import { queryKeys } from '../services/query-client';

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));

interface ThreadKey {
  type: ThreadType;
  id: string | null;
}

/** `?thread=SCHEDULE:<id>` or `?thread=GENERAL` */
function parseThread(raw: string | null): ThreadKey | null {
  if (!raw) return null;
  const [type, id] = raw.split(':');
  if (!type || !['GENERAL', 'SCHEDULE', 'TASK', 'NOTE'].includes(type)) return null;
  if (type === 'GENERAL') return { type: 'GENERAL', id: null };
  return id ? { type: type as ThreadType, id } : null;
}
const threadParam = (t: ThreadKey) => (t.id ? `${t.type}:${t.id}` : t.type);
const sameThread = (a: ThreadKey, b: { threadType: ThreadType; threadId: string | null }) =>
  a.type === b.threadType && (a.id ?? null) === (b.threadId ?? null);

/** Notes, suggestions and instructions, and discussions by schedule, task or note. */
export function NotesPage() {
  const [params, setParams] = useSearchParams();
  const thread = parseThread(params.get('thread'));
  const tab = thread || params.get('tab') === 'messages' ? 'messages' : 'notes';
  const { isPartner, ownerName, access } = useAccess();

  useEffect(() => {
    document.title = 'Notes & messages · SOLO LIVING SCHEDULE';
  }, []);

  const go = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p, { replace: true });
  };

  if (IS_CLAUDE || (!isPartner && !access.partner)) {
    return (
      <div className="flex max-w-2xl flex-col gap-4">
        <PageTitle icon={NotebookPen}>Notes & messages</PageTitle>
        <p className="text-muted-foreground">
          Notes and messages are for a shared workspace. Invite your partner in Settings, under
          Partner, to start.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <PageTitle icon={NotebookPen}>Notes & messages</PageTitle>
          <p className="mt-3 text-muted-foreground">
            Shared between you and{' '}
            {isPartner ? ownerName : (access.partner?.displayName ?? 'your partner')}
          </p>
        </div>
        <SegmentedControl
          label="Show"
          value={tab}
          onValueChange={(v) =>
            go(v === 'messages' ? { tab: 'messages', note: null } : { tab: null, thread: null })
          }
          options={[
            { value: 'notes', label: 'Notes' },
            { value: 'messages', label: 'Messages' },
          ]}
        />
      </header>
      {tab === 'notes' ? (
        <NotesView
          focusId={params.get('note')}
          onReply={(note) => go({ thread: `NOTE:${note.id}`, note: null })}
        />
      ) : (
        <MessagesView
          selected={thread ?? { type: 'GENERAL', id: null }}
          onSelect={(t) => go({ thread: threadParam(t), tab: 'messages' })}
        />
      )}
    </div>
  );
}

// ── Notes ───────────────────────────────────────────────────────────────────

function NotesView({
  focusId,
  onReply,
}: {
  focusId: string | null;
  onReply: (n: NoteDTO) => void;
}) {
  const qc = useQueryClient();
  const { can, isPartner, userId, ownerName } = useAccess();
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [kind, setKind] = useState<'' | NoteKind>('');
  const [editing, setEditing] = useState<NoteDTO | null>(null);
  const [deleting, setDeleting] = useState<NoteDTO | null>(null);
  const notes = useQuery({
    queryKey: queryKeys.notes(status),
    queryFn: () => notesApi.list(status),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.notesAll });
    void qc.invalidateQueries({ queryKey: queryKeys.commandCenter });
  };
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof notesApi.update>[1] }) =>
      notesApi.update(id, patch),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: notesApi.remove,
    onSuccess: () => {
      toast.success('Note deleted');
      setDeleting(null);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    if (!focusId || !notes.data) return;
    document.getElementById(`note-${focusId}`)?.scrollIntoView({ block: 'center' });
  }, [focusId, notes.data]);

  const mayPost = !isPartner || can('notes.add') || can('routines.suggest');
  const list = (notes.data?.notes ?? []).filter((n) => !kind || n.kind === kind);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr] lg:items-start">
      {mayPost ? (
        <NoteComposer onPosted={refresh} />
      ) : (
        <p className="glass rounded-panel p-5 text-sm text-muted-foreground">
          Posting notes is turned off for your account. You can still read them.
        </p>
      )}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <SegmentedControl
            label="Which notes"
            size="sm"
            value={status}
            onValueChange={setStatus}
            options={[
              { value: 'open', label: 'Open' },
              { value: 'all', label: 'All' },
            ]}
          />
          <Select
            aria-label="Kind of note"
            value={kind}
            onChange={(e) => setKind(e.target.value as '' | NoteKind)}
            className="w-44"
          >
            <option value="">Every kind</option>
            {NOTE_KINDS.map((k) => (
              <option key={k} value={k}>
                {NOTE_KIND_LABELS[k]}
              </option>
            ))}
          </Select>
        </div>
        {notes.isPending ? (
          <Skeleton className="h-48" />
        ) : list.length === 0 ? (
          <p className="rounded-panel border border-dashed border-border p-6 text-muted-foreground">
            {status === 'open' ? 'No open notes.' : 'No notes yet.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {list.map((note) => {
              const mine = note.author.id === userId;
              const answerable = note.kind === 'SUGGESTION' && note.status === 'OPEN' && !isPartner;
              return (
                <li
                  key={note.id}
                  id={`note-${note.id}`}
                  className={cn(
                    'glass-spot rounded-panel p-4',
                    focusId === note.id && 'ring-2 ring-primary/60',
                    note.status !== 'OPEN' && 'opacity-80',
                  )}
                >
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        {note.important && (
                          <Star
                            aria-label="Important"
                            className="size-4 fill-warning text-warning"
                          />
                        )}
                        {note.pinned && (
                          <Pin aria-label="Pinned" className="size-3.5 text-primary" />
                        )}
                        <span className="font-medium">
                          {note.title ?? NOTE_KIND_LABELS[note.kind]}
                        </span>
                        {note.title && <Badge variant="muted">{NOTE_KIND_LABELS[note.kind]}</Badge>}
                        {note.status !== 'OPEN' && (
                          <Badge variant={note.status === 'DECLINED' ? 'outline' : 'success'}>
                            {note.status === 'DONE'
                              ? 'Done'
                              : note.status === 'ACCEPTED'
                                ? 'Accepted'
                                : 'Declined'}
                          </Badge>
                        )}
                      </p>
                      <p className="mt-2 text-sm leading-relaxed whitespace-pre-line">
                        {note.body}
                      </p>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {mine ? 'You' : note.author.displayName}, {when(note.createdAt)}
                        {note.schedule && `, about “${note.schedule.title}”`}
                        {note.task && `, about “${note.task.title}”`}
                        {note.resolvedBy &&
                          note.resolvedAt &&
                          `. ${note.status === 'DONE' ? 'Done' : note.status === 'ACCEPTED' ? 'Accepted' : 'Declined'} by ${
                            note.resolvedBy.id === userId ? 'you' : note.resolvedBy.displayName
                          }, ${when(note.resolvedAt)}`}
                      </p>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for this note`}>
                          <Ellipsis aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent>
                        <DropdownMenuItem
                          onSelect={() =>
                            update.mutate({ id: note.id, patch: { pinned: !note.pinned } })
                          }
                        >
                          {note.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                          {note.pinned ? 'Unpin' : 'Pin to top'}
                        </DropdownMenuItem>
                        {mine && (
                          <DropdownMenuItem onSelect={() => setEditing(note)}>
                            <Pencil aria-hidden />
                            Edit
                          </DropdownMenuItem>
                        )}
                        {(mine || !isPartner) && (
                          <DropdownMenuItem destructive onSelect={() => setDeleting(note)}>
                            <Trash2 aria-hidden />
                            Delete
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {answerable ? (
                      <>
                        <Button
                          size="sm"
                          onClick={() =>
                            update.mutate({ id: note.id, patch: { status: 'ACCEPTED' } })
                          }
                        >
                          <ThumbsUp aria-hidden />
                          Accept
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            update.mutate({ id: note.id, patch: { status: 'DECLINED' } })
                          }
                        >
                          <ThumbsDown aria-hidden />
                          Decline
                        </Button>
                      </>
                    ) : note.status === 'OPEN' && note.kind !== 'SUGGESTION' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => update.mutate({ id: note.id, patch: { status: 'DONE' } })}
                      >
                        <Check aria-hidden />
                        Mark done
                      </Button>
                    ) : note.status !== 'OPEN' && (note.kind !== 'SUGGESTION' || !isPartner) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => update.mutate({ id: note.id, patch: { status: 'OPEN' } })}
                      >
                        <Undo2 aria-hidden />
                        Reopen
                      </Button>
                    ) : note.kind === 'SUGGESTION' ? (
                      <span className="self-center text-xs text-muted-foreground">
                        Waiting for {ownerName}
                      </span>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => onReply(note)}>
                      <MessageSquareReply aria-hidden />
                      {note.replies > 0
                        ? `${note.replies} ${note.replies === 1 ? 'reply' : 'replies'}`
                        : 'Reply'}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <EditNoteDialog note={editing} onClose={() => setEditing(null)} onSaved={refresh} />
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        {deleting && (
          <DialogContent title="Delete this note?" size="sm">
            <DialogBody>
              <p className="text-sm text-muted-foreground">
                The note and its replies are removed for both of you.
              </p>
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                Keep note
              </Button>
              <Button
                variant="destructive"
                disabled={remove.isPending}
                onClick={() => remove.mutate(deleting.id)}
              >
                Delete note
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function NoteComposer({ onPosted }: { onPosted: () => void }) {
  const { can, isPartner, ownerName, access } = useAccess();
  const kinds = NOTE_KINDS.filter(
    (k) => !isPartner || (k === 'SUGGESTION' ? can('routines.suggest') : can('notes.add')),
  );
  const { errors, validate } = useFormErrors();
  const blank = { kind: kinds[0] ?? 'MESSAGE', title: '', body: '', important: false };
  const [form, setForm] = useState(blank);
  const post = useMutation({
    mutationFn: notesApi.create,
    onSuccess: () => {
      setForm({ ...blank, kind: form.kind });
      toast.success('Note posted');
      onPosted();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = validate(noteInputSchema, {
      kind: form.kind,
      title: form.title.trim() || null,
      body: form.body,
      important: form.important,
    });
    if (parsed) post.mutate(parsed);
  };
  const other = isPartner ? ownerName : (access.partner?.displayName ?? 'your partner');
  return (
    <form noValidate onSubmit={submit} className="glass flex flex-col gap-4 rounded-panel p-5">
      <h2 className="font-display font-semibold">New note</h2>
      <div className="flex flex-col gap-2">
        <Label htmlFor="note-kind">Kind</Label>
        <Select
          id="note-kind"
          value={form.kind}
          onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as NoteKind }))}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {NOTE_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
      </div>
      <Field
        id="note-title"
        label="Title (optional)"
        value={form.title}
        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        error={errors.title}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="note-body">Note</Label>
        <Textarea
          id="note-body"
          rows={4}
          value={form.body}
          placeholder={
            form.kind === 'SUGGESTION' ? `What would you suggest to ${other}?` : `For ${other}`
          }
          onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
          aria-invalid={Boolean(errors.body)}
          aria-describedby={errors.body ? 'note-body-error' : undefined}
        />
        {errors.body && (
          <p id="note-body-error" className="text-sm text-destructive">
            {errors.body}
          </p>
        )}
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch
          checked={form.important}
          onCheckedChange={(v) => setForm((f) => ({ ...f, important: v }))}
        />
        Important
      </label>
      <p className="text-xs text-muted-foreground">
        {form.kind === 'JOURNAL' && !form.important
          ? `Journal entries don't notify ${other}.`
          : `${other} gets a notification.`}
      </p>
      <Button type="submit" disabled={post.isPending}>
        Post note
      </Button>
    </form>
  );
}

function EditNoteDialog({
  note,
  onClose,
  onSaved,
}: {
  note: NoteDTO | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={note !== null} onOpenChange={(o) => !o && onClose()}>
      {note && <EditNoteBody key={note.id} note={note} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function EditNoteBody({
  note,
  onClose,
  onSaved,
}: {
  note: NoteDTO;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(note.title ?? '');
  const [body, setBody] = useState(note.body);
  const [important, setImportant] = useState(note.important);
  const save = useMutation({
    mutationFn: () =>
      notesApi.update(note.id, { title: title.trim() || null, body: body.trim(), important }),
    onSuccess: () => {
      toast.success('Note updated');
      onSaved();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <DialogContent title="Edit note">
      <DialogBody className="flex flex-col gap-4">
        <Field
          id="edit-note-title"
          label="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="edit-note-body">Note</Label>
          <Textarea
            id="edit-note-body"
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={important} onCheckedChange={setImportant} />
          Important
        </label>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!body.trim() || save.isPending} onClick={() => save.mutate()}>
          Save note
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ── Messages ────────────────────────────────────────────────────────────────

function MessagesView({
  selected,
  onSelect,
}: {
  selected: ThreadKey;
  onSelect: (t: ThreadKey) => void;
}) {
  const threads = useQuery({ queryKey: queryKeys.threads, queryFn: messagesApi.threads });
  const list: ThreadSummaryDTO[] = threads.data?.threads ?? [];
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr] lg:items-start">
      <nav aria-label="Discussions" className="glass rounded-panel p-2">
        {threads.isPending ? (
          <Skeleton className="h-32" />
        ) : (
          <ul className="flex flex-col gap-0.5">
            {list.map((t) => {
              const active = sameThread(selected, t);
              return (
                <li key={`${t.threadType}:${t.threadId ?? ''}`}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelect({ type: t.threadType, id: t.threadId })}
                    className={cn(
                      'w-full cursor-pointer rounded-control px-3 py-2 text-left',
                      active
                        ? 'bg-primary/10 shadow-[inset_0_0_0_1px_rgb(101_217_255/0.2)]'
                        : 'hover:bg-surface/60',
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      {t.threadType !== 'GENERAL' && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {t.threadType === 'SCHEDULE'
                            ? 'Schedule'
                            : t.threadType === 'TASK'
                              ? 'Task'
                              : 'Note'}
                        </span>
                      )}
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">
                      {t.lastMessage
                        ? `${t.lastMessage.author}: ${t.lastMessage.body}`
                        : 'No messages yet'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
      <ThreadView key={threadParam(selected)} thread={selected} />
    </div>
  );
}

function ThreadView({ thread }: { thread: ThreadKey }) {
  const qc = useQueryClient();
  const { can, isPartner, userId, ownerName } = useAccess();
  const [body, setBody] = useState('');
  const [editing, setEditing] = useState<MessageDTO | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const data = useQuery({
    queryKey: queryKeys.thread(thread.type, thread.id),
    queryFn: () => messagesApi.thread(thread.type, thread.id),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.thread(thread.type, thread.id) });
    void qc.invalidateQueries({ queryKey: queryKeys.threads });
  };
  const send = useMutation({
    mutationFn: (text: string) =>
      messagesApi.send({ threadType: thread.type, threadId: thread.id, body: text }),
    onSuccess: () => {
      setBody('');
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const react = useMutation({
    mutationFn: ({ id, emoji }: { id: string; emoji: string }) => messagesApi.react(id, emoji),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: messagesApi.remove,
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const edit = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => messagesApi.edit(id, text),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const count = data.data?.messages.length ?? 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [count]);

  const mayPost = !isPartner || can('notes.add');
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (body.trim()) send.mutate(body.trim());
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  const messages = useMemo(() => data.data?.messages ?? [], [data.data]);

  if (data.isError) {
    return <p className="glass rounded-panel p-5 text-destructive">{errorMessage(data.error)}</p>;
  }
  return (
    <section
      aria-label={data.data?.title ?? 'Discussion'}
      className="glass flex min-h-[24rem] flex-col rounded-panel"
    >
      <header className="border-b border-border/60 px-5 py-3">
        <h2 className="font-display font-semibold">{data.data?.title ?? ' '}</h2>
      </header>
      <ol className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4" aria-live="polite">
        {data.isPending ? (
          <Skeleton className="h-24" />
        ) : messages.length === 0 ? (
          <li className="text-sm text-muted-foreground">
            No messages yet. Start the conversation below.
          </li>
        ) : (
          messages.map((m) => {
            const mine = m.author.id === userId;
            return (
              <li
                key={m.id}
                className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}
              >
                <div
                  className={cn(
                    'group relative max-w-[min(32rem,85%)] rounded-panel px-4 py-2.5 text-sm leading-relaxed',
                    mine
                      ? 'bg-primary/12 shadow-[inset_0_0_0_1px_rgb(101_217_255/0.2)]'
                      : 'bg-surface/80',
                  )}
                >
                  {editing?.id === m.id ? (
                    <EditMessage
                      initial={m.body}
                      onCancel={() => setEditing(null)}
                      onSave={(text) => edit.mutate({ id: m.id, text })}
                    />
                  ) : (
                    <p className="whitespace-pre-line">{m.body}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>
                    {mine ? 'You' : m.author.displayName}, {when(m.createdAt)}
                    {m.editedAt && ' (edited)'}
                  </span>
                  {m.reactions.map((r) => (
                    <button
                      key={r.emoji}
                      type="button"
                      onClick={() => react.mutate({ id: m.id, emoji: r.emoji })}
                      title={r.people.join(', ')}
                      aria-pressed={r.mine}
                      aria-label={`${r.emoji} ${r.count}, from ${r.people.join(' and ')}`}
                      className={cn(
                        'cursor-pointer rounded-full border px-1.5 py-0.5 tabular',
                        r.mine
                          ? 'border-primary/50 bg-primary/10 text-foreground'
                          : 'border-border',
                      )}
                    >
                      {r.emoji} {r.count}
                    </button>
                  ))}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Message actions">
                        <SmilePlus aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <div className="flex gap-1 p-1" role="group" aria-label="React">
                        {REACTIONS.map((emoji) => (
                          <DropdownMenuItem
                            key={emoji}
                            className="justify-center px-2 text-base"
                            onSelect={() => react.mutate({ id: m.id, emoji })}
                          >
                            <span aria-label={`React with ${emoji}`}>{emoji}</span>
                          </DropdownMenuItem>
                        ))}
                      </div>
                      {mine && (
                        <>
                          <DropdownMenuItem onSelect={() => setEditing(m)}>
                            <Pencil aria-hidden />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem destructive onSelect={() => remove.mutate(m.id)}>
                            <Trash2 aria-hidden />
                            Delete message
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </li>
            );
          })
        )}
        <div ref={endRef} />
      </ol>
      {mayPost ? (
        <form onSubmit={submit} className="flex items-end gap-2 border-t border-border/60 p-3">
          <Label htmlFor="message-body" className="sr-only">
            Message
          </Label>
          <Textarea
            id="message-body"
            rows={2}
            value={body}
            placeholder="Write a message. Enter sends, Shift+Enter adds a line."
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={onKey}
          />
          <Button type="submit" disabled={!body.trim() || send.isPending}>
            Send
          </Button>
        </form>
      ) : (
        <p className="border-t border-border/60 p-4 text-sm text-muted-foreground">
          {ownerName} hasn't given your account permission to send messages.
        </p>
      )}
    </section>
  );
}

function EditMessage({
  initial,
  onCancel,
  onSave,
}: {
  initial: string;
  onCancel: () => void;
  onSave: (text: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <div className="flex min-w-64 flex-col gap-2">
      <Textarea
        aria-label="Edit message"
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!text.trim()} onClick={() => onSave(text.trim())}>
          Save
        </Button>
      </div>
    </div>
  );
}
