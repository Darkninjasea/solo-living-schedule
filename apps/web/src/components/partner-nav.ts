import type { ModuleId, PartnerPermission } from '@sls/shared';
import { MODULES } from '@sls/shared';
import { MODULE_ICONS } from './module-icons';
import {
  Bell,
  HeartHandshake,
  Wallet,
  CalendarDays,
  ListChecks,
  NotebookPen,
  Settings,
  ClipboardList,
  HandCoins,
  type LucideIcon,
} from 'lucide-react';

export interface NavEntry {
  id: string;
  to: string;
  label: string;
  /** Shorter label for the phone's bottom bar */
  short: string;
  Icon: LucideIcon;
  end?: boolean;
}

/** Everything the partner's account can open: the owner's other modules stay his. */
export const PARTNER_NAV: readonly NavEntry[] = [
  {
    id: 'center',
    to: '/',
    label: 'Command Center',
    short: 'Today',
    Icon: ClipboardList,
    end: true,
  },
  { id: 'together', to: '/together', label: 'Together', short: 'Together', Icon: HeartHandshake },
  { id: 'schedule', to: '/schedule', label: 'Schedule', short: 'Schedule', Icon: CalendarDays },
  { id: 'tasks', to: '/tasks', label: 'Tasks', short: 'Tasks', Icon: ListChecks },
  { id: 'notes', to: '/notes', label: 'Notes & messages', short: 'Notes', Icon: NotebookPen },
  {
    id: 'notifications',
    to: '/notifications',
    label: 'Notifications',
    short: 'Alerts',
    Icon: Bell,
  },
  { id: 'settings', to: '/settings', label: 'Settings', short: 'Settings', Icon: Settings },
];

/** Shown to the partner only with "Manage financial transactions". */
export const PARTNER_FINANCE_NAV: NavEntry = {
  id: 'finance',
  to: '/finance',
  label: 'Finance',
  short: 'Finance',
  Icon: Wallet,
};

/** V2: the pair's shared expenses, for both people (from either space). */
export const SHARED_EXPENSES_NAV: NavEntry = {
  id: 'shared-expenses',
  to: '/shared-expenses',
  label: 'Shared expenses',
  short: 'Split',
  Icon: HandCoins,
};

/** The owner's extra entries once a partner shares the workspace: Together, Notes & messages. */
export const TOGETHER_NAV: NavEntry = PARTNER_NAV[1]!;
export const OWNER_SHARED_NAV: NavEntry = PARTNER_NAV[4]!;

/**
 * V2: the owner's other modules a partner can open, each with the permission it needs. The
 * server checks every request again (partnerGate); this only decides what the menu shows.
 */
const MODULE_PERMISSIONS: ReadonlyArray<readonly [ModuleId, PartnerPermission]> = [
  ['meals', 'meals.manage'],
  ['recipes', 'meals.manage'],
  ['groceries', 'groceries.manage'],
  ['household', 'household.manage'],
  ['nutrition', 'nutrition.manage'],
  ['habits', 'habits.manage'],
  ['goals', 'habits.manage'],
  ['sleep', 'sleep.manage'],
  ['budget', 'finance.manage'],
  ['bills', 'finance.manage'],
  ['savings', 'finance.manage'],
  ['reports', 'analytics.view'],
];

export const PARTNER_MODULE_NAV: ReadonlyArray<NavEntry & { permission: PartnerPermission }> =
  MODULE_PERMISSIONS.map(([id, permission]) => {
    const m = MODULES.find((x) => x.id === id)!;
    return { id, to: m.path, label: m.label, short: m.label, Icon: MODULE_ICONS[id], permission };
  });

/** Which permission a module's page needs for a partner (undefined: owner only). */
export const PARTNER_PAGE_PERMISSION: Partial<Record<string, PartnerPermission>> =
  Object.fromEntries(PARTNER_MODULE_NAV.map((e) => [e.to, e.permission]));
