import type { PartnerPermission, WorkspaceAccessDTO } from '@sls/shared';
import { useMe } from './useAuth';

const OWNER_FALLBACK: WorkspaceAccessDTO = {
  role: 'OWNER',
  workspaceId: '',
  ownerId: '',
  ownerName: '',
  partner: null,
  permissions: [],
  roleLabel: 'Owner',
};

/**
 * The signed-in person's place in the shared workspace. Screens use it to show only what the
 * person may do; the server checks every action again, whatever the screen shows.
 */
export function useAccess() {
  const me = useMe();
  const access = me.data?.access ?? OWNER_FALLBACK;
  const isPartner = access.role === 'PARTNER';
  return {
    access,
    isPartner,
    isOwner: !isPartner,
    userId: me.data?.user.id ?? '',
    /** Owners may do everything. */
    can: (permission: PartnerPermission) => !isPartner || access.permissions.includes(permission),
    /** The owner's name (shown to the partner). */
    ownerName: access.ownerName,
    /** Two people share this workspace: show who added and changed things. */
    shared: isPartner || access.partner !== null,
  };
}
