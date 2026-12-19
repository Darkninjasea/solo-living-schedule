import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Sparkles } from 'lucide-react';
import type { AiStatusDTO } from '@sls/shared';
import { Alert, cn } from '@sls/ui';
import { aiReady } from './ai-status';
import { IS_CLAUDE, IS_DEVICE } from '../../services/platform';

/** Says plainly why an AI feature can't run, and what still works. */
export function AiNotice({
  status,
  feature,
  className,
}: {
  status: AiStatusDTO | undefined;
  feature: string;
  className?: string;
}) {
  if (!status || aiReady(status)) return null;
  if (!status.available) {
    return (
      <Alert variant="info" className={className}>
        <Sparkles aria-hidden className="size-4" />
        <p>
          {IS_DEVICE
            ? `AI help runs only in the Claude version of this app, so ${feature} can't run here. Everything calculated from your records still works.`
            : IS_CLAUDE
              ? `Claude isn't available to this app right now, so ${feature} can't run. Everything calculated from your records still works.`
              : `No AI provider is set up on this server, so ${feature} can't run. Everything calculated from your records still works.`}
        </p>
      </Alert>
    );
  }
  return (
    <Alert variant="info" className={className}>
      <Sparkles aria-hidden className="size-4" />
      <p>
        AI features are off, so {feature} can't run.{' '}
        <Link
          to="/settings#ai"
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          Turn them on in Settings
        </Link>{' '}
        if you want help from {IS_CLAUDE ? 'Claude' : 'the AI'}.
      </p>
    </Alert>
  );
}

/** A small marker for anything written or estimated by an AI. */
export function AiTag({
  children = 'AI',
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/25 ring-inset',
        className,
      )}
    >
      <Sparkles aria-hidden className="size-3" />
      {children}
    </span>
  );
}

/** A panel section with a heading, used by the Phase 6 pages. */
export function Panel({
  title,
  description,
  action,
  children,
  className,
  id,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const autoId = useId();
  const headingId = id ? `${id}-title` : autoId;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('glass rounded-panel p-5 sm:p-6', className)}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={headingId} className="font-display text-lg font-semibold tracking-[-0.01em]">
            {title}
          </h2>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A compact label/value pair. */
export function Figure({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-display text-xl font-semibold tabular">{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
