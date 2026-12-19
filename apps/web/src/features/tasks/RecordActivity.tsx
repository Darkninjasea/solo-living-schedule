import { useState, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, MessageSquare, Send } from 'lucide-react';
import { formatRelative, type HistoryEntryDTO } from '@sls/shared';
import { Button, Label, SegmentedControl, Skeleton, Spinner, Textarea, toast } from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { errorMessage } from '../../services/api';
import { messagesApi, schedulesApi, tasksApi } from '../../services/endpoints';
import { IS_CLAUDE } from '../../services/platform';

export type RecordView = 'details' | 'comments' | 'history';

/** Details, Comments and History for a saved schedule or task (not in the Claude edition). */
export function RecordTabs({
  value,
  onChange,
}: {
  value: RecordView;
  onChange: (v: RecordView) => void;
}) {
  if (IS_CLAUDE) return null;
  return (
    <SegmentedControl
      label="Show"
      size="sm"
      value={value}
      onValueChange={onChange}
      options={[
        { value: 'details', label: 'Details' },
        { value: 'comments', label: 'Comments' },
        { value: 'history', label: 'History' },
      ]}
    />
  );
}

const ACTION_WORDS: Record<HistoryEntryDTO['action'], string> = {
  created: 'created it',
  updated: 'changed it',
  moved: 'moved it',
  completed: 'completed it',
  reopened: 'reopened it',
  status: 'updated the status',
  deleted: 'deleted it',
};

/** Who changed what, newest first, with the old and new values. */
export function RecordHistory({ kind, id }: { kind: 'task' | 'schedule'; id: string }) {
  const { userId } = useAccess();
  const history = useQuery({
    queryKey: [kind === 'task' ? 'tasks' : 'occurrences', 'history', id],
    queryFn: () => (kind === 'task' ? tasksApi.history(id) : schedulesApi.history(id)),
  });
  if (history.isPending) return <Skeleton className="h-40" />;
  if (history.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {errorMessage(history.error)}
      </p>
    );
  }
  const items = history.data.items;
  if (items.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <History aria-hidden className="size-4" />
        No changes recorded yet. Changes made from now on show up here.
      </p>
    );
  }
  const now = new Date();
  return (
    <ol className="flex flex-col gap-4" aria-label="Change history">
      {items.map((e) => (
        <li key={e.id} className="border-l-2 border-border pl-3">
          <p className="text-sm">
            <span className="font-medium">
              {e.actor ? (e.actor.id === userId ? 'You' : e.actor.displayName) : 'Someone'}
            </span>{' '}
            <span className="text-muted-foreground">{ACTION_WORDS[e.action]}</span>
            <span className="text-xs text-muted-foreground/70">
              {' · '}
              <time dateTime={e.at} title={new Date(e.at).toLocaleString('en-PH')}>
                {formatRelative(new Date(e.at), now)}
              </time>
            </span>
          </p>
          {e.changes.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1 text-sm">
              {e.changes.map((c, i) => (
                <li key={`${c.field}-${i}`} className="text-muted-foreground">
                  <span className="text-foreground">{c.label}:</span>{' '}
                  {c.from && (
                    <span className="line-through decoration-muted-foreground/60">{c.from}</span>
                  )}
                  {c.from && c.to && <span aria-hidden> → </span>}
                  {c.from && c.to && <span className="sr-only"> changed to </span>}
                  {c.to && <span className="text-foreground">{c.to}</span>}
                  {!c.to && <span> (removed)</span>}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Comments on a schedule or task (the same discussion the Notes page shows). */
export function RecordComments({
  threadType,
  threadId,
}: {
  threadType: 'TASK' | 'SCHEDULE';
  threadId: string;
}) {
  const qc = useQueryClient();
  const { isPartner, can, userId } = useAccess();
  const mayPost = !isPartner || can('notes.add');
  const [body, setBody] = useState('');
  const key = ['messages', 'thread', threadType, threadId];
  const thread = useQuery({
    queryKey: key,
    queryFn: () => messagesApi.thread(threadType, threadId),
  });
  const send = useMutation({
    mutationFn: () => messagesApi.send({ threadType, threadId, body: body.trim() }),
    onSuccess: () => {
      setBody('');
      void qc.invalidateQueries({ queryKey: ['messages'] });
    },
    onError: (e) => toast.error("That comment wasn't sent", { description: errorMessage(e) }),
  });
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && body.trim()) {
      e.preventDefault();
      send.mutate();
    }
  };

  const now = new Date();
  return (
    <div className="flex flex-col gap-4">
      {thread.isPending ? (
        <Skeleton className="h-24" />
      ) : thread.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(thread.error)}
        </p>
      ) : thread.data.messages.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MessageSquare aria-hidden className="size-4" />
          No comments yet.
        </p>
      ) : (
        <ol className="flex flex-col gap-3" aria-label="Comments">
          {thread.data.messages.map((m) => (
            <li
              key={m.id}
              className="rounded-control border border-border bg-background/40 px-3 py-2"
            >
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {m.author.id === userId ? 'You' : m.author.displayName}
                </span>
                {' · '}
                <time dateTime={m.createdAt}>{formatRelative(new Date(m.createdAt), now)}</time>
                {m.editedAt && ' · edited'}
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap">{m.body}</p>
            </li>
          ))}
        </ol>
      )}
      {mayPost && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`comment-${threadId}`}>Add a comment</Label>
          <Textarea
            id={`comment-${threadId}`}
            value={body}
            maxLength={2000}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={onKey}
            placeholder="Ctrl+Enter to send"
          />
          <Button
            type="button"
            size="sm"
            className="self-end"
            disabled={!body.trim() || send.isPending}
            onClick={() => send.mutate()}
          >
            {send.isPending ? <Spinner label="Sending" /> : <Send aria-hidden />}
            Comment
          </Button>
        </div>
      )}
    </div>
  );
}
