import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Check, MessageSquarePlus, Send, Sparkles, Trash2, X } from 'lucide-react';
import {
  QUICK_QUESTIONS,
  type AssistantActionDTO,
  type AssistantMessageDTO,
  type QuickAnswerDTO,
  type QuickQuestionId,
} from '@sls/shared';
import { Badge, Button, Spinner, Textarea, cn, toast } from '@sls/ui';
import { PageHeader } from '../features/finance/finance-ui';
import { AiNotice, AiTag, Panel } from '../features/intelligence/ai-ui';
import { aiReady, useAiStatus } from '../features/intelligence/ai-status';
import { errorMessage } from '../services/api';
import { aiApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';

const STATUS_TEXT: Record<AssistantActionDTO['status'], string> = {
  PROPOSED: 'Waiting for you',
  CONFIRMED: 'Done',
  DISMISSED: 'Dismissed',
  FAILED: 'Could not be done',
};

export function AssistantPage() {
  const [params, setParams] = useSearchParams();
  const conversationId = params.get('c');
  const status = useAiStatus();
  const ready = aiReady(status.data);
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [quick, setQuick] = useState<QuickAnswerDTO | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const conversations = useQuery({
    queryKey: queryKeys.aiConversations,
    queryFn: async () => (await aiApi.conversations()).items,
  });
  const detail = useQuery({
    queryKey: queryKeys.aiConversation(conversationId ?? 'none'),
    queryFn: () => aiApi.conversation(conversationId!),
    enabled: Boolean(conversationId),
  });
  const messages = conversationId ? (detail.data?.messages ?? []) : [];

  const send = useMutation({
    mutationFn: (message: string) => aiApi.chat(message, conversationId ?? undefined),
    onMutate: (message) => setPending(message),
    onSuccess: (res) => {
      setDraft('');
      qc.setQueryData(queryKeys.aiConversation(res.conversation.id), (old: typeof detail.data) => ({
        conversation: res.conversation,
        messages: [...(old?.messages ?? []), ...res.messages],
      }));
      void qc.invalidateQueries({ queryKey: queryKeys.aiConversations });
      if (res.conversation.id !== conversationId) setParams({ c: res.conversation.id });
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => setPending(null),
  });

  const remove = useMutation({
    mutationFn: (id: string) => aiApi.removeConversation(id),
    onSuccess: (_r, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.aiConversations });
      if (id === conversationId) setParams({});
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const ask = useMutation({
    mutationFn: (id: QuickQuestionId) => aiApi.quick(id),
    onSuccess: (res) => setQuick(res.answer),
    onError: (e) => toast.error(errorMessage(e)),
  });

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, pending]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (message && !send.isPending) send.mutate(message);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="AI Assistant"
        subtitle={`${IS_DEVICE ? 'The assistant' : IS_CLAUDE ? 'Claude' : 'It'} looks at your records before answering, and changes nothing until you confirm.`}
      />
      <AiNotice status={status.data} feature="the assistant" />

      <Panel
        title="Quick answers"
        description="Calculated straight from your records. No AI is used."
        action={<Calculator aria-hidden className="size-5 text-muted-foreground" />}
      >
        <div className="flex flex-wrap gap-2">
          {QUICK_QUESTIONS.map((q) => (
            <Button
              key={q.id}
              variant={quick?.id === q.id ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => ask.mutate(q.id)}
              disabled={ask.isPending}
            >
              {q.label}
            </Button>
          ))}
        </div>
        {quick && (
          <div className="mt-4 rounded-xl bg-surface/60 p-4" aria-live="polite">
            <p className="font-medium">{quick.title}</p>
            <ul className="mt-2 flex flex-col gap-1 text-sm">
              {quick.lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <Link
              to={quick.link}
              className="mt-3 inline-block text-sm text-primary hover:underline"
            >
              Open in the app
            </Link>
          </div>
        )}
      </Panel>

      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <nav aria-label="Conversations" className="glass rounded-panel p-3">
          <Button variant="ghost" className="w-full justify-start" onClick={() => setParams({})}>
            <MessageSquarePlus className="size-4" /> New conversation
          </Button>
          <ul className="mt-2 flex flex-col gap-0.5">
            {(conversations.data ?? []).map((c) => (
              <li key={c.id} className="group flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setParams({ c: c.id })}
                  aria-current={c.id === conversationId ? 'page' : undefined}
                  className={cn(
                    'min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-surface',
                    c.id === conversationId && 'bg-surface font-medium',
                  )}
                >
                  {c.title}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete “${c.title}”`}
                  className="opacity-60 group-hover:opacity-100"
                  onClick={() => remove.mutate(c.id)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
            {conversations.data?.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">No conversations yet.</li>
            )}
          </ul>
        </nav>

        <section
          aria-label="Conversation"
          className="glass flex min-h-[28rem] flex-col rounded-panel"
        >
          <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6" aria-live="polite">
            {messages.length === 0 && !pending && (
              <div className="mx-auto max-w-md py-10 text-center text-muted-foreground">
                <Sparkles aria-hidden className="mx-auto mb-3 size-7 text-primary" />
                <p>
                  Ask about your schedule, money, meals or habits, or ask it to set something up:
                  “What bills are due this week?”, “Add a task to renew my ID on Friday”.
                </p>
              </div>
            )}
            {messages.map((m) => (
              <Message key={m.id} message={m} />
            ))}
            {pending && (
              <>
                <Message
                  message={{
                    id: 'pending',
                    role: 'user',
                    content: pending,
                    lookedAt: [],
                    actions: [],
                    createdAt: '',
                  }}
                />
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Spinner className="size-4" label="Thinking" /> Looking at your records…
                </p>
              </>
            )}
            <div ref={endRef} />
          </div>
          <form
            onSubmit={submit}
            className="flex items-end gap-2 border-t border-border/60 p-3 sm:p-4"
          >
            <label htmlFor="assistant-message" className="sr-only">
              Message
            </label>
            <Textarea
              id="assistant-message"
              rows={2}
              value={draft}
              maxLength={2000}
              disabled={!ready}
              placeholder={ready ? 'Ask or tell the assistant…' : 'Turn on AI features to chat'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit(e);
                }
              }}
              className="min-h-11 flex-1 resize-none"
            />
            <Button
              type="submit"
              disabled={!ready || !draft.trim() || send.isPending}
              aria-label="Send"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
}

function Message({ message }: { message: AssistantMessageDTO }) {
  const mine = message.role === 'user';
  return (
    <div className={cn('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[46rem] rounded-2xl px-4 py-3',
          mine ? 'bg-primary/14 text-foreground ring-1 ring-primary/25' : 'bg-surface/70',
        )}
      >
        {!mine && <AiTag className="mb-2">Assistant</AiTag>}
        <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
        {!mine && message.lookedAt.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Looked at: {message.lookedAt.join(', ')}
          </p>
        )}
        {message.actions.length > 0 && (
          <ul className="mt-3 flex flex-col gap-2">
            {message.actions.map((a) => (
              <Proposal key={a.id} messageId={message.id} action={a} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Proposal({ messageId, action }: { messageId: string; action: AssistantActionDTO }) {
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const update = (m: AssistantMessageDTO) => {
    const id = params.get('c');
    if (!id) return;
    qc.setQueryData(
      queryKeys.aiConversation(id),
      (old: { messages: AssistantMessageDTO[] } | undefined) =>
        old ? { ...old, messages: old.messages.map((x) => (x.id === m.id ? m : x)) } : old,
    );
  };
  const confirm = useMutation({
    mutationFn: () => aiApi.confirm(messageId, action.id),
    onSuccess: (res) => {
      update(res.message);
      const done = res.message.actions.find((a) => a.id === action.id);
      if (done?.status === 'CONFIRMED') {
        toast.success(done.result ?? 'Done');
        void qc.invalidateQueries();
      }
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const dismiss = useMutation({
    mutationFn: () => aiApi.dismiss(messageId, action.id),
    onSuccess: (res) => update(res.message),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const busy = confirm.isPending || dismiss.isPending;
  return (
    <li className="rounded-xl border border-border/70 bg-background/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">{action.summary}</p>
        <Badge
          variant={
            action.status === 'CONFIRMED'
              ? 'success'
              : action.status === 'FAILED'
                ? 'destructive'
                : 'outline'
          }
        >
          {STATUS_TEXT[action.status]}
        </Badge>
      </div>
      {action.result && <p className="mt-1 text-sm text-muted-foreground">{action.result}</p>}
      {action.status === 'PROPOSED' && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={() => confirm.mutate()} disabled={busy}>
            <Check className="size-4" /> Confirm
          </Button>
          <Button size="sm" variant="ghost" onClick={() => dismiss.mutate()} disabled={busy}>
            <X className="size-4" /> Dismiss
          </Button>
        </div>
      )}
    </li>
  );
}
