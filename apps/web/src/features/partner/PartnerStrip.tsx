import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { NotebookPen } from 'lucide-react';
import { Button } from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { commandCenterApi } from '../../services/endpoints';
import { IS_CLAUDE } from '../../services/platform';
import { queryKeys } from '../../services/query-client';

/** The owner's dashboard: what his partner has left for him, when she shares the workspace. */
export function PartnerStrip() {
  const { access, isPartner } = useAccess();
  const enabled = !IS_CLAUDE && !isPartner && access.partner !== null;
  const center = useQuery({
    queryKey: queryKeys.commandCenter,
    queryFn: commandCenterApi.get,
    enabled,
  });
  if (!enabled || !center.data) return null;
  const { open, important, suggestionsWaiting } = center.data.notes;
  const name = access.partner!.displayName;
  const parts = [
    suggestionsWaiting > 0 &&
      `${suggestionsWaiting} ${suggestionsWaiting === 1 ? 'suggestion waits' : 'suggestions wait'} for your answer`,
    important > 0 && `${important} important`,
    `${open} open ${open === 1 ? 'note' : 'notes'}`,
  ].filter(Boolean);
  return (
    <section
      aria-label={`From ${name}`}
      className="glass flex flex-wrap items-center gap-3 rounded-panel px-5 py-3"
    >
      <span className="icon-chip grid size-8 place-items-center rounded-control">
        <NotebookPen aria-hidden className="size-4" />
      </span>
      <p className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{name} is helping with your schedule.</span>{' '}
        <span className="text-muted-foreground">{parts.join(', ')}.</span>
      </p>
      <Button asChild size="sm" variant="outline">
        <Link to="/notes">Notes & messages</Link>
      </Button>
    </section>
  );
}
