import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarHeart,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock3,
  HeartHandshake,
  House,
  ListChecks,
  Lock,
  Plus,
  Sparkles,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import {
  addDays,
  formatRelative,
  startOfWeek,
  todayLocal,
  weekdayOf,
  type FeedItem,
  type FreeSlot,
  type TimelineItem,
  type TogetherOverview,
  type TogetherSide,
} from '@sls/shared';
import { Badge, Button, Skeleton, cn } from '@sls/ui';
import { PageTitle } from '../components/PageTitle';
import { Avatar } from '../features/account/Avatar';
import { EventDialog, type EventDialogState } from '../features/schedule/EventDialog';
import { ChallengesPanel } from '../features/partner/Challenges';
import { errorMessage } from '../services/api';
import { togetherApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

const TZ = 'Asia/Manila';
const clock = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(
    new Date(iso),
  );
const localTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
const dayName = (date: string, style: 'short' | 'long' = 'short') =>
  new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', weekday: style }).format(
    new Date(`${date}T00:00:00Z`),
  );
const dayNumber = (date: string) => Number(date.slice(8, 10));
const monthDay = (date: string) =>
  new Intl.DateTimeFormat('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(
    new Date(`${date}T00:00:00Z`),
  );
const sinceText = (iso: string) =>
  new Intl.DateTimeFormat('en-PH', { timeZone: TZ, dateStyle: 'long' }).format(new Date(iso));
const hoursText = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
};
const firstName = (name: string) => name.split(' ')[0] || name;

/**
 * Distinct indicators for whose an item is: a colour and an icon each, never colour alone.
 * Cyan is the viewer's, electric blue the partner's, both together for shared plans.
 */
const SIDES: Record<
  TogetherSide,
  { Icon: LucideIcon; dot: string; chip: string; text: string; sr: (partner: string) => string }
> = {
  mine: {
    Icon: UserRound,
    dot: 'bg-primary',
    chip: 'border-l-primary bg-primary/[0.09]',
    text: 'text-primary',
    sr: () => 'Yours',
  },
  theirs: {
    Icon: HeartHandshake,
    dot: 'bg-[#397BFF]',
    chip: 'border-l-[#397BFF] bg-[#397BFF]/[0.12]',
    text: 'text-[#7FA6FF]',
    sr: (p) => `${p}’s`,
  },
  together: {
    Icon: Users,
    dot: 'bg-[linear-gradient(135deg,#65D9FF,#397BFF)]',
    chip: 'border-l-[#65D9FF] bg-[linear-gradient(90deg,rgb(101_217_255/0.13),rgb(57_123_255/0.13))]',
    text: 'text-[#9FE6FF]',
    sr: () => 'Together',
  },
  household: {
    Icon: House,
    dot: 'bg-success',
    chip: 'border-l-success bg-success/[0.09]',
    text: 'text-success',
    sr: () => 'Household',
  },
};

function Panel({
  id,
  title,
  Icon,
  action,
  className,
  children,
}: {
  id: string;
  title: string;
  Icon: LucideIcon;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`tg-${id}`} className={cn('glass-spot rounded-panel p-5', className)}>
      <header className="flex flex-wrap items-center gap-3">
        <span className="icon-chip grid size-8 place-items-center rounded-[9px]">
          <Icon aria-hidden className="size-4" />
        </span>
        <h2
          id={`tg-${id}`}
          className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em]"
        >
          {title}
        </h2>
        {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
      </header>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** V2 Phase 2: the Partner Collaboration Center. */
export function TogetherPage() {
  const overview = useQuery({
    queryKey: queryKeys.together,
    queryFn: togetherApi.overview,
    refetchInterval: 60_000,
  });

  useEffect(() => {
    document.title = 'Together · SOLO LIVING SCHEDULE';
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageTitle icon={HeartHandshake}>Together</PageTitle>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          Both your lives on one page: what each of you has planned, what you do together, and what
          the other has been up to. Private plans stay private.
        </p>
      </div>
      {overview.isPending ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
          <Skeleton className="h-96 lg:col-span-2" />
        </div>
      ) : overview.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(overview.error)}
        </p>
      ) : overview.data.connected && overview.data.partner ? (
        <Connected data={overview.data} />
      ) : (
        <NotConnected waiting={overview.data.waitingForPartner} />
      )}
    </div>
  );
}

function NotConnected({ waiting }: { waiting: boolean }) {
  return (
    <section className="glass-spot flex max-w-2xl flex-col items-start gap-4 rounded-panel p-6">
      <span className="icon-chip grid size-11 place-items-center rounded-[12px]">
        <HeartHandshake aria-hidden className="size-5" />
      </span>
      <div>
        <h2 className="font-display text-lg font-semibold">
          {waiting ? 'Waiting for your partner to join' : 'Share your days with someone'}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {waiting
            ? 'Your invitation is out. Once they accept it, this page shows both your schedules, the things you plan together and what each of you has done.'
            : 'Invite a partner and plan together: a shared calendar, a timeline of both your days, time you’re both free, and an activity feed. You choose what they can see and do.'}
        </p>
      </div>
      <Button asChild>
        <Link to="/settings#partner">{waiting ? 'See the invitation' : 'Invite your partner'}</Link>
      </Button>
    </section>
  );
}

function Connected({ data }: { data: TogetherOverview }) {
  const qc = useQueryClient();
  const partner = data.partner!;
  const partnerFirst = firstName(partner.displayName);
  const [dialog, setDialog] = useState<EventDialogState | null>(null);

  return (
    <>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ConnectionCard data={data} />
        <FreeTogether
          slots={data.freeTogether}
          partnerFirst={partnerFirst}
          onPlan={(slot) =>
            setDialog({
              mode: 'create',
              defaults: {
                date: slot.date,
                time: localTime(slot.startAt),
                durationMinutes: Math.min(slot.minutes, 120),
                visibility: 'SHARED',
              },
            })
          }
        />
      </div>
      {/* The week needs the width: side by side with the feed only on very wide screens. */}
      <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_24rem]">
        <SharedWeek partnerFirst={partnerFirst} />
        <ActivityFeed partnerFirst={partnerFirst} />
      </div>
      <ChallengesPanel partnerFirst={partnerFirst} />
      <EventDialog
        state={dialog}
        onClose={() => {
          setDialog(null);
          void qc.invalidateQueries({ queryKey: queryKeys.togetherAll });
        }}
      />
    </>
  );
}

function ConnectionCard({ data }: { data: TogetherOverview }) {
  const partner = data.partner!;
  const partnerFirst = firstName(partner.displayName);
  const stat = (label: string, value: number, side: TogetherSide) => {
    const s = SIDES[side];
    return (
      <div className="flex items-center gap-2.5 rounded-control border border-border bg-background/40 px-3 py-2">
        <s.Icon aria-hidden className={cn('size-4 shrink-0', s.text)} />
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="ml-auto font-display text-lg font-semibold tabular">{value}</span>
      </div>
    );
  };
  return (
    <section aria-labelledby="tg-connection" className="glass-spot rounded-panel p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex -space-x-3" aria-hidden>
          <Avatar
            name={data.me.displayName}
            url={data.me.avatarUrl}
            className="size-12 ring-2 ring-background"
          />
          <Avatar
            name={partner.displayName}
            url={partner.avatarUrl}
            className="size-12 ring-2 ring-background"
          />
        </div>
        <div className="min-w-0">
          <h2 id="tg-connection" className="font-display text-lg font-semibold">
            You &amp; {partner.displayName}
          </h2>
          <p className="text-sm text-muted-foreground">
            {data.since && <>Together here since {sinceText(data.since)}</>}
            {partner.username && <> · @{partner.username}</>}
          </p>
        </div>
        {data.roleLabel && (
          <Badge variant="outline" className="ml-auto">
            {data.myRole === 'OWNER'
              ? `${partnerFirst}’s role: ${data.roleLabel}`
              : `Your role: ${data.roleLabel}`}
          </Badge>
        )}
      </div>
      <h3 className="mt-5 text-xs font-medium text-muted-foreground/80">Today</h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {stat('Yours', data.today.mine, 'mine')}
        {stat(`${partnerFirst}’s`, data.today.theirs, 'theirs')}
        {stat('Together', data.today.together, 'together')}
        {stat('Chores', data.today.chores, 'household')}
      </div>
      <h3 className="mt-4 text-xs font-medium text-muted-foreground/80">Open tasks</h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {stat('Yours', data.openTasks.mine, 'mine')}
        {stat(`${partnerFirst}’s`, data.openTasks.theirs, 'theirs')}
        {stat('Shared', data.openTasks.together, 'together')}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/notes">Notes &amp; messages</Link>
        </Button>
        {data.myRole === 'OWNER' && (
          <Button asChild variant="ghost" size="sm">
            <Link to="/settings#partner">Permissions</Link>
          </Button>
        )}
      </div>
    </section>
  );
}

function FreeTogether({
  slots,
  partnerFirst,
  onPlan,
}: {
  slots: FreeSlot[];
  partnerFirst: string;
  onPlan: (slot: FreeSlot) => void;
}) {
  const today = todayLocal();
  const tomorrow = addDays(today, 1);
  return (
    <Panel id="free" title="Free together" Icon={CalendarHeart}>
      <p className="text-sm text-muted-foreground">
        Gaps of an hour or more between 8 AM and 10 PM, today and tomorrow, going by your plans and
        what {partnerFirst} shares.
      </p>
      {slots.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          No shared free time left today or tomorrow.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {slots.slice(0, 6).map((slot) => {
            const day =
              slot.date === today
                ? 'Today'
                : slot.date === tomorrow
                  ? 'Tomorrow'
                  : dayName(slot.date, 'long');
            return (
              <li
                key={slot.startAt}
                className="flex items-center gap-3 rounded-control border border-border bg-background/40 px-3 py-2"
              >
                <Clock3 aria-hidden className="size-4 shrink-0 text-primary" />
                <div className="min-w-0 text-sm">
                  <p className="font-medium">
                    {day}{' '}
                    <span className="text-xs font-normal text-muted-foreground">
                      · {hoursText(slot.minutes)} free
                    </span>
                  </p>
                  <p className="whitespace-nowrap text-muted-foreground tabular">
                    {clock(slot.startAt)} – {clock(slot.endAt)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  onClick={() => onPlan(slot)}
                  aria-label={`Plan something ${day.toLowerCase()} at ${clock(slot.startAt)}`}
                >
                  <Plus aria-hidden />
                  Plan
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

type Filter = 'all' | TogetherSide;

function SharedWeek({ partnerFirst }: { partnerFirst: string }) {
  const today = todayLocal();
  const [weekOffset, setWeekOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const start = addDays(startOfWeek(today, 1), weekOffset * 7);
  const end = addDays(start, 7);
  const timeline = useQuery({
    queryKey: queryKeys.togetherTimeline(start, end),
    queryFn: () => togetherApi.timeline(start, end),
    placeholderData: (prev) => prev,
  });
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const items = timeline.data?.items ?? [];
  const counts = (() => {
    const c: Record<Filter, number> = {
      all: items.length,
      mine: 0,
      theirs: 0,
      together: 0,
      household: 0,
    };
    for (const i of items) c[i.side] += 1;
    return c;
  })();
  const shown = filter === 'all' ? items : items.filter((i) => i.side === filter);

  const filterButton = (value: Filter, label: string) => (
    <button
      key={value}
      type="button"
      role="radio"
      aria-checked={filter === value}
      onClick={() => setFilter(value)}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
        filter === value
          ? 'border-primary/50 bg-primary/15 text-primary'
          : 'border-border text-muted-foreground hover:text-foreground',
      )}
    >
      {value !== 'all' && (
        <span aria-hidden className={cn('size-2 rounded-full', SIDES[value].dot)} />
      )}
      {label}
      <span className="tabular opacity-70">{counts[value]}</span>
    </button>
  );

  return (
    <Panel
      id="week"
      title="Shared calendar"
      Icon={ListChecks}
      action={
        <>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous week"
            onClick={() => setWeekOffset((w) => w - 1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <span className="min-w-28 text-center text-sm tabular" aria-live="polite">
            {monthDay(start)} – {monthDay(addDays(end, -1))}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next week"
            onClick={() => setWeekOffset((w) => w + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
          {weekOffset !== 0 && (
            <Button variant="outline" size="sm" onClick={() => setWeekOffset(0)}>
              This week
            </Button>
          )}
        </>
      }
    >
      <div role="radiogroup" aria-label="Show" className="flex flex-wrap gap-2">
        {filterButton('all', 'Everything')}
        {filterButton('mine', 'Yours')}
        {filterButton('theirs', `${partnerFirst}’s`)}
        {filterButton('together', 'Together')}
        {filterButton('household', 'Household')}
      </div>

      {timeline.isError ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {errorMessage(timeline.error)}
        </p>
      ) : timeline.isPending ? (
        <Skeleton className="mt-4 h-72" />
      ) : (
        <ol className="mt-4 grid gap-3 md:grid-cols-7 md:gap-2">
          {days.map((date) => {
            const dayItems = shown.filter((i) => i.date === date);
            const isToday = date === today;
            return (
              <li
                key={date}
                aria-label={`${dayName(date, 'long')} ${monthDay(date)}${isToday ? ', today' : ''}`}
                className={cn(
                  'flex min-w-0 flex-col gap-1.5 rounded-control border p-2 md:min-h-44',
                  isToday
                    ? 'border-primary/40 bg-primary/[0.04]'
                    : 'border-border bg-background/30',
                  dayItems.length === 0 && 'max-md:hidden',
                )}
              >
                <p className="flex items-baseline gap-1.5 px-0.5">
                  <span
                    className={cn(
                      'text-xs font-medium uppercase',
                      isToday ? 'text-primary' : 'text-muted-foreground',
                      weekdayOf(date) === 0 && !isToday && 'text-muted-foreground/70',
                    )}
                  >
                    {dayName(date)}
                  </span>
                  <span
                    className={cn(
                      'font-display text-sm font-semibold tabular',
                      isToday && 'text-primary',
                    )}
                  >
                    {dayNumber(date)}
                  </span>
                </p>
                {dayItems.length === 0 ? (
                  <p className="px-0.5 text-xs text-muted-foreground/60">Nothing planned</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {dayItems.map((item) => (
                      <TimelineChip key={item.key} item={item} partnerFirst={partnerFirst} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {!timeline.isPending && shown.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          {filter === 'all' ? 'Nothing planned this week yet.' : 'Nothing of this kind this week.'}
        </p>
      )}
      <ul
        className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-label="Legend"
      >
        {(['mine', 'theirs', 'together', 'household'] as const).map((side) => {
          const s = SIDES[side];
          return (
            <li key={side} className="inline-flex items-center gap-1.5">
              <s.Icon aria-hidden className={cn('size-3.5', s.text)} />
              {side === 'together'
                ? 'Together (made by or for the other)'
                : side === 'household'
                  ? 'Household chores'
                  : s.sr(partnerFirst)}
            </li>
          );
        })}
        <li className="inline-flex items-center gap-1.5">
          <Lock aria-hidden className="size-3.5" />
          Private (only you)
        </li>
      </ul>
    </Panel>
  );
}

function TimelineChip({ item, partnerFirst }: { item: TimelineItem; partnerFirst: string }) {
  const s = SIDES[item.side];
  const TypeIcon = item.type === 'TASK' ? CheckSquare : item.type === 'CHORE' ? House : null;
  const when = item.startAt
    ? item.type === 'TASK'
      ? `Due ${clock(item.startAt)}`
      : clock(item.startAt)
    : item.type === 'SCHEDULE'
      ? 'All day'
      : item.type === 'TASK'
        ? 'Due today'
        : 'Chore';
  const label = `${s.sr(partnerFirst)}: ${item.title}, ${when}${item.done ? ', done' : ''}${item.overdue ? ', overdue' : ''}${item.visibility === 'PRIVATE' ? ', private' : ''}`;
  const body = (
    <>
      <span className="flex items-center gap-1">
        <s.Icon aria-hidden className={cn('size-3 shrink-0', s.text)} />
        <span
          className={cn(
            'text-[0.6875rem] tabular',
            item.overdue ? 'text-warning' : 'text-muted-foreground',
          )}
        >
          {when}
        </span>
        {item.visibility === 'PRIVATE' && (
          <Lock aria-hidden className="size-3 text-muted-foreground" />
        )}
      </span>
      <span
        className={cn(
          'flex items-start gap-1 text-xs font-medium leading-snug',
          item.done && 'text-muted-foreground line-through',
        )}
      >
        {TypeIcon && (
          <TypeIcon aria-hidden className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
        )}
        <span className="break-words">{item.title}</span>
      </span>
      {item.side === 'together' && (item.assigneeName || item.createdByName) && (
        <span className="truncate text-[0.6875rem] text-muted-foreground">
          {item.assigneeName ? `For ${item.assigneeName}` : `Added by ${item.createdByName}`}
        </span>
      )}
      {item.side === 'household' && item.assigneeName && (
        <span className="truncate text-[0.6875rem] text-muted-foreground">
          {item.assigneeName}’s turn
        </span>
      )}
    </>
  );
  const className = cn(
    'flex w-full flex-col gap-0.5 rounded-[7px] border-l-[3px] px-2 py-1.5 text-left',
    s.chip,
    item.side === 'theirs' && 'border-dashed',
  );
  return (
    <li data-testid="together-item" data-side={item.side}>
      {item.link ? (
        <Link
          to={item.link}
          aria-label={label}
          className={cn(className, 'transition-shadow hover:shadow-glow')}
        >
          {body}
        </Link>
      ) : (
        <div aria-label={label} role="group" className={className}>
          {body}
        </div>
      )}
    </li>
  );
}

function ActivityFeed({ partnerFirst }: { partnerFirst: string }) {
  const feed = useInfiniteQuery({
    queryKey: queryKeys.togetherFeed,
    queryFn: ({ pageParam }) => togetherApi.feed(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    refetchInterval: 60_000,
  });
  const items = feed.data?.pages.flatMap((p) => p.items) ?? [];
  const now = new Date();
  return (
    <Panel
      id="feed"
      title="Activity"
      Icon={Sparkles}
      className="2xl:max-h-[48rem] 2xl:overflow-y-auto"
    >
      {feed.isPending ? (
        <Skeleton className="h-48" />
      ) : feed.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(feed.error)}
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing yet. When you or {partnerFirst} add, finish or change something you share, it
          shows up here.
        </p>
      ) : (
        <>
          <ol className="flex flex-col gap-3" aria-label="What happened">
            {items.map((item) => (
              <FeedRow key={item.id} item={item} now={now} />
            ))}
          </ol>
          {feed.hasNextPage && (
            <Button
              variant="outline"
              size="sm"
              className="mt-4 w-full"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
            >
              {feed.isFetchingNextPage ? 'Loading…' : 'Show earlier'}
            </Button>
          )}
        </>
      )}
    </Panel>
  );
}

function FeedRow({ item, now }: { item: FeedItem; now: Date }) {
  const who = item.actor === 'me' ? 'You' : item.actorName;
  const sentence = (
    <>
      <span className="font-medium text-foreground">{who}</span> {item.text}
    </>
  );
  return (
    <li className="flex items-start gap-3" data-testid="feed-item">
      <Avatar name={item.actorName} url={item.actorAvatarUrl} className="size-8 shrink-0" />
      <div className="min-w-0 text-sm">
        <p className="text-muted-foreground">
          {item.link ? (
            <Link to={item.link} className="hover:underline">
              {sentence}
            </Link>
          ) : (
            sentence
          )}
        </p>
        <p className="text-xs text-muted-foreground/70">
          <time dateTime={item.at}>{formatRelative(new Date(item.at), now)}</time>
        </p>
      </div>
    </li>
  );
}
