import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Check,
  ListPlus,
  ReceiptText,
  Send,
  Sparkles,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  QUICK_QUESTIONS,
  type AssistantActionDTO,
  type AssistantMessageDTO,
  type QuickAnswerDTO,
  type QuickQuestionId,
} from '@sls/shared';
import { Badge, Button, Textarea, cn, toast } from '@sls/ui';
import { errorMessage } from '../../services/api';
import { aiApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { aiReady, useAiStatus } from './ai-status';
import { AiTag } from './ai-ui';

const STATUS_TEXT: Record<AssistantActionDTO['status'], string> = {
  PROPOSED: 'Waiting for you',
  CONFIRMED: 'Done',
  DISMISSED: 'Dismissed',
  FAILED: 'Could not be done',
};

/** Ways in, one of each kind: a question about time, money and food, and something to set up. */
const STARTERS = [
  { text: 'What does my day look like?', Icon: CalendarClock },
  { text: 'What bills are due this week?', Icon: ReceiptText },
  { text: 'What can I cook tonight?', Icon: UtensilsCrossed },
  { text: 'Add a task to renew my ID on Friday', Icon: ListPlus },
] as const;

/** Answers worked out from the records themselves, with no AI. */
export function QuickAnswers() {
  const [quick, setQuick] = useState<QuickAnswerDTO | null>(null);
  const ask = useMutation({
    mutationFn: (id: QuickQuestionId) => aiApi.quick(id),
    onSuccess: (res) => setQuick(res.answer),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <>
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
        <div
          key={quick.id}
          className="mt-4 animate-rise-in rounded-xl border border-border bg-surface/50 p-4"
          aria-live="polite"
        >
          <p className="font-medium">{quick.title}</p>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {quick.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <Link to={quick.link} className="mt-3 inline-block text-sm text-primary hover:underline">
            Open in the app
          </Link>
        </div>
      )}
    </>
  );
}

function Orb({ busy = false }: { busy?: boolean }) {
  return (
    <span
      aria-hidden
      className="relative mx-auto grid size-16 place-items-center rounded-full bg-[radial-gradient(circle_at_35%_28%,#efe9ff,#a78bfa_32%,#4b3fd1_68%,#141a4d)] shadow-[0_0_50px_-6px_rgb(150_110_255/0.85)]"
    >
      {busy && (
        <span className="absolute inset-0 animate-now rounded-full bg-ai/50 [animation-iteration-count:3]" />
      )}
      <Sparkles className="relative size-6 text-white" />
    </span>
  );
}

/** One conversation: the messages, what the assistant proposes, and the box to write in. */
export function AssistantChat({
  conversationId,
  onConversation,
  className,
}: {
  conversationId: string | null;
  onConversation: (id: string) => void;
  className?: string;
}) {
  const status = useAiStatus();
  const ready = aiReady(status.data);
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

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
      if (res.conversation.id !== conversationId) onConversation(res.conversation.id);
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => setPending(null),
  });

  // The newest message comes into view inside the conversation; the page itself stays put.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, pending]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (message && !send.isPending) send.mutate(message);
  };

  return (
    <section aria-label="Conversation" className={cn('flex flex-col', className)}>
      <div
        ref={list}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6"
        aria-live="polite"
      >
        {messages.length === 0 && !pending && (
          <div className="mx-auto max-w-lg py-6 text-center">
            <Orb />
            <p className="mt-5 font-display text-xl font-semibold tracking-[-0.025em]">
              What can I help with?
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Ask about your schedule, money, meals or habits, or have something set up. Nothing
              changes until you confirm it.
            </p>
            {ready && (
              <ul className="stagger mt-6 grid gap-2 text-left sm:grid-cols-2">
                {STARTERS.map(({ text, Icon }) => (
                  <li key={text}>
                    <button
                      type="button"
                      onClick={() => send.mutate(text)}
                      className="glass-spot flex size-full min-h-14 cursor-pointer items-center gap-3 rounded-panel px-4 py-3 text-sm active:scale-[0.98]"
                    >
                      <Icon aria-hidden className="size-4 shrink-0 text-ai" />
                      {text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {messages.map((m) => (
          <Message key={m.id} message={m} conversationId={conversationId} />
        ))}
        {pending && (
          <>
            <Message
              conversationId={conversationId}
              message={{
                id: 'pending',
                role: 'user',
                content: pending,
                lookedAt: [],
                actions: [],
                createdAt: '',
              }}
            />
            <p className="flex items-center gap-3 text-sm text-muted-foreground">
              <span aria-hidden className="flex gap-1.5 rounded-full bg-ai/12 px-3 py-2.5">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="size-1.5 animate-typing rounded-full bg-ai"
                    style={{ animationDelay: `${i * 160}ms` }}
                  />
                ))}
              </span>
              Looking at your records…
            </p>
          </>
        )}
      </div>
      <form onSubmit={submit} className="flex items-end gap-2 border-t border-border/60 p-3 sm:p-4">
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
  );
}

function Message({
  message,
  conversationId,
}: {
  message: AssistantMessageDTO;
  conversationId: string | null;
}) {
  const mine = message.role === 'user';
  return (
    <div className={cn('flex animate-rise-in', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[46rem] rounded-2xl px-4 py-3',
          mine
            ? 'rounded-br-md bg-primary/14 text-foreground ring-1 ring-primary/30'
            : 'rounded-bl-md bg-ai/10 ring-1 ring-ai/25',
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
              <Proposal
                key={a.id}
                conversationId={conversationId}
                messageId={message.id}
                action={a}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Proposal({
  conversationId,
  messageId,
  action,
}: {
  conversationId: string | null;
  messageId: string;
  action: AssistantActionDTO;
}) {
  const qc = useQueryClient();
  const update = (m: AssistantMessageDTO) => {
    if (!conversationId) return;
    qc.setQueryData(
      queryKeys.aiConversation(conversationId),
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
