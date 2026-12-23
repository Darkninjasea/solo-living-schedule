import {
  CalendarPlus,
  HandCoins,
  House,
  ListPlus,
  Moon,
  ReceiptText,
  Repeat,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { PartnerPermission } from '@sls/shared';

export interface CreateEntry {
  id: string;
  label: string;
  hint: string;
  /** The page opens its own form when it sees `new` in the address (useNewFromLink). */
  to: string;
  Icon: LucideIcon;
  /** What a partner needs; owners may do everything. */
  permission: PartnerPermission;
}

export const CREATE_ENTRIES: readonly CreateEntry[] = [
  {
    id: 'event',
    label: 'Event',
    hint: 'Put something on the calendar',
    to: '/schedule?new=event',
    Icon: CalendarPlus,
    permission: 'schedule.create',
  },
  {
    id: 'task',
    label: 'Task',
    hint: 'Something to get done',
    to: '/tasks?new=task',
    Icon: ListPlus,
    permission: 'tasks.assign',
  },
  {
    id: 'expense',
    label: 'Expense',
    hint: 'Money you spent',
    to: '/finance?new=expense',
    Icon: Wallet,
    permission: 'finance.manage',
  },
  {
    id: 'income',
    label: 'Income',
    hint: 'Money you received',
    to: '/finance?new=income',
    Icon: HandCoins,
    permission: 'finance.manage',
  },
  {
    id: 'bill',
    label: 'Bill',
    hint: 'A payment that comes back',
    to: '/bills?new=bill',
    Icon: ReceiptText,
    permission: 'finance.manage',
  },
  {
    id: 'habit',
    label: 'Habit',
    hint: 'Something to keep up',
    to: '/habits?new=habit',
    Icon: Repeat,
    permission: 'habits.manage',
  },
  {
    id: 'chore',
    label: 'Chore',
    hint: 'Housework on a schedule',
    to: '/household?new=chore',
    Icon: House,
    permission: 'household.manage',
  },
  {
    id: 'night',
    label: 'Night of sleep',
    hint: 'When you slept and woke up',
    to: '/sleep?new=night',
    Icon: Moon,
    permission: 'sleep.manage',
  },
];
