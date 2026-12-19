import { Lock, Users } from 'lucide-react';
import { Badge, Label, cn } from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { useSharing, type Visibility } from './useSharing';

/** "Shared with Bea" or "Only me", for the schedule and task forms. */
export function VisibilityField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Visibility;
  onChange: (v: Visibility) => void;
}) {
  const { mode, otherName } = useSharing();
  if (mode === 'none') return null;
  if (mode === 'always') {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Users aria-hidden className="size-4 shrink-0 text-primary" />
        Everything you add here is shared with {otherName}.
      </p>
    );
  }
  const option = (v: Visibility, label: string, Icon: typeof Lock) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => onChange(v)}
      className={cn(
        'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-medium transition-colors',
        value === v
          ? 'bg-primary/15 text-primary shadow-[inset_0_0_0_1px_rgb(101_217_255/0.35)]'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
  return (
    <div className="flex flex-col gap-2">
      <Label id={`${id}-label`}>Who can see it</Label>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        className="flex gap-1 rounded-control border border-input bg-background/50 p-1 sm:max-w-sm"
      >
        {option('SHARED', `Shared with ${otherName}`, Users)}
        {option('PRIVATE', 'Only me', Lock)}
      </div>
      <p className="text-xs text-muted-foreground">
        {value === 'PRIVATE'
          ? `${otherName} won’t see it, get notified about it, or see it on the Together page.`
          : `${otherName} sees it on their timeline and gets the usual notifications.`}
      </p>
    </div>
  );
}

/**
 * V2: who sees a transaction. Money starts private; sharing it shows it to a partner allowed to
 * manage finances. A partner working in the owner's books always adds shared entries.
 */
export function MoneyVisibilityField({
  value,
  onChange,
}: {
  value: Visibility;
  onChange: (v: Visibility) => void;
}) {
  const { access, isPartner } = useAccess();
  if (isPartner) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Users aria-hidden className="size-4 shrink-0 text-primary" />
        What you add here is visible to {access.ownerName.split(' ')[0]}.
      </p>
    );
  }
  if (!access.partner) return null;
  const other = access.partner.displayName.split(' ')[0] || access.partner.displayName;
  const option = (v: Visibility, label: string, Icon: typeof Lock) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === v}
      onClick={() => onChange(v)}
      className={cn(
        'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-sm font-medium transition-colors',
        value === v
          ? 'bg-primary/15 text-primary shadow-[inset_0_0_0_1px_rgb(101_217_255/0.35)]'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
  return (
    <div className="flex flex-col gap-2">
      <Label id="tx-visibility-label">Who can see it</Label>
      <div
        role="radiogroup"
        aria-labelledby="tx-visibility-label"
        className="flex gap-1 rounded-control border border-input bg-background/50 p-1 sm:max-w-sm"
      >
        {option('PRIVATE', 'Only me', Lock)}
        {option('SHARED', `Shared with ${other}`, Users)}
      </div>
      <p className="text-xs text-muted-foreground">
        {value === 'PRIVATE'
          ? `${other} never sees it, even with permission to manage your finances.`
          : `${other} sees it only if you’ve allowed them to manage your finances.`}
      </p>
    </div>
  );
}

/** A small lock on private records, shown only when there is someone to keep them from. */
export function PrivateBadge({
  visibility,
  compact = false,
}: {
  visibility?: Visibility;
  compact?: boolean;
}) {
  const { mode } = useSharing();
  if (mode !== 'choose' || visibility !== 'PRIVATE') return null;
  if (compact) {
    return (
      <span className="inline-flex shrink-0 items-center" title="Private: only you see this">
        <Lock aria-hidden className="size-3" />
        <span className="sr-only">Private</span>
      </span>
    );
  }
  return (
    <Badge variant="outline" className="gap-1">
      <Lock aria-hidden className="size-3" />
      Private
    </Badge>
  );
}
