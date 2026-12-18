import { addDays, formatLocalTime12, startOfWeek, todayLocal, type TaskDTO } from '@sls/shared';
import { formatDateLabel } from '../schedule/calendar-utils';

export type TaskGroup = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'none';

export const GROUP_LABELS: Record<TaskGroup, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'Next 7 days',
  later: 'Later',
  none: 'No due date',
};

export const GROUP_ORDER: TaskGroup[] = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none'];

export function groupOf(task: TaskDTO, today: string): TaskGroup {
  if (!task.dueDate) return 'none';
  if (task.overdue) return 'overdue';
  if (task.dueDate === today) return 'today';
  if (task.dueDate === addDays(today, 1)) return 'tomorrow';
  if (task.dueDate <= addDays(today, 7)) return 'week';
  return 'later';
}

export function dueLabel(
  task: Pick<TaskDTO, 'dueDate' | 'dueTime'>,
  today: string = todayLocal(),
): string | null {
  if (!task.dueDate) return null;
  const day =
    task.dueDate === today
      ? 'Today'
      : task.dueDate === addDays(today, 1)
        ? 'Tomorrow'
        : task.dueDate === addDays(today, -1)
          ? 'Yesterday'
          : formatDateLabel(task.dueDate, {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
              ...(task.dueDate.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}),
            });
  return task.dueTime ? `${day}, ${formatLocalTime12(task.dueTime)}` : day;
}

/** Quick reschedule targets. */
export function quickDates(today: string, weekStartsOn: 0 | 1) {
  return {
    today,
    tomorrow: addDays(today, 1),
    nextWeek: addDays(startOfWeek(today, weekStartsOn), 7),
  };
}
