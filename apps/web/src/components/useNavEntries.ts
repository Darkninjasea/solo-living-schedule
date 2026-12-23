import { MODULES } from '@sls/shared';
import { useAccess } from '../hooks/useAccess';
import { useMe } from '../hooks/useAuth';
import { IS_CLAUDE } from '../services/platform';
import { MODULE_ICONS } from './module-icons';
import {
  OWNER_SHARED_NAV,
  PARTNER_FINANCE_NAV,
  PARTNER_MODULE_NAV,
  PARTNER_NAV,
  SHARED_EXPENSES_NAV,
  TOGETHER_NAV,
  type NavEntry,
} from './partner-nav';

/** Every page this person can open, for search. The sidebar shows the same set in groups. */
export function useNavEntries(): NavEntry[] {
  const { isPartner, access, can } = useAccess();
  const me = useMe();
  if (isPartner) {
    return [
      ...PARTNER_NAV,
      SHARED_EXPENSES_NAV,
      ...(can('finance.manage') ? [PARTNER_FINANCE_NAV] : []),
      ...PARTNER_MODULE_NAV.filter((e) => can(e.permission)),
    ];
  }
  const connected = Boolean(access.partner || me.data?.partnerOf);
  return [
    ...MODULES.filter((m) => !(IS_CLAUDE && m.serverOnly)).map((m) => ({
      id: m.id,
      to: m.path,
      label: m.label,
      short: m.label,
      Icon: MODULE_ICONS[m.id],
    })),
    ...(connected ? [TOGETHER_NAV, SHARED_EXPENSES_NAV] : []),
    ...(access.partner ? [OWNER_SHARED_NAV] : []),
  ];
}
