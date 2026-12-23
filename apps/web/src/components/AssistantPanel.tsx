import { useState } from 'react';
import { Link } from 'react-router';
import { MessageSquarePlus } from 'lucide-react';
import { Button, Sheet, SheetContent } from '@sls/ui';
import { AiNotice } from '../features/intelligence/ai-ui';
import { useAiStatus } from '../features/intelligence/ai-status';
import { AssistantChat, QuickAnswers } from '../features/intelligence/assistant-chat';
import { useUiStore } from '../stores/ui';

/** The assistant beside whatever you are doing. Its conversations are the same as on its page. */
export default function AssistantPanel() {
  const open = useUiStore((s) => s.assistantOpen);
  const setOpen = useUiStore((s) => s.setAssistantOpen);
  const status = useAiStatus();
  const [conversation, setConversation] = useState<string | null>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="right"
        title="SOLO AI"
        description="Ask about your records, or have something set up."
        className="flex flex-col"
      >
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border pr-14 pl-5">
          <p className="font-display text-lg font-semibold tracking-[-0.02em]">SOLO AI</p>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Start a new conversation"
            className="ml-auto"
            disabled={!conversation}
            onClick={() => setConversation(null)}
          >
            <MessageSquarePlus aria-hidden />
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link to={conversation ? `/assistant?c=${conversation}` : '/assistant'}>Full page</Link>
          </Button>
        </header>
        <div className="max-h-[45%] shrink-0 overflow-y-auto border-b border-border p-4">
          <AiNotice status={status.data} feature="the assistant" className="mb-4" />
          <p className="mb-3 text-sm text-muted-foreground">
            Quick answers, straight from your records
          </p>
          <QuickAnswers />
        </div>
        <AssistantChat
          conversationId={conversation}
          onConversation={setConversation}
          className="min-h-0 flex-1"
        />
      </SheetContent>
    </Sheet>
  );
}
