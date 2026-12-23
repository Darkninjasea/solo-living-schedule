import { ProgressRing } from '../components/ProgressRing';
import { useNewFromLink } from '../hooks/useNewFromLink';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  CHORE_CATEGORIES,
  HOUSEHOLD_CHECKLIST,
  addDays,
  choreCategoryName,
  todayLocal,
  type ChoreAssignment,
  type ChoreTurn,
  type ChoreCategory,
  type ChoreDTO,
  type ChoreFrequency,
  type ChoreOccurrenceDTO,
} from '@sls/shared';
import { choreInputSchema, chorePatchSchema } from '@sls/validation';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Label,
  SegmentedControl,
  Select,
  Skeleton,
  Spinner,
  Switch,
  Textarea,
  ToggleChips,
  cn,
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
import { useAccess } from '../hooks/useAccess';
import { useMe } from '../hooks/useAuth';
import { errorMessage } from '../services/api';
import { householdApi } from '../services/endpoints';
import { queryKeys } from '../services/query-client';

type DialogState = { kind: 'chore'; chore: ChoreDTO | null } | { kind: 'history'; chore: ChoreDTO };

const WEEKDAYS = [
  { value: '1', label: 'Mon', ariaLabel: 'Monday' },
  { value: '2', label: 'Tue', ariaLabel: 'Tuesday' },
  { value: '3', label: 'Wed', ariaLabel: 'Wednesday' },
  { value: '4', label: 'Thu', ariaLabel: 'Thursday' },
  { value: '5', label: 'Fri', ariaLabel: 'Friday' },
  { value: '6', label: 'Sat', ariaLabel: 'Saturday' },
  { value: '0', label: 'Sun', ariaLabel: 'Sunday' },
];

const longDay = (d: string) => dayLabel(d, { weekday: 'short', month: 'short', day: 'numeric' });

/**
 * V2: the two people of a shared household, from the viewer's side, for "whose turn" labels.
 * `null` when nobody shares the household.
 */
function useHousehold() {
  const { access, isPartner } = useAccess();
  const me = useMe();
  const myName = me.data?.user.displayName ?? 'You';
  if (isPartner) {
    return { ownerName: access.ownerName, partnerName: myName, iAm: 'PARTNER' as const };
  }
  if (access.partner) {
    return { ownerName: myName, partnerName: access.partner.displayName, iAm: 'OWNER' as const };
  }
  return null;
}
type Household = ReturnType<typeof useHousehold>;
const first = (name: string) => name.split(' ')[0] || name;
const turnText = (h: Household, turn: ChoreTurn): string | null => {
  if (!h || turn === 'ANYONE') return null;
  if (turn === h.iAm) return 'Your turn';
  return `${first(turn === 'OWNER' ? h.ownerName : h.partnerName)}’s turn`;
};

export function HouseholdPage() {
  const qc = useQueryClient();
  const today = todayLocal();
  const weekEnd = addDays(today, 6);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  useNewFromLink(() => setDialog({ kind: 'chore', chore: null }));
  const agenda = useQuery({
    queryKey: queryKeys.choreAgenda(today, weekEnd),
    queryFn: () => householdApi.agenda(today, weekEnd),
  });
  const chores = useQuery({ queryKey: queryKeys.chores, queryFn: householdApi.chores });
  const household = useHousehold();
  const { userId } = useAccess();
  const [adding, setAdding] = useState<string | null>(null);
  const suggestions = HOUSEHOLD_CHECKLIST.filter(
    (c) => !chores.data?.items.some((x) => x.title.toLowerCase() === c.title.toLowerCase()),
  );
  const addFromChecklist = async (c: (typeof HOUSEHOLD_CHECKLIST)[number]) => {
    setAdding(c.title);
    try {
      await householdApi.create({
        title: c.title,
        category: c.category,
        frequency: c.frequency,
        every: 1,
        weekdays: c.weekdays ?? [],
        dayOfMonth: c.dayOfMonth ?? null,
        startDate: today,
        reminderTime: null,
        assignment: household ? 'TAKE_TURNS' : 'ANYONE',
      });
      toast.success(`Added ${c.title}`);
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setAdding(null);
    }
  };

  useEffect(() => {
    document.title = 'Household · SOLO LIVING SCHEDULE';
  }, []);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.householdAll });
    void qc.invalidateQueries({ queryKey: queryKeys.dashboard });
  };
  const toggle = async (o: ChoreOccurrenceDTO) => {
    try {
      if (o.done) await householdApi.undo(o.choreId, o.date);
      else await householdApi.done(o.choreId, { date: o.date });
      refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const a = agenda.data;
  const dueToday = [...(a?.overdue ?? []), ...(a?.items.filter((i) => i.date === today) ?? [])];
  const doneToday = dueToday.filter((i) => i.done).length;
  const later = a?.items.filter((i) => i.date > today) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Household"
        subtitle={
          household
            ? 'Your shared household checklist: who does what, whose turn it is, and who did it.'
            : 'Cleaning, laundry, maintenance and other chores, on daily, weekly or monthly schedules.'
        }
        actions={
          <Button onClick={() => setDialog({ kind: 'chore', chore: null })}>
            <Plus aria-hidden />
            New chore
          </Button>
        }
      />

      {agenda.isError && <p className="text-sm text-destructive">{errorMessage(agenda.error)}</p>}
      {a && dueToday.length > 0 && (
        <section
          aria-label="Chores today"
          className="holo flex items-center gap-6 rounded-shell p-5 sm:gap-10 sm:p-8"
        >
          <ProgressRing
            percent={Math.round((doneToday / dueToday.length) * 100)}
            label={`Chores done today: ${doneToday} of ${dueToday.length}`}
            tone={doneToday === dueToday.length ? 'success' : 'primary'}
            className="w-24 shrink-0 sm:w-32"
          >
            <span className="font-display text-2xl font-semibold tabular">
              {doneToday}
              <span className="text-base font-normal text-muted-foreground">
                /{dueToday.length}
              </span>
            </span>
          </ProgressRing>
          <div className="min-w-0">
            <p className="font-display text-xl leading-tight font-semibold tracking-[-0.03em] sm:text-3xl">
              {doneToday === dueToday.length
                ? 'The house is in order'
                : `${dueToday.length - doneToday} ${dueToday.length - doneToday === 1 ? 'chore' : 'chores'} left today`}
            </p>
            {a.overdue.length > 0 && (
              <p className="mt-2 text-sm text-warning">{a.overdue.length} from earlier days</p>
            )}
          </div>
        </section>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Today">
          <h2 className="font-display text-lg font-semibold">Today</h2>
          {!a && <Skeleton className="h-24" />}
          {a && dueToday.length === 0 && (
            <p className="text-sm text-muted-foreground">Nothing due today.</p>
          )}
          {dueToday.length > 0 && (
            <ul className="flex flex-col gap-2">
              {dueToday.map((o) => (
                <OccurrenceRow
                  key={`${o.choreId}|${o.date}`}
                  o={o}
                  household={household}
                  userId={userId}
                  onToggle={() => toggle(o)}
                />
              ))}
            </ul>
          )}
        </section>
        <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Next 6 days">
          <h2 className="font-display text-lg font-semibold">Coming up</h2>
          {a && later.length === 0 && (
            <p className="text-sm text-muted-foreground">Nothing else due this week.</p>
          )}
          {later.length > 0 && (
            <ul className="flex flex-col gap-2">
              {later.map((o, i) => (
                <OccurrenceRow
                  key={`${o.choreId}|${o.date}`}
                  o={o}
                  showDate
                  startsDay={o.date !== later[i - 1]?.date}
                  household={household}
                  userId={userId}
                  onToggle={() => toggle(o)}
                />
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="flex flex-col gap-3" aria-label="All chores">
        <h2 className="font-display text-lg font-semibold">All chores</h2>
        {chores.isPending && <Skeleton className="h-32" />}
        {chores.data && chores.data.items.length === 0 && (
          <p className="glass rounded-panel p-5 text-sm text-muted-foreground">
            No chores yet. Add the ones you repeat, such as laundry every Saturday or cleaning the
            bathroom every other week.
          </p>
        )}
        {chores.data && chores.data.items.length > 0 && (
          <ul className="glass flex flex-col divide-y divide-border rounded-panel px-5">
            {chores.data.items.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{c.title}</span>
                    {!c.active && <Badge variant="muted">Paused</Badge>}
                    {c.overdueSince && <Badge variant="warning">Overdue</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {[
                      c.categoryName,
                      c.scheduleText,
                      household && assignmentText(household, c.assignment),
                      c.reminderTime && `reminder at ${c.reminderTime}`,
                      c.nextDue && `next ${longDay(c.nextDue)}`,
                      c.lastDone && `last done ${longDay(c.lastDone)}`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
                <Switch
                  checked={c.active}
                  aria-label={`${c.title} active`}
                  onCheckedChange={async (active) => {
                    try {
                      await householdApi.update(c.id, { active });
                      refresh();
                    } catch (err) {
                      toast.error(errorMessage(err));
                    }
                  }}
                />
                <div className="flex">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`History of ${c.title}`}
                    onClick={() => setDialog({ kind: 'history', chore: c })}
                  >
                    <History aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${c.title}`}
                    onClick={() => setDialog({ kind: 'chore', chore: c })}
                  >
                    <Pencil aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${c.title}`}
                    onClick={async () => {
                      try {
                        await householdApi.remove(c.id);
                        toast.success('Chore deleted');
                        refresh();
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {chores.data && suggestions.length > 0 && (
        <section
          className="glass-spot flex flex-col gap-3 rounded-panel p-5"
          aria-labelledby="checklist-heading"
        >
          <div>
            <h2 id="checklist-heading" className="font-display text-lg font-semibold">
              {household ? 'Shared household checklist' : 'Household checklist'}
            </h2>
            <p className="text-sm text-muted-foreground">
              Common chores, ready to add{household ? ', taking turns between you two' : ''}. You
              can change the days and who does it afterwards.
            </p>
          </div>
          <ul className="flex flex-wrap gap-2">
            {suggestions.map((c) => (
              <li key={c.title}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={adding !== null}
                  onClick={() => void addFromChecklist(c)}
                  aria-label={`Add ${c.title}`}
                >
                  {adding === c.title ? <Spinner label="Adding" /> : <Plus aria-hidden />}
                  {c.title}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-2" aria-label="Elsewhere in the app">
        <Link to="/groceries" className="glass-spot rounded-panel p-5">
          <p className="font-medium">Household supplies</p>
          <p className="text-sm text-muted-foreground">
            Soap, detergent and other supplies are kept in the Grocery Manager&apos;s inventory,
            under Household.
          </p>
        </Link>
        <Link to="/bills" className="glass-spot rounded-panel p-5">
          <p className="font-medium">Utility bills</p>
          <p className="text-sm text-muted-foreground">
            Electricity, water and internet are tracked in Bills &amp; Payments, with reminders.
          </p>
        </Link>
      </section>

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        {dialog?.kind === 'chore' && (
          <ChoreDialog chore={dialog.chore} onClose={() => setDialog(null)} onDone={refresh} />
        )}
        {dialog?.kind === 'history' && (
          <ChoreHistory chore={dialog.chore} onClose={() => setDialog(null)} />
        )}
      </Dialog>
    </div>
  );
}

function assignmentText(h: NonNullable<Household>, a: ChoreAssignment): string {
  switch (a) {
    case 'ANYONE':
      return 'either of you';
    case 'TAKE_TURNS':
      return 'taking turns';
    case 'OWNER':
      return h.iAm === 'OWNER' ? 'you do it' : `${first(h.ownerName)} does it`;
    case 'PARTNER':
      return h.iAm === 'PARTNER' ? 'you do it' : `${first(h.partnerName)} does it`;
  }
}

function OccurrenceRow({
  o,
  showDate,
  startsDay,
  household,
  userId,
  onToggle,
}: {
  o: ChoreOccurrenceDTO;
  showDate?: boolean;
  /** The first of its day in the list: draws the day on the line beside it. */
  startsDay?: boolean;
  household: Household;
  userId: string;
  onToggle: () => void;
}) {
  const turn = turnText(household, o.turn);
  const doneBy =
    household && o.completedBy
      ? o.completedBy.id === userId
        ? 'done by you'
        : `done by ${first(o.completedBy.displayName)}`
      : null;
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-control border border-border bg-surface/35 px-3 py-2.5 transition-[background-color,border-color] duration-(--duration-base)',
        o.done && 'border-success/30 bg-success/8',
        startsDay && 'mt-2 first:mt-0',
      )}
    >
      {showDate && (
        <span aria-hidden className="w-9 shrink-0 text-center">
          {startsDay && (
            <>
              <span className="block text-xs text-muted-foreground">
                {dayLabel(o.date, { weekday: 'short' })}
              </span>
              <span className="block font-display text-base leading-tight font-semibold tabular">
                {Number(o.date.slice(8))}
              </span>
            </>
          )}
        </span>
      )}
      <Checkbox
        checked={o.done}
        aria-label={`Done: ${o.title}${o.overdue || showDate ? `, ${longDay(o.date)}` : ''}`}
        onCheckedChange={onToggle}
      />
      <div className="min-w-0 flex-1">
        <p
          className={
            o.done ? 'truncate text-sm text-muted-foreground line-through' : 'truncate text-sm'
          }
        >
          {o.title}
        </p>
        <p className="text-xs text-muted-foreground">
          {choreCategoryName(o.category)}
          {showDate && `, ${longDay(o.date)}`}
          {doneBy && `, ${doneBy}`}
        </p>
      </div>
      {turn && !o.done && (
        <Badge variant={turn === 'Your turn' ? 'default' : 'outline'}>{turn}</Badge>
      )}
      {o.overdue && <Badge variant="warning">Due {longDay(o.date)}</Badge>}
    </li>
  );
}

function ChoreDialog({
  chore,
  onClose,
  onDone,
}: {
  chore: ChoreDTO | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { errors, validate, fromServer } = useFormErrors();
  const household = useHousehold();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    assignment: chore?.assignment ?? ('ANYONE' as ChoreAssignment),
    title: chore?.title ?? '',
    category: chore?.category ?? ('cleaning' as ChoreCategory),
    frequency: chore?.frequency ?? ('WEEKLY' as ChoreFrequency),
    every: String(chore?.every ?? 1),
    weekdays: (chore?.weekdays ?? [6]).map(String),
    dayOfMonth: String(chore?.dayOfMonth ?? 1),
    startDate: chore?.startDate ?? todayLocal(),
    reminderTime: chore?.reminderTime ?? '',
    notes: chore?.notes ?? '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const unit = { ONCE: '', DAILY: 'days', WEEKLY: 'weeks', MONTHLY: 'months' }[form.frequency];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const values = {
      title: form.title,
      category: form.category,
      frequency: form.frequency,
      every: form.frequency === 'ONCE' ? 1 : Number(form.every),
      weekdays: form.frequency === 'WEEKLY' ? form.weekdays.map(Number) : [],
      dayOfMonth: form.frequency === 'MONTHLY' ? Number(form.dayOfMonth) : null,
      startDate: form.startDate,
      reminderTime: form.reminderTime || null,
      notes: form.notes,
      assignment: form.assignment,
    };
    setSaving(true);
    try {
      if (chore) {
        const patch = validate(chorePatchSchema, values);
        if (!patch) return;
        await householdApi.update(chore.id, patch);
        toast.success('Chore updated');
      } else {
        const input = validate(choreInputSchema, values);
        if (!input) return;
        const res = await householdApi.create(input);
        toast.success(`${res.chore.title}: ${res.chore.scheduleText.toLowerCase()}`);
      }
      onDone();
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent title={chore ? `Edit ${chore.title}` : 'New chore'} size="md">
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <Field
              id="chore-title"
              label="Chore"
              placeholder="Laundry"
              value={form.title}
              onChange={(e) => set('title', e.target.value)}
              error={errors.title}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="chore-category">Category</Label>
              <Select
                id="chore-category"
                value={form.category}
                onChange={(e) => set('category', e.target.value as ChoreCategory)}
              >
                {CHORE_CATEGORIES.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <SegmentedControl
            label="How often"
            value={form.frequency}
            onValueChange={(v) => set('frequency', v)}
            options={[
              { value: 'ONCE', label: 'Once' },
              { value: 'DAILY', label: 'Daily' },
              { value: 'WEEKLY', label: 'Weekly' },
              { value: 'MONTHLY', label: 'Monthly' },
            ]}
          />
          {form.frequency !== 'ONCE' && (
            <div className="flex items-end gap-2">
              <Field
                id="chore-every"
                label="Repeat every"
                type="number"
                min={1}
                max={12}
                className="w-32"
                value={form.every}
                onChange={(e) => set('every', e.target.value)}
                error={errors.every}
              />
              <span className="pb-2.5 text-sm text-muted-foreground">{unit}</span>
            </div>
          )}
          {form.frequency === 'WEEKLY' && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">On</span>
              <ToggleChips
                label="Days of the week"
                values={form.weekdays}
                onValuesChange={(v) => set('weekdays', v)}
                options={WEEKDAYS}
              />
              {errors.weekdays && <p className="text-sm text-destructive">{errors.weekdays}</p>}
            </div>
          )}
          {form.frequency === 'MONTHLY' && (
            <Field
              id="chore-day"
              label="Day of the month"
              type="number"
              min={1}
              max={31}
              className="w-40"
              value={form.dayOfMonth}
              onChange={(e) => set('dayOfMonth', e.target.value)}
              error={errors.dayOfMonth}
              hint="Shorter months use their last day"
            />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              id="chore-start"
              type="date"
              label={form.frequency === 'ONCE' ? 'Date' : 'Starting'}
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
              error={errors.startDate}
            />
            <Field
              id="chore-reminder"
              type="time"
              label="Reminder (optional)"
              value={form.reminderTime}
              onChange={(e) => set('reminderTime', e.target.value)}
              error={errors.reminderTime}
            />
          </div>
          {household && (
            <div className="flex flex-col gap-2 sm:max-w-[60%]">
              <Label htmlFor="chore-assignment">Who does it</Label>
              <Select
                id="chore-assignment"
                value={form.assignment}
                onChange={(e) => set('assignment', e.target.value as ChoreAssignment)}
              >
                <option value="ANYONE">Either of us</option>
                <option value="OWNER">
                  {household.iAm === 'OWNER' ? 'Me' : first(household.ownerName)}
                </option>
                <option value="PARTNER">
                  {household.iAm === 'PARTNER' ? 'Me' : first(household.partnerName)}
                </option>
                <option value="TAKE_TURNS">Take turns</option>
              </Select>
              {form.assignment === 'TAKE_TURNS' && (
                <p className="text-xs text-muted-foreground">
                  {first(household.ownerName)} does the first one, then you alternate. The reminder
                  goes to whoever&apos;s turn it is.
                </p>
              )}
              {errors.assignment && <p className="text-sm text-destructive">{errors.assignment}</p>}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor="chore-notes">Notes (optional)</Label>
            <Textarea
              id="chore-notes"
              value={form.notes}
              onChange={(e) => set('notes', e.target.value)}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Saving" />}
            {chore ? 'Save chore' : 'Add chore'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function ChoreHistory({ chore, onClose }: { chore: ChoreDTO; onClose: () => void }) {
  const history = useQuery({
    queryKey: queryKeys.choreHistory(chore.id),
    queryFn: () => householdApi.history(chore.id),
  });
  return (
    <DialogContent title={`${chore.title}: done`} size="sm">
      <DialogBody>
        {history.isPending && <Skeleton className="h-24" />}
        {history.data && history.data.items.length === 0 && (
          <p className="text-sm text-muted-foreground">Not done yet.</p>
        )}
        {history.data && history.data.items.length > 0 && (
          <ul className="flex flex-col divide-y divide-border text-sm">
            {history.data.items.map((h) => (
              <li key={h.id} className="flex justify-between gap-3 py-2">
                <span>{longDay(h.dueDate)}</span>
                <span className="text-muted-foreground">
                  {h.completedBy ? `${h.completedBy.displayName}, ` : ''}ticked{' '}
                  {new Intl.DateTimeFormat('en-PH', {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                    timeZone: 'Asia/Manila',
                  }).format(new Date(h.completedAt))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
