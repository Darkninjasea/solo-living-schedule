import { useAccess } from '../../hooks/useAccess';
import { useMe } from '../../hooks/useAuth';

export type Visibility = 'PRIVATE' | 'SHARED';

/**
 * V2: whether the person can choose who sees a schedule or task.
 * - choose: they have a partner (as owner, or as a partner looking at their own life)
 * - always: they're working in their partner's workspace, where everything is shared
 * - none: nobody to share with
 */
export function useSharing(): {
  mode: 'choose' | 'always' | 'none';
  otherName: string;
  /** What a new record starts as, the same rule as the server's */
  defaultVisibility: Visibility;
} {
  const me = useMe();
  const { access, isPartner } = useAccess();
  const first = (name: string) => name.split(' ')[0] || name;
  if (isPartner) {
    return { mode: 'always', otherName: first(access.ownerName), defaultVisibility: 'SHARED' };
  }
  if (access.partner) {
    return {
      mode: 'choose',
      otherName: first(access.partner.displayName),
      defaultVisibility: 'SHARED',
    };
  }
  const partnerOf = me.data?.partnerOf;
  if (partnerOf) {
    return { mode: 'choose', otherName: first(partnerOf.ownerName), defaultVisibility: 'PRIVATE' };
  }
  return { mode: 'none', otherName: '', defaultVisibility: 'SHARED' };
}
