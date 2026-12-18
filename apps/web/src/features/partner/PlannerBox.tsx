import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Sparkles, TriangleAlert } from 'lucide-react';
import {
  addDays,
  findFreeSlots,
  matchScore,
  overlapping,
  parsePlannerCommand,
  startOfLocalDay,
  toLocalDate,
  toLocalTime,
  zonedTimeToUtc,
  type OccurrenceDTO,
  type PartnerPermission,
  type PlannerCommand,
} from '@sls/shared';
import { Alert, Badge, Button, Input, Spinner, toast } from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { errorMessage } from '../../services/api';
import { schedulesApi, tasksApi } from '../../services/endpoints';
import { queryKeys } from '../../services/query-client';
import { formatDateLabel } from '../schedule/calendar-utils';
import { ConflictCancelled, useConflictGuard } from '../schedule/useConflictGuard';

/** How far ahead the planner looks for the item a command names. */
const LOOKAHEAD_DAYS = 14;

const EXAMPLES = [
  'Move the workout to 6 PM',
  'Add dentist tomorrow at 3pm for 1 hour',
  'Find a free hour tomorrow afternoon',
  'Mark morning walk as done',
  'Remind him to buy milk tomorrow',
];

const day = (date: string) =>
  formatDateLabel(date, { weekday: 'short', day: 'numeric', month: 'short' });
const clock = (ms: number) =>
  new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
const span = (startMs: number, endMs: number) => `${clock(startMs)} – ${clock(endMs)}`;

interface Proposal {
  summary: string;
  detail?: string;
  conflicts: OccurrenceDTO[];
  needs: PartnerPermission | null;
  apply: ((confirmConflicts: boolean) => Promise<unknown>) | null;
  done: string;
}

/** Picks the item a command names: the best title match, soonest first, from now on. */
function pick(
  items: OccurrenceDTO[],
  name: string,
  date: string | null,
  now: number,
): OccurrenceDTO | null {
  const scored = items
    .filter((o) => o.status !== 'CANCELLED')
    .filter((o) =>
      date
        ? toLocalDate(new Date(o.startAt)) === date
        : new Date(o.endAt).getTime() > now - 12 * 3_600_000,
    )
    .map((o) => ({ o, score: matchScore(o.title, name) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.o.startAt.localeCompare(b.o.startAt));
  return scored[0]?.o ?? null;
}

/**
 * The Command Center's command box: short instructions, understood by rules (no AI service), shown
 * as a suggestion first. Nothing changes until "Confirm"; the server checks permissions again.
 */
export function PlannerBox() {
  const qc = useQueryClient();
  const { can, ownerName } = useAccess();
  const { guard, conflictDialog } = useConflictGuard();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [slots, setSlots] = useState<{ title: string; items: string[] } | null>(null);
  const [unknown, setUnknown] = useState(false);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.commandCenter });
    void qc.invalidateQueries({ queryKey: queryKeys.occurrencesAll });
    void qc.invalidateQueries({ queryKey: queryKeys.tasksAll });
  };

  const understand = async (e?: FormEvent) => {
    e?.preventDefault();
    const now = Date.now();
    const today = toLocalDate(new Date(now));
    const cmd: PlannerCommand = parsePlannerCommand(text, today, ownerName);
    setProposal(null);
    setSlots(null);
    setUnknown(false);
    if (cmd.kind === 'unknown') {
      setUnknown(true);
      return;
    }
    if (cmd.kind === 'task') {
      setProposal({
        summary: `Add the task “${cmd.title}”${cmd.date ? `, due ${day(cmd.date)}` : ''}`,
        conflicts: [],
        needs: 'tasks.assign',
        apply: () => tasksApi.create({ title: cmd.title, dueDate: cmd.date, priority: 'MEDIUM' }),
        done: 'Task added',
      });
      return;
    }
    setBusy(true);
    try {
      const from = cmd.kind === 'add' || cmd.kind === 'free' ? cmd.date : today;
      const start = from < today ? from : today;
      const end = addDays(
        cmd.kind === 'move' && cmd.date && cmd.date > today ? cmd.date : today,
        LOOKAHEAD_DAYS,
      );
      const { occurrences } = await schedulesApi.occurrences(start, end);
      const onDay = (date: string) =>
        occurrences.filter(
          (o) => toLocalDate(new Date(o.startAt)) === date && o.status !== 'CANCELLED',
        );

      if (cmd.kind === 'free') {
        const found = findFreeSlots(
          onDay(cmd.date),
          startOfLocalDay(cmd.date).getTime(),
          cmd.part,
          cmd.minutes,
          now,
        );
        const length =
          cmd.minutes >= 60 && cmd.minutes % 60 === 0
            ? `${cmd.minutes / 60} h`
            : `${cmd.minutes} min`;
        setSlots({
          title: `Free for ${length} or more on ${day(cmd.date)}${cmd.part === 'day' ? '' : `, ${cmd.part}`}`,
          items: found.map((s) => span(s.startMs, s.endMs)),
        });
        return;
      }

      if (cmd.kind === 'add') {
        const startMs = cmd.time ? zonedTimeToUtc(cmd.date, cmd.time).getTime() : null;
        const endMs = startMs === null ? null : startMs + cmd.durationMinutes * 60_000;
        const endDate = endMs === null ? cmd.date : toLocalDate(new Date(endMs));
        setProposal({
          summary: `Add “${cmd.title}” on ${day(cmd.date)}, ${startMs === null ? 'all day' : span(startMs, endMs!)}`,
          conflicts: startMs === null ? [] : overlapping(onDay(cmd.date), startMs, endMs!),
          needs: 'schedule.create',
          apply: (confirmConflicts) =>
            schedulesApi.create({
              kind: 'EVENT',
              title: cmd.title,
              allDay: startMs === null,
              startDate: cmd.date,
              startTime: cmd.time,
              endDate,
              endTime: endMs === null ? null : toLocalTime(new Date(endMs)),
              priority: 'MEDIUM',
              confirmConflicts,
            }),
          done: 'Added to the schedule',
        });
        return;
      }

      const occ = pick(occurrences, cmd.target, cmd.date, now);
      if (!occ) {
        setProposal({
          summary: `Nothing called “${cmd.target}” is on the schedule${cmd.date ? ` on ${day(cmd.date)}` : ' in the next two weeks'}.`,
          conflicts: [],
          needs: null,
          apply: null,
          done: '',
        });
        return;
      }
      const occStart = new Date(occ.startAt).getTime();
      const occEnd = new Date(occ.endAt).getTime();
      const occDate = toLocalDate(new Date(occ.startAt));
      const when = `${day(occDate)}${occ.allDay ? '' : `, ${span(occStart, occEnd)}`}`;

      if (cmd.kind === 'status') {
        const verb = { COMPLETED: 'done', POSTPONED: 'postponed', CANCELLED: 'cancelled' }[
          cmd.status
        ];
        setProposal({
          summary: `Mark “${occ.title}” (${when}) as ${verb}`,
          detail: occ.recurring
            ? 'Only this occurrence; the rest of the series stays as it is.'
            : undefined,
          conflicts: [],
          needs: 'schedule.edit',
          apply: () => schedulesApi.setStatus(occ.scheduleId, occ.originalStart, cmd.status),
          done: `Marked ${verb}`,
        });
        return;
      }

      // Move: keep the length; change the day, the time, or both.
      const date = cmd.date ?? occDate;
      // Without a new time, the same time on the new day.
      const startTime = cmd.time ?? (occ.allDay ? null : toLocalTime(new Date(occStart)));
      const newStart = startTime
        ? zonedTimeToUtc(date, startTime).getTime()
        : startOfLocalDay(date).getTime();
      const newEnd = newStart + (occEnd - occStart);
      setProposal({
        summary: `Move “${occ.title}” from ${when} to ${day(date)}${occ.allDay ? '' : `, ${span(newStart, newEnd)}`}`,
        detail: occ.recurring
          ? 'Only this occurrence moves; the rest of the series keeps its time.'
          : undefined,
        conflicts: occ.allDay ? [] : overlapping(onDay(date), newStart, newEnd, occ.id),
        needs: 'schedule.reschedule',
        apply: (confirmConflicts) =>
          schedulesApi.moveOccurrence(occ.scheduleId, occ.originalStart, {
            startDate: date,
            startTime: occ.allDay ? null : startTime,
            endDate: occ.allDay ? date : toLocalDate(new Date(newEnd)),
            endTime: occ.allDay ? null : toLocalTime(new Date(newEnd)),
            confirmConflicts,
          }),
        done: 'Moved',
      });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!proposal?.apply) return;
    setBusy(true);
    try {
      await guard((confirmConflicts) => proposal.apply!(confirmConflicts));
      toast.success(proposal.done);
      setProposal(null);
      setText('');
      refresh();
    } catch (error) {
      if (!(error instanceof ConflictCancelled)) toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const allowed = proposal?.needs ? can(proposal.needs) : true;

  return (
    <div>
      <form onSubmit={understand} className="flex gap-2">
        <Input
          aria-label="Tell the planner what to do"
          placeholder={`e.g. Move ${ownerName ? `${ownerName.split(' ')[0]}’s` : 'the'} workout to 6 PM`}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" disabled={!text.trim() || busy}>
          {busy && !proposal ? <Spinner label="Working" /> : null}
          Plan
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">
        Understood by built-in rules, not AI. You confirm every change.
      </p>

      {unknown && (
        <div className="mt-4 text-sm">
          <p>I can’t act on that one. Try one of these:</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <li key={ex}>
                <button
                  type="button"
                  className="cursor-pointer rounded-full border border-border px-3 py-1 text-xs hover:border-primary/50"
                  onClick={() => {
                    setText(ex);
                    setUnknown(false);
                  }}
                >
                  {ex}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {slots && (
        <div className="mt-4 text-sm">
          <p className="font-medium">{slots.title}</p>
          {slots.items.length === 0 ? (
            <p className="mt-1 text-muted-foreground">No free stretch that long.</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {slots.items.map((s) => (
                <li key={s}>
                  <Badge variant="muted">
                    <CalendarClock aria-hidden />
                    {s}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {proposal && (
        <div className="mt-4 rounded-panel border border-dashed border-primary/40 bg-primary/5 p-4">
          <p className="flex items-center gap-2 text-xs font-medium text-primary">
            <Sparkles aria-hidden className="size-3.5" />
            Suggestion, not on the schedule yet
          </p>
          <p className="mt-2 text-sm font-medium">{proposal.summary}</p>
          {proposal.detail && (
            <p className="mt-1 text-sm text-muted-foreground">{proposal.detail}</p>
          )}
          {proposal.conflicts.length > 0 && (
            <Alert variant="warning" className="mt-3">
              <TriangleAlert aria-hidden />
              <span>Overlaps {proposal.conflicts.map((c) => `“${c.title}”`).join(', ')}.</span>
            </Alert>
          )}
          {!allowed && (
            <p className="mt-3 text-sm text-muted-foreground">
              {ownerName} hasn't given your account permission to do this.
            </p>
          )}
          <div className="mt-3 flex gap-2">
            {proposal.apply && allowed && (
              <Button size="sm" onClick={confirm} disabled={busy}>
                {busy && <Spinner label="Saving" />}
                Confirm
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}
      {conflictDialog}
    </div>
  );
}
