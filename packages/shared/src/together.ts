/**
 * V2 Phase 2: the Together page (Partner Collaboration Center). One partnership, seen from
 * either side: "me" is the signed-in person, "partner" the other one, whoever owns the workspace.
 */

/** The hours "free together" looks within, local time. */
export const FREE_TOGETHER_FROM = '08:00';
export const FREE_TOGETHER_TO = '22:00';
/** The shortest gap worth suggesting, in minutes. */
export const FREE_TOGETHER_MIN_MINUTES = 60;
/** How many days the timeline's free-time search covers at most. */
export const FREE_TOGETHER_MAX_DAYS = 14;

export interface TogetherPerson {
  id: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
}

/**
 * Whose a timeline item is, from the viewer's side: their own, the other person's, or one that
 * involves both of them (made by or assigned to the other person), or a household chore.
 */
export type TogetherSide = 'mine' | 'theirs' | 'together' | 'household';

export interface FreeSlot {
  date: string;
  startAt: string;
  endAt: string;
  minutes: number;
}

export interface TogetherOverview {
  connected: boolean;
  /** The viewer's place in the partnership: owner of the workspace, or the partner in it. */
  myRole: 'OWNER' | 'PARTNER' | null;
  /** What the partner's access is called (Partner, Viewer, a custom name…) */
  roleLabel: string | null;
  since: string | null;
  me: TogetherPerson;
  partner: TogetherPerson | null;
  /** The workspace is set up for a partner but nobody has joined yet. */
  waitingForPartner: boolean;
  today: { mine: number; theirs: number; together: number; chores: number };
  openTasks: { mine: number; theirs: number; together: number };
  /** Gaps today and tomorrow when neither has anything they share planned. */
  freeTogether: FreeSlot[];
}

export interface TimelineItem {
  /** Unique within one response */
  key: string;
  type: 'SCHEDULE' | 'TASK' | 'CHORE';
  title: string;
  /** Local date the item falls on */
  date: string;
  startAt: string | null;
  endAt: string | null;
  allDay: boolean;
  side: TogetherSide;
  /** Whose records it lives in */
  ownerId: string;
  visibility: 'PRIVATE' | 'SHARED';
  done: boolean;
  overdue: boolean;
  priority: string | null;
  categoryColor: string | null;
  assigneeName: string | null;
  createdByName: string | null;
  /** Where to open it, if the viewer can */
  link: string | null;
}

export interface TimelineResponse {
  start: string;
  end: string;
  timezone: string;
  items: TimelineItem[];
  free: FreeSlot[];
}

export type FeedKind =
  'schedule' | 'task' | 'note' | 'partnership' | 'module' | 'finance' | 'challenge' | 'expense';

export interface FeedItem {
  id: string;
  at: string;
  actor: 'me' | 'partner';
  actorName: string;
  actorAvatarUrl: string | null;
  kind: FeedKind;
  /** The rest of the sentence after the person, e.g. 'added “Workout”' */
  text: string;
  /** Whose records it touched, from the viewer's side */
  whose: 'mine' | 'theirs';
  link: string | null;
}

export interface FeedResponse {
  items: FeedItem[];
  nextCursor: string | null;
}
