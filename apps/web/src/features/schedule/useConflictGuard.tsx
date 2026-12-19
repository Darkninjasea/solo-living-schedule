import { useCallback, useState, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { ScheduleConflictDTO, SuggestedSlotDTO } from '@sls/shared';
import { Button, Dialog, DialogBody, DialogContent, DialogFooter } from '@sls/ui';
import { ApiError } from '../../services/api';
import { formatDateLabel, formatTimeRange } from './calendar-utils';
import { toLocalDate } from '@sls/shared';

export class ConflictCancelled extends Error {
  constructor() {
    super('Cancelled because of a schedule conflict');
    this.name = 'ConflictCancelled';
  }
}

interface Pending {
  message: string;
  conflicts: ScheduleConflictDTO[];
  count: number;
  /** V2: free times of the same length, when the caller can save at another time */
  suggestions: SuggestedSlotDTO[];
  confirm: () => void;
  useSlot: (slot: SuggestedSlotDTO) => void;
  cancel: () => void;
}

type Attempt<T> = (confirmConflicts: boolean, slot?: SuggestedSlotDTO) => Promise<T>;

/**
 * Runs a schedule change. If the server reports overlapping times, nothing is saved: the owner
 * sees what overlaps and chooses "Save anyway" (the request is repeated with confirmation) or
 * "Go back" (the promise rejects with ConflictCancelled).
 */
export function useConflictGuard(): {
  /**
   * `retime`: the attempt can save at a suggested free time instead (it receives the slot),
   * so the dialog offers those times as well as "Save anyway".
   */
  guard: <T>(attempt: Attempt<T>, options?: { retime?: boolean }) => Promise<T>;
  conflictDialog: ReactNode;
} {
  const [pending, setPending] = useState<Pending | null>(null);

  const guard = useCallback(
    <T,>(attempt: Attempt<T>, options: { retime?: boolean } = {}): Promise<T> => {
      const tryOnce = (slot?: SuggestedSlotDTO): Promise<T> =>
        attempt(false, slot).catch((error: unknown) => {
          if (!(error instanceof ApiError) || error.code !== 'SCHEDULE_CONFLICT') throw error;
          return new Promise<T>((resolve, reject) => {
            setPending({
              message: error.message,
              conflicts: error.extra.conflicts ?? [],
              count: error.extra.conflictCount ?? 1,
              suggestions: options.retime ? (error.extra.suggestions ?? []) : [],
              confirm: () => {
                setPending(null);
                attempt(true, slot).then(resolve, reject);
              },
              useSlot: (next) => {
                setPending(null);
                tryOnce(next).then(resolve, reject);
              },
              cancel: () => {
                setPending(null);
                reject(new ConflictCancelled());
              },
            });
          });
        });
      return tryOnce();
    },
    [],
  );

  const conflictDialog = (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && pending?.cancel()}>
      {pending && (
        <DialogContent
          size="sm"
          title="This overlaps something else"
          description="Nothing has been saved yet."
        >
          <DialogBody>
            <div className="flex gap-3 rounded-control border border-warning/35 bg-warning/8 p-3 text-sm">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
              <p>{pending.message}</p>
            </div>
            <ul className="mt-4 flex flex-col gap-2" aria-label="Overlapping items">
              {pending.conflicts.map((c) => (
                <li
                  key={`${c.occurrenceId}-${c.overlapsStartAt}`}
                  className="rounded-control border border-border px-3 py-2"
                >
                  <p className="text-sm font-medium">{c.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDateLabel(toLocalDate(new Date(c.startAt)), {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}
                    , {formatTimeRange({ startAt: c.startAt, endAt: c.endAt, allDay: false })}
                  </p>
                </li>
              ))}
            </ul>
            {pending.count > pending.conflicts.length && (
              <p className="mt-2 text-xs text-muted-foreground">
                And {pending.count - pending.conflicts.length} more in the next 90 days.
              </p>
            )}
            {pending.suggestions.length > 0 && (
              <div className="mt-5">
                <p className="text-sm font-medium">Free at these times instead</p>
                <ul className="mt-2 flex flex-wrap gap-2" aria-label="Free times">
                  {pending.suggestions.map((slot) => (
                    <li key={slot.startAt}>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => pending.useSlot(slot)}
                        aria-label={`Use ${formatDateLabel(slot.startDate, { weekday: 'long', month: 'short', day: 'numeric' })}, ${formatTimeRange({ startAt: slot.startAt, endAt: slot.endAt, allDay: false })}`}
                      >
                        {slot.startDate !==
                          toLocalDate(
                            new Date(pending.conflicts[0]?.overlapsStartAt ?? slot.startAt),
                          ) && `${formatDateLabel(slot.startDate, { weekday: 'short' })} `}
                        {formatTimeRange({
                          startAt: slot.startAt,
                          endAt: slot.endAt,
                          allDay: false,
                        })}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={pending.cancel}>
              Go back
            </Button>
            <Button onClick={pending.confirm}>Save anyway</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );

  return { guard, conflictDialog };
}
