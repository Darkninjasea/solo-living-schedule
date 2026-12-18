import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  CHORE_CATEGORIES,
  addDays,
  choreCategoryName,
  todayLocal,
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
  toast,
} from '@sls/ui';
import { PageHeader, dayLabel } from '../features/finance/finance-ui';
import { useFormErrors } from '../hooks/useFormErrors';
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

export function HouseholdPage() {
  const qc = useQueryClient();
  const today = todayLocal();
  const weekEnd = addDays(today, 6);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const agenda = useQuery({
    queryKey: queryKeys.choreAgenda(today, weekEnd),
    queryFn: () => householdApi.agenda(today, weekEnd),
  });
  const chores = useQuery({ queryKey: queryKeys.chores, queryFn: householdApi.chores });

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
  const later = a?.items.filter((i) => i.date > today) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Household"
        subtitle="Cleaning, laundry, maintenance and other chores, on daily, weekly or monthly schedules."
        actions={
          <Button onClick={() => setDialog({ kind: 'chore', chore: null })}>
            <Plus aria-hidden />
            New chore
          </Button>
        }
      />

      {agenda.isError && <p className="text-sm text-destructive">{errorMessage(agenda.error)}</p>}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="glass flex flex-col gap-3 rounded-panel p-5" aria-label="Today">
          <h2 className="font-display text-lg font-semibold">Today</h2>
          {!a && <Skeleton className="h-24" />}
          {a && dueToday.length === 0 && (
            <p className="text-sm text-muted-foreground">Nothing due today.</p>
          )}
          {dueToday.length > 0 && (
            <ul className="flex flex-col gap-2">
              {dueToday.map((o) => (
                <OccurrenceRow key={`${o.choreId}|${o.date}`} o={o} onToggle={() => toggle(o)} />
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
              {later.map((o) => (
                <OccurrenceRow
                  key={`${o.choreId}|${o.date}`}
                  o={o}
                  showDate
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

function OccurrenceRow({
  o,
  showDate,
  onToggle,
}: {
  o: ChoreOccurrenceDTO;
  showDate?: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="flex items-center gap-3">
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
        </p>
      </div>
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
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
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
                  ticked{' '}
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
