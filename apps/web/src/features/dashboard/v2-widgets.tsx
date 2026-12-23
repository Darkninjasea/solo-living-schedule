import { Link } from 'react-router';
import { Sparkles } from 'lucide-react';
import type { DailySummaryWidgetData } from '@sls/shared';

/** V2: the day in a sentence, with the optimiser's offer to make it better. */
export function DailySummaryContent({ data }: { data: DailySummaryWidgetData }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[0.9375rem] leading-relaxed" data-testid="daily-summary">
        {data.text}
      </p>
      {data.suggestions > 0 ? (
        <Link
          to="/schedule?optimize=1"
          className="inline-flex items-center gap-2 self-start rounded-control bg-primary/12 px-3 py-1.5 text-sm font-medium text-foreground ring-1 ring-primary/20 ring-inset hover:bg-primary/18"
        >
          <Sparkles aria-hidden className="size-4" />
          {data.headline} Review them
        </Link>
      ) : (
        <p className="text-xs text-muted-foreground">{data.headline}</p>
      )}
    </div>
  );
}
