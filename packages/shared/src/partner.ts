import type { NotificationType, OccurrenceDTO, PersonRef, TaskDTO } from './api-types.js';

/**
 * The shared partner workspace: one owner invites one partner, who works on the owner's
 * schedule, tasks and notes within the permissions the owner sets. Permissions are checked on
 * the server for every request; these definitions are shared so screens can explain them.
 */

export const WORKSPACE_ROLES = ['OWNER', 'PARTNER'] as const;
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number];

export interface PermissionDefinition {
  key: PartnerPermission;
  label: string;
  description: string;
  defaultAllowed: boolean;
  /** Locked permissions can never be given to a partner. */
  locked?: boolean;
}

export const PARTNER_PERMISSION_KEYS = [
  'schedule.view',
  'schedule.create',
  'schedule.edit',
  'schedule.reschedule',
  'schedule.delete',
  'reminders.manage',
  'tasks.assign',
  'tasks.progress',
  'notes.add',
  'productivity.view',
  'routines.suggest',
  'events.view',
  'challenges.join',
  'expenses.share',
  'finance.manage',
  'meals.manage',
  'groceries.manage',
  'nutrition.manage',
  'sleep.manage',
  'habits.manage',
  'household.manage',
  'analytics.view',
  'ai.access',
  'security.manage',
  'account.delete',
  'system.settings',
] as const;
export type PartnerPermission = (typeof PARTNER_PERMISSION_KEYS)[number];

export const PARTNER_PERMISSIONS: readonly PermissionDefinition[] = [
  {
    key: 'schedule.view',
    label: 'View daily schedule',
    description: "Today's events and routines.",
    defaultAllowed: true,
  },
  {
    key: 'schedule.create',
    label: 'Create schedules',
    description: 'Add events and routines to your calendar.',
    defaultAllowed: true,
  },
  {
    key: 'schedule.edit',
    label: 'Edit schedules',
    description: 'Change titles, times, details, status and routine steps.',
    defaultAllowed: true,
  },
  {
    key: 'schedule.reschedule',
    label: 'Reschedule activities',
    description: 'Move one occurrence to another time or day.',
    defaultAllowed: true,
  },
  {
    key: 'schedule.delete',
    label: 'Delete schedules (with confirmation)',
    description: 'Delete events and routines; each deletion must be confirmed.',
    defaultAllowed: true,
  },
  {
    key: 'reminders.manage',
    label: 'Create and manage reminders',
    description: 'Set or change reminder times on events, routines and tasks.',
    defaultAllowed: true,
  },
  {
    key: 'tasks.assign',
    label: 'Create and assign tasks',
    description: 'Add tasks for you, with deadlines, priorities and instructions.',
    defaultAllowed: true,
  },
  {
    key: 'tasks.progress',
    label: 'Update task progress',
    description: 'Edit tasks and mark them done or not done.',
    defaultAllowed: true,
  },
  {
    key: 'notes.add',
    label: 'Add notes',
    description: 'Leave messages, suggestions, reminders and instructions.',
    defaultAllowed: true,
  },
  {
    key: 'productivity.view',
    label: 'View daily and weekly productivity',
    description: 'Tasks done, routine and habit consistency. Never health or sleep records.',
    defaultAllowed: true,
  },
  {
    key: 'routines.suggest',
    label: 'Suggest changes to routines',
    description: 'Send routine suggestions for you to accept or ignore.',
    defaultAllowed: true,
  },
  {
    key: 'events.view',
    label: 'View upcoming events',
    description: 'Your calendar beyond today.',
    defaultAllowed: true,
  },
  {
    key: 'challenges.join',
    label: 'Shared challenges',
    description: 'Start challenges with you and check in on them.',
    defaultAllowed: true,
  },
  {
    key: 'expenses.share',
    label: 'Shared expenses',
    description: 'Add expenses you split with each other and record settling up.',
    defaultAllowed: true,
  },
  {
    key: 'finance.manage',
    label: 'Manage finances',
    description: 'Income and expenses, bills, budgets and savings goals.',
    defaultAllowed: false,
  },
  {
    key: 'meals.manage',
    label: 'Manage meals',
    description: 'Plan meals and keep the recipe library.',
    defaultAllowed: false,
  },
  {
    key: 'groceries.manage',
    label: 'Manage groceries',
    description: 'Shopping lists and what’s in the pantry.',
    defaultAllowed: false,
  },
  {
    key: 'nutrition.manage',
    label: 'Manage nutrition records',
    description: 'Food and water logs and daily targets.',
    defaultAllowed: false,
  },
  {
    key: 'sleep.manage',
    label: 'Manage sleep records',
    description: 'Sleep logs, the sleep goal and bedtime reminders.',
    defaultAllowed: false,
  },
  {
    key: 'habits.manage',
    label: 'Manage habits and goals',
    description: 'Track habits and goals with you.',
    defaultAllowed: false,
  },
  {
    key: 'household.manage',
    label: 'Manage household chores',
    description: 'The chore list and who did what.',
    defaultAllowed: false,
  },
  {
    key: 'analytics.view',
    label: 'View reports',
    description: 'Weekly and monthly reports built from your records.',
    defaultAllowed: false,
  },
  {
    key: 'ai.access',
    label: 'Use the AI assistant',
    description:
      'Never available in your workspace: the AI assistant reads only its owner’s own records. Your partner has their own assistant in their own space, and the Command Center’s command box here, which follows these permissions.',
    defaultAllowed: false,
    locked: true,
  },
  {
    key: 'security.manage',
    label: 'Change account security settings',
    description: 'Never available to a partner: your password and devices stay yours.',
    defaultAllowed: false,
    locked: true,
  },
  {
    key: 'account.delete',
    label: "Delete the owner's account",
    description: 'Never available to a partner.',
    defaultAllowed: false,
    locked: true,
  },
  {
    key: 'system.settings',
    label: 'Modify system-wide settings',
    description: 'Never available to a partner: region, week start and AI settings stay yours.',
    defaultAllowed: false,
    locked: true,
  },
];

/** V2 partner roles: presets of permissions, or Custom (the owner's own choice). */
export const PARTNER_ROLES = ['PARTNER', 'VIEWER', 'HOUSEHOLD', 'CUSTOM'] as const;
export type PartnerRole = (typeof PARTNER_ROLES)[number];
export type PresetRole = Exclude<PartnerRole, 'CUSTOM'>;

const DEFAULT_KEYS = (): PartnerPermission[] =>
  PARTNER_PERMISSIONS.filter((p) => p.defaultAllowed && !p.locked).map((p) => p.key);

export const ROLE_PRESETS: Record<
  PresetRole,
  { label: string; description: string; permissions: readonly PartnerPermission[] }
> = {
  PARTNER: {
    label: 'Partner',
    description: 'Plans the days with you: schedule, tasks, reminders and notes.',
    permissions: DEFAULT_KEYS(),
  },
  VIEWER: {
    label: 'Viewer',
    description: 'Sees your shared schedule and tasks, and changes nothing.',
    permissions: ['schedule.view', 'events.view', 'productivity.view'],
  },
  HOUSEHOLD: {
    label: 'Household helper',
    description: 'Everything a Partner can do, plus meals, groceries and chores.',
    permissions: [...DEFAULT_KEYS(), 'meals.manage', 'groceries.manage', 'household.manage'],
  },
};

/** The preset these permissions match exactly, or CUSTOM. */
export function roleForPermissions(allowed: Record<PartnerPermission, boolean>): PartnerRole {
  for (const role of ['PARTNER', 'VIEWER', 'HOUSEHOLD'] as const) {
    const wanted = new Set(ROLE_PRESETS[role].permissions);
    if (PARTNER_PERMISSION_KEYS.every((k) => Boolean(allowed[k]) === wanted.has(k))) return role;
  }
  return 'CUSTOM';
}

export function roleLabel(role: PartnerRole, customName?: string | null): string {
  return role === 'CUSTOM' ? customName?.trim() || 'Custom role' : ROLE_PRESETS[role].label;
}

export const isPartnerPermission = (v: unknown): v is PartnerPermission =>
  typeof v === 'string' && (PARTNER_PERMISSION_KEYS as readonly string[]).includes(v);

export const LOCKED_PERMISSIONS = new Set<PartnerPermission>(
  PARTNER_PERMISSIONS.filter((p) => p.locked).map((p) => p.key),
);

/** Stored choices over the defaults; locked permissions are always false. */
export function resolvePermissions(
  stored: Array<{ permission: string; allowed: boolean }>,
): Record<PartnerPermission, boolean> {
  const byKey = new Map(stored.map((s) => [s.permission, s.allowed]));
  return Object.fromEntries(
    PARTNER_PERMISSIONS.map((p) => [
      p.key,
      p.locked ? false : (byKey.get(p.key) ?? p.defaultAllowed),
    ]),
  ) as Record<PartnerPermission, boolean>;
}

/** Who the signed-in person is in the workspace, sent with /auth/me. */
export interface WorkspaceAccessDTO {
  role: WorkspaceRole;
  workspaceId: string;
  /** The owner whose schedule the workspace is about */
  ownerId: string;
  ownerName: string;
  /** The partner, when there is one */
  partner: { id: string; displayName: string } | null;
  /** For a partner: what she may do. For the owner: everything. */
  permissions: PartnerPermission[];
  /** "Owner", or the partner's role ("Partner", "Household helper", a custom name). */
  roleLabel: string;
}

export interface PartnerDTO {
  id: string;
  email: string;
  displayName: string;
  status: 'ACTIVE' | 'REVOKED';
  joinedAt: string;
  revokedAt: string | null;
  lastLoginAt: string | null;
}

export interface InvitationDTO {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
  expiresAt: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  /** LINK: the owner shares the link; EMAIL: the server emailed it. */
  delivery: InvitationDelivery;
  emailSentAt: string | null;
}

export const WORKSPACE_TYPES = ['SOLO', 'PARTNER'] as const;
export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];
export const INVITATION_DELIVERIES = ['LINK', 'EMAIL'] as const;
export type InvitationDelivery = (typeof INVITATION_DELIVERIES)[number];

export interface WorkspaceResponse {
  workspaceId: string;
  /** The partner's role and, for CUSTOM, its name. */
  partnerRole: PartnerRole;
  partnerRoleName: string | null;
  /** SOLO: private. PARTNER: shared with a partner, or waiting for one. */
  type: WorkspaceType;
  name: string | null;
  /** True when the server can email invitations. */
  emailDelivery: boolean;
  /** Set when this person is a partner in someone else's workspace: they can't invite then. */
  partnerElsewhere: { ownerName: string } | null;
  partner: PartnerDTO | null;
  invitations: InvitationDTO[];
  permissions: Record<PartnerPermission, boolean>;
}

export interface InvitationCreatedResponse {
  invitation: InvitationDTO;
  /** Shown once to the owner, who sends it to the partner; only its hash is stored. */
  link: string;
}

/** Public: what the join page may show about an invitation link. */
export interface InvitationPreview {
  valid: boolean;
  reason: 'expired' | 'used' | 'revoked' | 'unknown' | 'partner_exists' | null;
  ownerName: string | null;
  email: string | null;
  expiresAt: string | null;
  /** True when an account with the invited email already exists: that person signs in to accept. */
  accountExists: boolean;
}

/** What the join page tells a signed-in person about accepting with their own account. */
export interface JoinResult {
  ownerName: string;
  workspaceId: string;
}

export const INVITATION_DAYS = 7;

/** Progress of a scheduled activity. */
export const ACTIVITY_STATUSES = ['PENDING', 'COMPLETED', 'POSTPONED', 'CANCELLED'] as const;
export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];
export const ACTIVITY_STATUS_LABELS: Record<ActivityStatus, string> = {
  PENDING: 'Pending',
  COMPLETED: 'Completed',
  POSTPONED: 'Postponed',
  CANCELLED: 'Cancelled',
};

// ── Notification preferences (per person) ──────────────────────────────────

export interface NotificationPreferences {
  /** A type set to false is not created for this person; missing means on. */
  types: Partial<Record<NotificationType, boolean>>;
  /** Show a browser notification while the app is open in a tab (asked for by the browser). */
  browser: boolean;
  /** Also send by email. Needs a mail server configured on the installation. */
  email: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  types: {},
  browser: false,
  email: false,
};

/** V2 meal reminders: half an hour before these usual meal times (Manila time). */
export const MEAL_TIMES = {
  BREAKFAST: '07:30',
  LUNCH: '12:00',
  SNACK: '15:30',
  DINNER: '18:30',
} as const;
export const MEAL_REMINDER_MINUTES = 30;

/** The notification types a person can switch, grouped for the settings screen. */
export const NOTIFICATION_PREFERENCE_TYPES: ReadonlyArray<{
  type: NotificationType;
  label: string;
  description: string;
  shared: boolean;
}> = [
  {
    type: 'SCHEDULE_CHANGE',
    label: 'Schedule changes',
    description: 'Added, edited, moved, completed or deleted by the other person.',
    shared: true,
  },
  {
    type: 'TASK_UPDATE',
    label: 'Task updates',
    description: 'Tasks assigned to you, and tasks completed.',
    shared: true,
  },
  {
    type: 'NOTE_POSTED',
    label: 'Notes',
    description: 'Notes, suggestions and instructions from the other person.',
    shared: true,
  },
  {
    type: 'MESSAGE_RECEIVED',
    label: 'Messages',
    description: 'Messages and replies in shared discussions.',
    shared: true,
  },
  {
    type: 'DEADLINE_SOON',
    label: 'Deadlines approaching',
    description: 'Tasks due within the next 24 hours.',
    shared: false,
  },
  {
    type: 'EVENT_REMINDER',
    label: 'Event reminders',
    description: 'Before events with a reminder set.',
    shared: false,
  },
  {
    type: 'TASK_REMINDER',
    label: 'Task reminders',
    description: 'At the reminder time set on a task.',
    shared: false,
  },
  {
    type: 'AUTOMATION',
    label: 'Briefings and reviews',
    description: 'Morning briefing, evening review and other automations.',
    shared: false,
  },
  {
    type: 'HABIT_REMINDER',
    label: 'Habit reminders',
    description: 'At the time set on a habit, if it isn’t done yet that day.',
    shared: false,
  },
  {
    type: 'MEAL_REMINDER',
    label: 'Meal reminders',
    description: 'Half an hour before a planned meal that isn’t marked eaten.',
    shared: false,
  },
  {
    type: 'INVITATION',
    label: 'Partner invitations',
    description: 'When someone invites you to be their partner.',
    shared: false,
  },
  {
    type: 'SCHEDULE_CONFLICT',
    label: 'Overlapping plans',
    description: 'When the other person saves something that overlaps your plans.',
    shared: true,
  },
  {
    type: 'ACHIEVEMENT',
    label: 'Achievements',
    description: 'Streaks, milestones and finished challenges.',
    shared: false,
  },
  {
    type: 'CHALLENGE_UPDATE',
    label: 'Shared challenges',
    description: 'When the other person starts a challenge with you, or finishes one.',
    shared: true,
  },
  {
    type: 'SHARED_EXPENSE',
    label: 'Shared expenses',
    description: 'When the other person adds or removes a shared expense, or settles up.',
    shared: true,
  },
  {
    type: 'WELLNESS_REMINDER',
    label: 'Wellness check-in',
    description: 'At the time you choose, if you haven’t checked in that day.',
    shared: false,
  },
];

export function parseNotificationPreferences(raw: unknown): NotificationPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_NOTIFICATION_PREFERENCES, types: {} };
  const r = raw as Record<string, unknown>;
  const types: Partial<Record<NotificationType, boolean>> = {};
  if (r.types && typeof r.types === 'object') {
    for (const [k, v] of Object.entries(r.types as Record<string, unknown>)) {
      if (typeof v === 'boolean') types[k as NotificationType] = v;
    }
  }
  return { types, browser: r.browser === true, email: r.email === true };
}

export const notificationAllowed = (prefs: NotificationPreferences, type: NotificationType) =>
  prefs.types[type] !== false;

// ── Assistant Command Center ────────────────────────────────────────────────

export interface CommandCenterDTO {
  date: string;
  ownerName: string;
  /** Null when the partner may not see the schedule. */
  schedule: {
    current: OccurrenceDTO[];
    upcoming: OccurrenceDTO[];
    /** Ended today and still pending */
    missed: OccurrenceDTO[];
    completed: OccurrenceDTO[];
  } | null;
  /** Null without a task permission. */
  tasks: {
    overdue: TaskDTO[];
    dueToday: TaskDTO[];
    open: TaskDTO[];
    completedToday: TaskDTO[];
    openCount: number;
  } | null;
  /** Reminders due in the next 24 hours (events and tasks with a reminder). */
  reminders: Array<{ id: string; title: string; at: string; kind: 'event' | 'task'; link: string }>;
  /** Null without "View productivity". Last 7 days, from completed activities and tasks. */
  consistency: {
    from: string;
    to: string;
    activities: { completed: number; total: number };
    routines: { completed: number; total: number };
    tasksCompleted: number;
    byCategory: Array<{
      slug: string;
      name: string;
      color: string;
      completed: number;
      total: number;
    }>;
  } | null;
  notes: { open: number; important: number; suggestionsWaiting: number };
}

// ── Notes and messages ──────────────────────────────────────────────────────

export const NOTE_KINDS = ['MESSAGE', 'SUGGESTION', 'REMINDER', 'INSTRUCTION', 'JOURNAL'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export const NOTE_KIND_LABELS: Record<NoteKind, string> = {
  MESSAGE: 'Personal message',
  SUGGESTION: 'Suggestion',
  REMINDER: 'Reminder',
  INSTRUCTION: 'Instruction',
  JOURNAL: 'Journal entry',
};
export const NOTE_STATUSES = ['OPEN', 'DONE', 'ACCEPTED', 'DECLINED'] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export interface NoteDTO {
  id: string;
  kind: NoteKind;
  title: string | null;
  body: string;
  important: boolean;
  pinned: boolean;
  status: NoteStatus;
  author: PersonRef;
  resolvedBy: PersonRef | null;
  resolvedAt: string | null;
  schedule: { id: string; title: string } | null;
  task: { id: string; title: string } | null;
  replies: number;
  createdAt: string;
  updatedAt: string;
}

export const THREAD_TYPES = ['GENERAL', 'SCHEDULE', 'TASK', 'NOTE'] as const;
export type ThreadType = (typeof THREAD_TYPES)[number];

export const REACTIONS = ['👍', '❤️', '✅', '😂', '🙏', '👀'] as const;

export interface MessageDTO {
  id: string;
  threadType: ThreadType;
  threadId: string | null;
  body: string;
  author: PersonRef;
  reactions: Array<{ emoji: string; count: number; mine: boolean; people: string[] }>;
  createdAt: string;
  editedAt: string | null;
}

export interface ThreadSummaryDTO {
  threadType: ThreadType;
  threadId: string | null;
  title: string;
  lastMessage: { body: string; author: string; createdAt: string } | null;
  count: number;
}
