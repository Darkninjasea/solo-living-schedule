import { HeartHandshake, UserRound } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@sls/ui';
import { useMe } from '../../hooks/useAuth';
import { setSpace } from '../../services/space';

/**
 * Shown to someone who is a partner in another person's workspace: "My life" is their own
 * records; the other tab is that person's workspace, where they help within their permissions.
 */
export function SpaceSwitcher({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const me = useMe();
  const navigate = useNavigate();
  const partnerOf = me.data?.partnerOf;
  if (!partnerOf) return null;
  const space = me.data?.space ?? 'personal';
  const first = partnerOf.ownerName.split(' ')[0] ?? partnerOf.ownerName;

  const go = (next: 'personal' | 'workspace') => {
    if (next === space) return;
    setSpace(next);
    navigate('/', { replace: true });
  };

  const option = (value: 'personal' | 'workspace', label: string, Icon: typeof UserRound) => (
    <button
      type="button"
      role="radio"
      aria-checked={space === value}
      onClick={() => go(value)}
      className={cn(
        'flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-sm font-medium transition-colors',
        space === value
          ? 'bg-primary/15 text-primary shadow-[inset_0_0_0_1px_rgb(101_217_255/0.35)]'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <div
      role="radiogroup"
      aria-label="Whose life you’re looking at"
      className={cn(
        'flex gap-1 rounded-control border border-input bg-background/50 p-1',
        className,
      )}
    >
      {option('personal', compact ? 'Me' : 'My life', UserRound)}
      {option('workspace', compact ? first : `${first}’s`, HeartHandshake)}
    </div>
  );
}
