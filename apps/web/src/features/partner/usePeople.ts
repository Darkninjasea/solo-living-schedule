import type { PersonRef } from '@sls/shared';
import { useAccess } from '../../hooks/useAccess';
import { useMe } from '../../hooks/useAuth';

/**
 * The two people of the workspace, owner first, as choices for "For": the owner's value is ''
 * (stored as no assignee). Just one entry when nobody shares the workspace.
 */
export function useWorkspacePeople(): Array<{ id: string; value: string; name: string }> {
  const { access, isPartner, userId } = useAccess();
  const me = useMe();
  const partner = isPartner
    ? { id: userId, displayName: me.data?.user.displayName ?? 'Partner' }
    : access.partner;
  const ownerId = isPartner ? access.ownerId : userId;
  const ownerName = isPartner ? access.ownerName : (me.data?.user.displayName ?? 'Me');
  const people = [{ id: ownerId, value: '', name: isPartner ? ownerName : `${ownerName} (me)` }];
  if (partner) {
    people.push({
      id: partner.id,
      value: partner.id,
      name: isPartner ? `${partner.displayName} (me)` : partner.displayName,
    });
  }
  return people;
}

/** "You" for the signed-in person, their name for the other. */
export function usePersonName() {
  const { userId } = useAccess();
  return (p: PersonRef | null | undefined) =>
    p ? (p.id === userId ? 'you' : p.displayName) : null;
}
