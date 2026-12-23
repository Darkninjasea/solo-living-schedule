import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Swords, Trash2 } from 'lucide-react';
import {
  CHALLENGE_MAX_DAYS,
  CHALLENGE_MIN_DAYS,
  CHALLENGE_TEMPLATES,
  HABIT_AREAS,
  HABIT_UNITS,
  todayLocal,
  type ChallengeDTO,
} from '@sls/shared';
import { challengeInputSchema } from '@sls/validation';
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  Input,
  Label,
  Select,
  Skeleton,
  Spinner,
  cn,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { useFormErrors } from '../../hooks/useFormErrors';
import { errorMessage } from '../../services/api';
import { challengesApi } from '../../services/endpoints';
import { Avatar } from '../account/Avatar';

const KEY = ['together', 'challenges'] as const;
const dateText = (d: string) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${d}T00:00:00Z`));

/** V2: challenges the two partners do together, on the Together page. */
export function ChallengesPanel({ partnerFirst }: { partnerFirst: string }) {
  const { isPartner, can } = useAccess();
  const mayJoin = !isPartner || can('challenges.join');
  const list = useQuery({ queryKey: KEY, queryFn: challengesApi.list, enabled: mayJoin });
  const [creating, setCreating] = useState(false);

  return (
    <section
      id="challenges"
      aria-labelledby="tg-challenges"
      className="glass-spot rounded-panel p-5"
    >
      <header className="flex flex-wrap items-center gap-3">
        <span className="icon-chip grid size-8 place-items-center rounded-[9px]">
          <Swords aria-hidden className="size-4" />
        </span>
        <h2
          id="tg-challenges"
          className="font-display text-[0.9375rem] font-semibold tracking-[-0.01em]"
        >
          Challenges
        </h2>
        {mayJoin && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            New challenge
          </Button>
        )}
      </header>
      <div className="mt-4">
        {!mayJoin ? (
          <p className="text-sm text-muted-foreground">
            Shared challenges aren&apos;t switched on for your account.
          </p>
        ) : list.isPending ? (
          <Skeleton className="h-24" />
        ) : list.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(list.error)}
          </p>
        ) : list.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Do something together for a few days: read every evening, sleep before 11, a week of
            exercise. Each of you checks in for yourself, and you can see how the other is doing.
          </p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {list.data.items.map((c) => (
              <ChallengeCard key={c.id} c={c} partnerFirst={partnerFirst} />
            ))}
          </ul>
        )}
      </div>
      <Dialog open={creating} onOpenChange={setCreating}>
        {creating && (
          <NewChallenge partnerFirst={partnerFirst} onClose={() => setCreating(false)} />
        )}
      </Dialog>
    </section>
  );
}

function ChallengeCard({ c, partnerFirst }: { c: ChallengeDTO; partnerFirst: string }) {
  const qc = useQueryClient();
  const { userId, isOwner } = useAccess();
  const today = todayLocal();
  const [amount, setAmount] = useState('');
  const me = c.participants.find((p) => p.person.id === userId);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['together'] });
    void qc.invalidateQueries({ queryKey: ['achievements'] });
  };
  const checkin = useMutation({
    mutationFn: (body: { done: boolean; amount?: string | null }) =>
      challengesApi.checkin(c.id, { date: today, ...body }),
    onSuccess: (res) => {
      setAmount('');
      const mine = res.challenge.participants.find((p) => p.person.id === userId);
      if (mine?.completed) toast.success(`You finished “${c.title}”!`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => challengesApi.remove(c.id),
    onSuccess: () => {
      toast.success('Challenge deleted');
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const mayDelete = c.createdBy?.id === userId || isOwner;

  return (
    <li
      className="flex flex-col gap-3 rounded-control border border-border bg-background/40 p-4"
      aria-label={c.title}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{c.title}</p>
          <p className="text-xs text-muted-foreground">
            {c.areaName} · {c.days} days, {dateText(c.startDate)} – {dateText(c.endDate)}
            {c.dailyTarget && ` · ${c.dailyTarget} ${c.unit} a day`}
          </p>
        </div>
        <Badge variant={c.status === 'ACTIVE' ? 'default' : 'outline'}>
          {c.status === 'ACTIVE'
            ? `Day ${c.dayNumber} of ${c.days}`
            : c.status === 'UPCOMING'
              ? 'Starts soon'
              : 'Finished'}
        </Badge>
      </div>
      <ul className="flex flex-col gap-2">
        {c.participants.map((p) => {
          const self = p.person.id === userId;
          return (
            <li key={p.person.id} className="flex items-center gap-3">
              <Avatar name={p.person.displayName} url={p.person.avatarUrl} className="size-7" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="font-medium">
                    {self ? 'You' : p.person.displayName.split(' ')[0]}
                  </span>
                  <span className="text-xs text-muted-foreground tabular">
                    {p.daysDone}/{c.days} days{p.streak > 1 ? ` · ${p.streak} in a row` : ''}
                    {p.completed && ' · complete'}
                  </span>
                  {c.status === 'ACTIVE' && (
                    <span
                      className={cn(
                        'ml-auto text-xs',
                        p.todayDone ? 'text-success' : 'text-muted-foreground',
                      )}
                    >
                      {p.todayDone
                        ? 'done today'
                        : p.todayAmount
                          ? `${p.todayAmount} ${c.unit} so far`
                          : 'not yet today'}
                    </span>
                  )}
                </div>
                <div
                  role="progressbar"
                  aria-label={`${self ? 'Your' : `${p.person.displayName}’s`} progress: ${p.daysDone} of ${c.days} days`}
                  aria-valuemin={0}
                  aria-valuemax={c.days}
                  aria-valuenow={p.daysDone}
                  className="mt-1 h-1.5 rounded-full bg-surface"
                >
                  <div
                    className={cn(
                      'h-full origin-left animate-grow-x rounded-full',
                      self ? 'bg-primary' : 'bg-azure',
                    )}
                    style={{ width: `${p.percent}%` }}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {c.status === 'ACTIVE' && me && (
        <div className="flex flex-wrap items-center gap-2">
          {c.unit ? (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (amount.trim()) checkin.mutate({ done: true, amount: amount.trim() });
              }}
            >
              <Input
                aria-label={`Your ${c.unit} today for ${c.title}`}
                inputMode="decimal"
                placeholder={c.dailyTarget ? `${c.dailyTarget} ${c.unit}` : c.unit}
                className="w-32"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={checkin.isPending || !amount.trim()}
              >
                Log
              </Button>
            </form>
          ) : null}
          {me.todayDone ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => checkin.mutate({ done: false })}
              disabled={checkin.isPending}
            >
              Undo today
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => checkin.mutate({ done: true })}
              disabled={checkin.isPending}
            >
              {checkin.isPending ? <Spinner label="Saving" /> : <Check aria-hidden />}
              Done today
            </Button>
          )}
        </div>
      )}
      {mayDelete && (
        <Button
          size="sm"
          variant="ghost"
          className="self-start text-muted-foreground"
          onClick={() => remove.mutate()}
          disabled={remove.isPending}
          aria-label={`Delete ${c.title}`}
        >
          <Trash2 aria-hidden />
          Delete
        </Button>
      )}
      {c.participants.length < 2 && (
        <p className="text-xs text-muted-foreground">{partnerFirst} isn&apos;t in this one.</p>
      )}
    </li>
  );
}

function NewChallenge({ partnerFirst, onClose }: { partnerFirst: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { errors, validate, fromServer } = useFormErrors();
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: '',
    area: 'exercise',
    days: '7',
    startDate: todayLocal(),
    unit: '',
    dailyTarget: '',
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));
  const applyTemplate = (t: (typeof CHALLENGE_TEMPLATES)[number]) =>
    setForm((f) => ({
      ...f,
      title: t.title,
      area: t.area,
      days: String(t.days),
      unit: t.unit ?? '',
      dailyTarget: t.dailyTarget ?? '',
    }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const input = validate(challengeInputSchema, {
      title: form.title,
      area: form.area,
      days: Number(form.days),
      startDate: form.startDate,
      unit: form.unit || null,
      dailyTarget: form.unit && form.dailyTarget.trim() ? form.dailyTarget.trim() : null,
    });
    if (!input) return;
    setSaving(true);
    try {
      await challengesApi.create(input);
      toast.success(`Started “${input.title}” with ${partnerFirst}`);
      void qc.invalidateQueries({ queryKey: ['together'] });
      onClose();
    } catch (err) {
      if (!fromServer(err)) toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogContent
      title="New challenge"
      description={`You and ${partnerFirst} both take part.`}
      size="md"
    >
      <form onSubmit={submit} noValidate className="contents">
        <DialogBody className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Start from an idea</span>
            <ul className="flex flex-wrap gap-2">
              {CHALLENGE_TEMPLATES.map((t) => (
                <li key={t.title}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => applyTemplate(t)}
                  >
                    {t.title}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
          <Field
            id="challenge-title"
            label="Challenge"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            error={errors.title}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="challenge-area">Area</Label>
              <Select
                id="challenge-area"
                value={form.area}
                onChange={(e) => set('area', e.target.value)}
              >
                {HABIT_AREAS.map((a) => (
                  <option key={a.slug} value={a.slug}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="challenge-days"
              label="Days"
              type="number"
              min={CHALLENGE_MIN_DAYS}
              max={CHALLENGE_MAX_DAYS}
              value={form.days}
              onChange={(e) => set('days', e.target.value)}
              error={errors.days}
            />
            <Field
              id="challenge-start"
              label="Starting"
              type="date"
              min={todayLocal()}
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
              error={errors.startDate}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="challenge-unit">Measured in</Label>
              <Select
                id="challenge-unit"
                value={form.unit}
                onChange={(e) => set('unit', e.target.value)}
              >
                <option value="">Done or not done</option>
                {HABIT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </div>
            <Field
              id="challenge-target"
              label="Each day (optional)"
              inputMode="decimal"
              disabled={!form.unit}
              value={form.dailyTarget}
              onChange={(e) => set('dailyTarget', e.target.value)}
              error={errors.dailyTarget}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving && <Spinner label="Starting" />}
            Start challenge
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
