import { Link } from 'react-router';
import {
  MEAL_SLOT_LABELS,
  formatSleepMinutes,
  type SleepWidgetData,
  type SuggestionsWidgetData,
  type WellnessWidgetData,
  formatDateTime,
  type HabitWidgetData,
  type HouseholdWidgetData,
  type NutritionTodayWidgetData,
  type PlannedMealsWidgetData,
} from '@sls/shared';
import { Badge } from '@sls/ui';
import { NutrientRow, grams, kcal, ml } from '../kitchen/nutrition-ui';

export function NutritionTodayContent({ data }: { data: NutritionTodayWidgetData }) {
  if (data.entries === 0 && data.waterMl === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">Nothing logged today.</p>
        <Link
          to="/nutrition"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          Log a meal
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <NutrientRow
        label="Calories"
        value={data.totals.kcal}
        target={data.targets.kcal}
        format={kcal}
      />
      <NutrientRow
        label="Protein"
        value={data.totals.protein}
        target={data.targets.protein}
        format={grams}
      />
      <p className="text-sm text-muted-foreground tabular">{ml(data.waterMl)} water</p>
    </div>
  );
}

export function PlannedMealsContent({ data }: { data: PlannedMealsWidgetData }) {
  if (data.meals.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">No meals planned for today.</p>
        <Link
          to="/meals"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          Plan a meal
        </Link>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {data.meals.map((m) => (
        <li key={m.id} className="flex items-center gap-3">
          <span className="w-20 shrink-0 text-muted-foreground">{MEAL_SLOT_LABELS[m.meal]}</span>
          <span
            className={
              m.status === 'SKIPPED'
                ? 'min-w-0 flex-1 truncate line-through opacity-60'
                : 'min-w-0 flex-1 truncate'
            }
          >
            {m.title}
          </span>
          {m.status === 'EATEN' ? (
            <Badge variant="success">Eaten</Badge>
          ) : m.status === 'SKIPPED' ? (
            <Badge variant="muted">Skipped</Badge>
          ) : (
            m.kcal !== null && <span className="text-muted-foreground tabular">{kcal(m.kcal)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export function HouseholdContent({ data }: { data: HouseholdWidgetData }) {
  if (data.today.length === 0 && data.overdue === 0) {
    return <p className="text-sm text-muted-foreground">No chores due today.</p>;
  }
  const left = data.today.filter((c) => !c.done).length;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {data.today.length > 0 && (
        <p>
          <span className="font-display text-2xl font-semibold tabular">{left}</span>{' '}
          <span className="text-muted-foreground">of {data.today.length} left today</span>
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {data.today.slice(0, 4).map((c) => (
          <li
            key={c.choreId}
            className={c.done ? 'truncate text-muted-foreground line-through' : 'truncate'}
          >
            {c.title}
          </li>
        ))}
      </ul>
      {data.overdue > 0 && <p className="text-warning">{data.overdue} overdue from before today</p>}
    </div>
  );
}

export function HabitsContent({ data }: { data: HabitWidgetData }) {
  if (data.habits.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">No habits yet.</p>
        <Link
          to="/habits"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          Start a habit
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        <span className="font-display text-2xl font-semibold tabular">{data.doneToday}</span>{' '}
        <span className="text-muted-foreground">of {data.dueToday} done today</span>
      </p>
      <ul className="flex flex-col gap-1">
        {data.habits.slice(0, 4).map((h) => (
          <li key={h.id} className="flex items-center gap-2">
            <span
              className={
                h.today === 'DONE'
                  ? 'min-w-0 flex-1 truncate text-muted-foreground line-through'
                  : 'min-w-0 flex-1 truncate'
              }
            >
              {h.name}
            </span>
            {h.streak > 0 && (
              <span className="text-xs text-muted-foreground tabular">
                {h.streak} {h.unit === 'day' ? 'd' : 'wk'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SleepContent({ data }: { data: SleepWidgetData }) {
  if (!data.lastNight && data.nights === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">No nights logged this week.</p>
        <Link
          to="/sleep"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          Log last night
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        <span className="font-display text-2xl font-semibold tabular">
          {data.lastNight ? formatSleepMinutes(data.lastNight.sleepMinutes) : 'Not logged'}
        </span>{' '}
        <span className="text-muted-foreground">last night</span>
      </p>
      {data.lastNight && (
        <p className="text-muted-foreground tabular">
          {formatSleepMinutes(data.lastNight.inBedMinutes)} in bed
          {data.goalMinutes !== null && `, goal ${formatSleepMinutes(data.goalMinutes)}`}
        </p>
      )}
      {data.weekAvgSleepMinutes !== null && (
        <p className="text-muted-foreground tabular">
          7-day average {formatSleepMinutes(data.weekAvgSleepMinutes)} over {data.nights}{' '}
          {data.nights === 1 ? 'night' : 'nights'}
        </p>
      )}
      {data.bedtimeSpreadMinutes !== null && (
        <p className="text-muted-foreground tabular">
          Bedtime varies by about ±{data.bedtimeSpreadMinutes} min
        </p>
      )}
    </div>
  );
}

export function WellnessContent({ data }: { data: WellnessWidgetData }) {
  if (
    data.appointments.length === 0 &&
    data.ongoingSymptoms === 0 &&
    data.activeMedications === 0
  ) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">No appointments in the next 30 days.</p>
        <Link
          to="/health"
          className="text-sm text-muted-foreground underline-offset-4 transition-colors duration-150 hover:text-foreground hover:underline"
        >
          Open Health
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      {data.appointments.length === 0 ? (
        <p className="text-muted-foreground">No appointments in the next 30 days.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {data.appointments.map((a) => (
            <li key={a.id} className="flex flex-col">
              <span className="truncate">{a.title}</span>
              <span className="text-xs text-muted-foreground tabular">
                {formatDateTime(new Date(a.at))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {(data.ongoingSymptoms > 0 || data.activeMedications > 0) && (
        <p className="text-muted-foreground">
          {[
            data.ongoingSymptoms > 0 &&
              `${data.ongoingSymptoms} ongoing ${data.ongoingSymptoms === 1 ? 'symptom' : 'symptoms'}`,
            data.activeMedications > 0 &&
              `${data.activeMedications} ${data.activeMedications === 1 ? 'medication' : 'medications'} recorded`,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      )}
    </div>
  );
}

/** The top rule-based suggestions, each with what it is based on. */
export function SuggestionsContent({ data }: { data: SuggestionsWidgetData }) {
  if (data.items.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 py-1">
        <p className="text-sm text-muted-foreground">Nothing needs attention right now.</p>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2.5 text-sm">
      {data.items.map((s) => (
        <li key={s.id} className="flex items-start gap-2.5">
          <span
            aria-hidden
            className={
              s.priority === 1
                ? 'mt-1.5 size-2 shrink-0 rounded-full bg-destructive'
                : s.priority === 2
                  ? 'mt-1.5 size-2 shrink-0 rounded-full bg-warning'
                  : 'mt-1.5 size-2 shrink-0 rounded-full bg-primary'
            }
          />
          <Link to={s.link} className="min-w-0 hover:text-primary">
            <span className="block font-medium">{s.title}</span>
            <span className="block text-xs text-muted-foreground">{s.basis}</span>
          </Link>
        </li>
      ))}
      {data.total > data.items.length && (
        <li className="text-xs text-muted-foreground">
          {data.total - data.items.length} more in Reports
        </li>
      )}
    </ul>
  );
}
