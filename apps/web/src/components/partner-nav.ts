import {
  Bell,
  Wallet,
  CalendarDays,
  ListChecks,
  NotebookPen,
  Settings,
  ClipboardList,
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

/** The owner's extra entry once a partner shares the workspace. */
export const OWNER_SHARED_NAV: NavEntry = PARTNER_NAV[3]!;
