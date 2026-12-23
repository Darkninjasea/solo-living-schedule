import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, MessageSquarePlus, Trash2 } from 'lucide-react';
import { Button, cn, toast } from '@sls/ui';
import { PageHeader } from '../features/finance/finance-ui';
import { AiNotice, Panel } from '../features/intelligence/ai-ui';
import { useAiStatus } from '../features/intelligence/ai-status';
import { AssistantChat, QuickAnswers } from '../features/intelligence/assistant-chat';
import { errorMessage } from '../services/api';
import { aiApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';
import { IS_CLAUDE, IS_DEVICE } from '../services/platform';

export function AssistantPage() {
  const [params, setParams] = useSearchParams();
  const conversationId = params.get('c');
  const status = useAiStatus();
  const qc = useQueryClient();
  const conversations = useQuery({
    queryKey: queryKeys.aiConversations,
    queryFn: async () => (await aiApi.conversations()).items,
  });
  const remove = useMutation({
    mutationFn: (id: string) => aiApi.removeConversation(id),
    onSuccess: (_r, id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.aiConversations });
      if (id === conversationId) setParams({});
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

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
        <QuickAnswers />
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

        <AssistantChat
          key={conversationId ?? 'new'}
          conversationId={conversationId}
          onConversation={(id) => setParams({ c: id })}
          className="holo h-[min(46rem,78dvh)] min-h-[30rem] rounded-shell"
        />
      </div>
    </div>
  );
}
