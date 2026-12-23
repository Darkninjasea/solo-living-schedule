import { useState } from 'react';
import { CalendarClock, CopyPlus, MapPin, Repeat, Trash2, TriangleAlert } from 'lucide-react';
import {
  ACTIVITY_STATUSES,
  ACTIVITY_STATUS_LABELS,
  PRIORITY_LABELS,
  addDays,
  describeReminder,
  diffDays,
  toLocalDate,
  toLocalTime,
  todayLocal,
  type OccurrenceDTO,
  type ScheduleDTO,
} from '@sls/shared';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  Field,
  SegmentedControl,
  Spinner,
  toast,
} from '@sls/ui';
import { useAccess } from '../../hooks/useAccess';
import { PeopleLine } from '../partner/people';
import { PrivateBadge } from '../partner/sharing';
import { IS_CLAUDE } from '../../services/platform';
import {
  RecordComments,
  RecordHistory,
  RecordTabs,
  type RecordView,
} from '../tasks/RecordActivity';
import { errorMessage } from '../../services/api';
import { schedulesApi } from '../../services/endpoints';
import { formatDateLabel, formatTimeRange } from './calendar-utils';
import { ConflictCancelled, useConflictGuard } from './useConflictGuard';
import { useRefreshSchedule } from './useSchedule';

/**
 * Details of one occurrence, with actions for just this one (reschedule, delete) and for the
 * whole series (edit, delete). One-off events offer edit and delete.
 */
export function OccurrenceDialog({
  occurrence,
  onClose,
  onEditSeries,
  onDuplicate,
}: {
  occurrence: OccurrenceDTO | null;
  onClose: () => void;
  onEditSeries: (schedule: ScheduleDTO) => void;
  /** Opens a new event filled in like this one, on the day after. */
  onDuplicate: (schedule: ScheduleDTO, day: string) => void;
}) {
  return (
    <Dialog open={occurrence !== null} onOpenChange={(open) => !open && onClose()}>
      {occurrence && (
        <Body
          key={occurrence.id}
          occ={occurrence}
          onClose={onClose}
          onEditSeries={onEditSeries}
          onDuplicate={onDuplicate}
        />
      )}
    </Dialog>
  );
}

function Body({
  occ,
  onClose,
  onEditSeries,
  onDuplicate,
}: {
  occ: OccurrenceDTO;
  onClose: () => void;
  onEditSeries: (schedule: ScheduleDTO) => void;
  /** Opens a new event filled in like this one, on the day after. */
  onDuplicate: (schedule: ScheduleDTO, day: string) => void;
}) {
  const refresh = useRefreshSchedule();
  const { can, shared } = useAccess();
  const { guard, conflictDialog } = useConflictGuard();
  const [status, setStatus] = useState(occ.status);
  const [view, setView] = useState<RecordView>('details');
  const start = new Date(occ.startAt);
  const end = new Date(occ.endAt);
  const [openedAt] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [confirm, setConfirm] = useState<'one' | 'series' | null>(null);
  const [move, setMove] = useState({
    startDate: toLocalDate(start),
    startTime: toLocalTime(start),
    endDate: occ.allDay ? addDays(toLocalDate(end), -1) : toLocalDate(end),
    endTime: toLocalTime(end),
  });
  const [steps, setSteps] = useState(occ.routine?.steps ?? []);
  const today = todayLocal();
  const canCheckOff = occ.routine !== null && occ.routine.date <= today && can('schedule.edit');

  const changeStatus = async (next: typeof status) => {
    const previous = status;
    setStatus(next);
    try {
      await schedulesApi.setStatus(occ.scheduleId, occ.originalStart, next);
      toast.success(`Marked ${ACTIVITY_STATUS_LABELS[next].toLowerCase()}`);
      refresh();
    } catch (e) {
      setStatus(previous);
      setError(errorMessage(e));
    }
  };

  const run = async (action: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(message);
      refresh();
      onClose();
    } catch (e) {
      if (!(e instanceof ConflictCancelled)) setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    setBusy(true);
    try {
      const { schedule } = await schedulesApi.get(occ.scheduleId);
      onDuplicate(schedule, addDays(toLocalDate(start), 1));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const editSeries = async () => {
    setBusy(true);
    try {
      const { schedule } = await schedulesApi.get(occ.scheduleId);
      onEditSeries(schedule);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleStep = async (stepId: string, completed: boolean) => {
    setSteps((list) => list.map((s) => (s.id === stepId ? { ...s, completed } : s)));
    try {
      const result = await schedulesApi.setStep(
        occ.scheduleId,
        stepId,
        occ.routine!.date,
        completed,
      );
      setSteps(result.steps);
      refresh();
    } catch (e) {
      setSteps((list) => list.map((s) => (s.id === stepId ? { ...s, completed: !completed } : s)));
      toast.error("That step wasn't updated", { description: errorMessage(e) });
    }
  };

  const multiDay = diffDays(toLocalDate(start), toLocalDate(new Date(end.getTime() - 1))) > 0;
  const dateLabel = formatDateLabel(toLocalDate(start), {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  return (
    <>
      <DialogContent title={occ.title} description={`${dateLabel}, ${formatTimeRange(occ)}`}>
        {!IS_CLAUDE && (
          <div className="px-6 pt-4">
            <RecordTabs value={view} onChange={setView} />
          </div>
        )}
        {view !== 'details' ? (
          <>
            <DialogBody>
              {view === 'comments' ? (
                <RecordComments threadType="SCHEDULE" threadId={occ.scheduleId} />
              ) : (
                <RecordHistory kind="schedule" id={occ.scheduleId} />
              )}
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogBody className="flex flex-col gap-4">
              {error && (
                <Alert variant="destructive">
                  <TriangleAlert aria-hidden />
                  <span>{error}</span>
                </Alert>
              )}
              <div className="flex flex-wrap gap-2">
                {occ.priority !== 'MEDIUM' && (
                  <Badge
                    variant={
                      occ.priority === 'URGENT' || occ.priority === 'HIGH' ? 'warning' : 'muted'
                    }
                  >
                    {PRIORITY_LABELS[occ.priority]} priority
                  </Badge>
                )}
                {occ.category && (
                  <Badge variant="muted">
                    <span
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{ background: occ.category.color }}
                    />
                    {occ.category.name}
                  </Badge>
                )}
                {occ.recurring && (
                  <Badge variant="muted">
                    <Repeat aria-hidden />
                    Repeats
                  </Badge>
                )}
                {occ.moved && <Badge variant="outline">Moved from its usual time</Badge>}
                {occ.conflictsWith.length > 0 && (
                  <Badge variant="warning">
                    <TriangleAlert aria-hidden />
                    Overlaps {occ.conflictsWith.length} other{' '}
                    {occ.conflictsWith.length === 1 ? 'item' : 'items'}
                  </Badge>
                )}
                {occ.reminderMinutes !== null && (
                  <Badge variant="muted">{describeReminder(occ.reminderMinutes)}</Badge>
                )}
                <PrivateBadge visibility={occ.visibility} />
              </div>

              {can('schedule.edit') ? (
                <SegmentedControl
                  label="Status"
                  value={status}
                  onValueChange={(v) => void changeStatus(v)}
                  options={ACTIVITY_STATUSES.map((v) => ({
                    value: v,
                    label: ACTIVITY_STATUS_LABELS[v],
                  }))}
                />
              ) : (
                status !== 'PENDING' && (
                  <Badge variant="outline">{ACTIVITY_STATUS_LABELS[status]}</Badge>
                )
              )}

              {status === 'PENDING' && !occ.routine && end.getTime() < openedAt && (
                <p className="text-sm text-muted-foreground">
                  This has ended and isn't marked. Choose Completed, or Reschedule it if it was
                  missed.
                </p>
              )}

              {shared && <PeopleLine item={occ} />}

              {occ.location && (
                <p className="flex items-center gap-2 text-sm">
                  <MapPin aria-hidden className="size-4 text-muted-foreground" />
                  {occ.location}
                </p>
              )}
              {multiDay && !occ.allDay && (
                <p className="text-sm text-muted-foreground">
                  Ends{' '}
                  {formatDateLabel(toLocalDate(end), {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}
                </p>
              )}
              {occ.description && (
                <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                  {occ.description}
                </p>
              )}

              {occ.routine && steps.length > 0 && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">
                    Steps{' '}
                    {canCheckOff
                      ? `(${steps.filter((s) => s.completed).length} of ${steps.length} done)`
                      : ''}
                  </legend>
                  <ul className="flex flex-col gap-2">
                    {steps.map((step) => (
                      <li key={step.id}>
                        <label className="flex items-center gap-3 text-sm">
                          <Checkbox
                            checked={step.completed}
                            disabled={!canCheckOff}
                            onCheckedChange={(v) => toggleStep(step.id, v === true)}
                          />
                          <span
                            className={
                              step.completed ? 'text-muted-foreground line-through' : undefined
                            }
                          >
                            {step.title}
                          </span>
                          {step.durationMinutes && (
                            <span className="text-xs text-muted-foreground">
                              {step.durationMinutes} min
                            </span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>
                  {!canCheckOff && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      You can check steps off on the day.
                    </p>
                  )}
                </fieldset>
              )}

              {rescheduling && (
                <div className="rounded-panel border border-border p-4">
                  <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                    <CalendarClock aria-hidden className="size-4 text-primary" />
                    {occ.recurring ? 'Reschedule only this one' : 'Reschedule'}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      id="move-start-date"
                      label="Date"
                      type="date"
                      value={move.startDate}
                      onChange={(e) => {
                        const shift = diffDays(move.startDate, e.target.value);
                        setMove((m) => ({
                          ...m,
                          startDate: e.target.value,
                          endDate: addDays(m.endDate, shift),
                        }));
                      }}
                    />
                    {!occ.allDay && (
                      <>
                        <Field
                          id="move-start"
                          label="Start"
                          type="time"
                          step={300}
                          value={move.startTime}
                          onChange={(e) => setMove((m) => ({ ...m, startTime: e.target.value }))}
                        />
                        <Field
                          id="move-end-date"
                          label="End date"
                          type="date"
                          value={move.endDate}
                          onChange={(e) => setMove((m) => ({ ...m, endDate: e.target.value }))}
                        />
                        <Field
                          id="move-end"
                          label="End"
                          type="time"
                          step={300}
                          value={move.endTime}
                          onChange={(e) => setMove((m) => ({ ...m, endTime: e.target.value }))}
                        />
                      </>
                    )}
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setRescheduling(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        run(
                          () =>
                            guard(
                              (confirmConflicts, slot) =>
                                schedulesApi.moveOccurrence(occ.scheduleId, occ.originalStart, {
                                  startDate: slot?.startDate ?? move.startDate,
                                  startTime: occ.allDay
                                    ? null
                                    : (slot?.startTime ?? move.startTime),
                                  endDate: occ.allDay
                                    ? move.startDate
                                    : (slot?.endDate ?? move.endDate),
                                  endTime: occ.allDay ? null : (slot?.endTime ?? move.endTime),
                                  confirmConflicts,
                                }),
                              { retime: !occ.allDay },
                            ),
                          'Rescheduled',
                        )
                      }
                    >
                      {busy && <Spinner label="Saving" />}
                      Save new time
                    </Button>
                  </div>
                </div>
              )}
            </DialogBody>
            <DialogFooter className="justify-between">
              <div className="flex flex-wrap gap-2">
                {!can('schedule.delete') ? null : occ.recurring ? (
                  <>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        confirm === 'one'
                          ? run(
                              () =>
                                schedulesApi.cancelOccurrence(occ.scheduleId, occ.originalStart),
                              'Deleted this one',
                            )
                          : setConfirm('one')
                      }
                    >
                      <Trash2 aria-hidden />
                      {confirm === 'one' ? 'Confirm: delete this one' : 'Delete this one'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        confirm === 'series'
                          ? run(
                              () => schedulesApi.remove(occ.scheduleId),
                              occ.kind === 'ROUTINE' ? 'Routine deleted' : 'Series deleted',
                            )
                          : setConfirm('series')
                      }
                    >
                      {confirm === 'series' ? 'Confirm: delete all' : 'Delete all'}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      confirm === 'one'
                        ? run(() => schedulesApi.remove(occ.scheduleId), 'Event deleted')
                        : setConfirm('one')
                    }
                  >
                    <Trash2 aria-hidden />
                    {confirm === 'one' ? 'Confirm delete' : 'Delete'}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {!rescheduling && can('schedule.create') && (
                  <Button variant="ghost" size="sm" onClick={duplicate} disabled={busy}>
                    <CopyPlus aria-hidden />
                    Duplicate
                  </Button>
                )}
                {!rescheduling && can('schedule.reschedule') && (
                  <Button variant="outline" size="sm" onClick={() => setRescheduling(true)}>
                    {occ.recurring ? 'Reschedule this one' : 'Reschedule'}
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={editSeries}
                  disabled={busy || !can('schedule.edit')}
                  hidden={!can('schedule.edit')}
                >
                  {occ.recurring
                    ? occ.kind === 'ROUTINE'
                      ? 'Edit routine'
                      : 'Edit series'
                    : 'Edit'}
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </DialogContent>
      {conflictDialog}
    </>
  );
}
