/**
 * In-memory copy of the owner's data, kept in step with storage.
 *
 * Reads come from memory. Writes update memory, then storage; if storage refuses, the change
 * is rolled back and the error reaches the screen that made it. Changes made on another
 * device arrive through the live listeners and refresh whatever is on screen.
 */
import {
  COLLECTIONS,
  perCollection,
  StorageError,
  type CollectionName,
  type Identity,
  type StorageBackend,
} from './backend';
import {
  billFromJson,
  billToJson,
  budgetFromJson,
  budgetToJson,
  goalFromJson,
  goalToJson,
  recipeFromJson,
  recipeToJson,
  type RecipeRow,
  transactionFromJson,
  transactionToJson,
  type BillRow,
  type BudgetRow,
  type SavingsGoalRow,
  type TransactionRow,
  notificationFromJson,
  notificationToJson,
  profileFromJson,
  profileToJson,
  scheduleFromJson,
  scheduleToJson,
  stepLogFromJson,
  stepLogToJson,
  taskFromJson,
  taskToJson,
  type Json,
  type NotificationRow,
  type ProfileRow,
  type ScheduleRow,
  type StepLogRow,
  type TaskRow,
  foodFromJson,
  foodLogFromJson,
  foodLogToJson,
  foodToJson,
  targetsFromJson,
  targetsToJson,
  waterLogFromJson,
  waterLogToJson,
  type FoodLogRow,
  type FoodRow,
  type NutritionTargetsRow,
  type WaterLogRow,
  mealPlanFromJson,
  mealPlanToJson,
  type MealPlanRow,
  inventoryFromJson,
  inventoryToJson,
  shoppingListFromJson,
  shoppingListToJson,
  type InventoryRow,
  type ShoppingListRow,
  choreDoneFromJson,
  choreDoneToJson,
  choreFromJson,
  choreToJson,
  type ChoreDoneRow,
  type ChoreRow,
  goalEntryFromJson,
  goalEntryToJson,
  lifeGoalFromJson,
  lifeGoalToJson,
  habitCheckinFromJson,
  habitCheckinToJson,
  habitFromJson,
  habitToJson,
  type GoalEntryRow,
  type GoalRow,
  type HabitCheckinRow,
  type HabitRow,
  sleepGoalFromJson,
  sleepGoalToJson,
  sleepImportFromJson,
  sleepImportToJson,
  sleepLogFromJson,
  sleepLogToJson,
  sleepReminderFromJson,
  sleepReminderToJson,
  type SleepGoalRow,
  type SleepImportRow,
  type SleepLogRow,
  type SleepReminderRow,
  healthCheckFromJson,
  healthCheckToJson,
  plainCodec,
  type AiConversationRow,
  type AiStateRow,
  type AutomationLogRow,
  type AutomationRuleRow,
  type PhotoAnalysisRow,
  type WeeklyReportRow,
  healthProfileFromJson,
  healthProfileToJson,
  healthRecordFromJson,
  healthRecordToJson,
  type HealthCheckRow,
  type HealthProfileRow,
  type HealthRecordRow,
} from './records';
import { ON_DEVICE } from './edition';

interface RowTypes {
  schedules: ScheduleRow;
  tasks: TaskRow;
  notifications: NotificationRow;
  steplogs: StepLogRow;
  transactions: TransactionRow;
  bills: BillRow;
  budgets: BudgetRow;
  savings: SavingsGoalRow;
  recipes: RecipeRow;
  foods: FoodRow;
  foodlogs: FoodLogRow;
  waterlogs: WaterLogRow;
  nutritiontargets: NutritionTargetsRow;
  mealplans: MealPlanRow;
  shoppinglists: ShoppingListRow;
  inventory: InventoryRow;
  chores: ChoreRow;
  chorelog: ChoreDoneRow;
  habits: HabitRow;
  habitlog: HabitCheckinRow;
  goals: GoalRow;
  goallog: GoalEntryRow;
  sleeplogs: SleepLogRow;
  sleepgoal: SleepGoalRow;
  sleepreminders: SleepReminderRow;
  sleepimports: SleepImportRow;
  healthrecords: HealthRecordRow;
  healthreadings: HealthRecordRow;
  healthprofile: HealthProfileRow;
  healthchecks: HealthCheckRow;
  aistate: AiStateRow;
  automationrules: AutomationRuleRow;
  automationlogs: AutomationLogRow;
  weeklyreports: WeeklyReportRow;
  aiconversations: AiConversationRow;
  photoanalyses: PhotoAnalysisRow;
}

const codecs: {
  [K in CollectionName]: { to(row: RowTypes[K]): Json; from(j: Json): RowTypes[K] };
} = {
  schedules: { to: scheduleToJson, from: scheduleFromJson },
  tasks: { to: taskToJson, from: taskFromJson },
  notifications: { to: notificationToJson, from: notificationFromJson },
  steplogs: { to: stepLogToJson, from: stepLogFromJson },
  transactions: { to: transactionToJson, from: transactionFromJson },
  bills: { to: billToJson, from: billFromJson },
  budgets: { to: budgetToJson, from: budgetFromJson },
  savings: { to: goalToJson, from: goalFromJson },
  recipes: { to: recipeToJson, from: recipeFromJson },
  foods: { to: foodToJson, from: foodFromJson },
  foodlogs: { to: foodLogToJson, from: foodLogFromJson },
  waterlogs: { to: waterLogToJson, from: waterLogFromJson },
  nutritiontargets: { to: targetsToJson, from: targetsFromJson },
  mealplans: { to: mealPlanToJson, from: mealPlanFromJson },
  shoppinglists: { to: shoppingListToJson, from: shoppingListFromJson },
  inventory: { to: inventoryToJson, from: inventoryFromJson },
  chores: { to: choreToJson, from: choreFromJson },
  chorelog: { to: choreDoneToJson, from: choreDoneFromJson },
  habits: { to: habitToJson, from: habitFromJson },
  habitlog: { to: habitCheckinToJson, from: habitCheckinFromJson },
  goals: { to: lifeGoalToJson, from: lifeGoalFromJson },
  goallog: { to: goalEntryToJson, from: goalEntryFromJson },
  sleeplogs: { to: sleepLogToJson, from: sleepLogFromJson },
  sleepgoal: { to: sleepGoalToJson, from: sleepGoalFromJson },
  sleepreminders: { to: sleepReminderToJson, from: sleepReminderFromJson },
  sleepimports: { to: sleepImportToJson, from: sleepImportFromJson },
  healthrecords: { to: healthRecordToJson, from: healthRecordFromJson },
  healthreadings: { to: healthRecordToJson, from: healthRecordFromJson },
  healthprofile: { to: healthProfileToJson, from: healthProfileFromJson },
  healthchecks: { to: healthCheckToJson, from: healthCheckFromJson },
  aistate: plainCodec<AiStateRow>({ enabled: false, decidedAt: null }),
  automationrules: plainCodec<AutomationRuleRow>({ enabled: true, time: null, weekdays: null }),
  automationlogs: plainCodec<AutomationLogRow>({
    date: '1970-01-01',
    kind: '',
    runKey: '',
    status: 'SKIPPED',
    attempts: 1,
    manual: false,
    late: false,
    scheduledFor: null,
    startedAt: '1970-01-01T00:00:00.000Z',
    finishedAt: '1970-01-01T00:00:00.000Z',
    message: null,
    error: null,
  }),
  weeklyreports: plainCodec<WeeklyReportRow>({ report: {}, summary: null, savedAt: '' }),
  aiconversations: plainCodec<AiConversationRow>({
    title: '',
    createdAt: '',
    updatedAt: '',
    messages: [],
  }),
  photoanalyses: plainCodec<PhotoAnalysisRow>({
    meal: 'LUNCH',
    status: 'PENDING',
    items: [],
    notes: '',
    createdAt: '',
    decidedAt: null,
    foodLogIds: [],
  }),
};

/**
 * Collections kept as one document per month, `{ month, items: { [id]: row | null } }`, for
 * records that pile up. Saves merge into the month, so entries from two devices don't overwrite
 * each other; null marks a deletion.
 */
const MONTHLY: Partial<Record<CollectionName, (row: { date: string }) => string>> = {
  transactions: (row) => row.date.slice(0, 7),
  foodlogs: (row) => row.date.slice(0, 7),
  waterlogs: (row) => row.date.slice(0, 7),
  mealplans: (row) => row.date.slice(0, 7),
  chorelog: (row) => row.date.slice(0, 7),
  habitlog: (row) => row.date.slice(0, 7),
  goallog: (row) => row.date.slice(0, 7),
  sleeplogs: (row) => row.date.slice(0, 7),
  healthreadings: (row) => row.date.slice(0, 7),
  automationlogs: (row) => row.date.slice(0, 7),
};

export type StoreStatus =
  | { state: 'connecting'; slow: boolean }
  | { state: 'unavailable' }
  | { state: 'ready'; error: string | null };

type Source = CollectionName | 'profile';
const SOURCES: readonly Source[] = [...COLLECTIONS, 'profile'];

export class LocalStore {
  readonly rows: { [K in CollectionName]: Map<string, RowTypes[K]> } = perCollection(
    () => new Map(),
  ) as never;
  profile: ProfileRow | null = null;
  /** For monthly collections: id → the month document holding it. */
  private readonly monthOf = perCollection(() => new Map<string, string>());
  identity: Identity | null = null;

  /** Serialised copy of what storage holds, to tell real changes from echoes of our writes. */
  private readonly stored: { [K in CollectionName]: Map<string, string> } = perCollection(
    () => new Map<string, string>(),
  );
  private storedProfile: string | null = null;
  private readonly seen = new Set<Source>();
  private readonly confirmed = new Set<Source>();
  private readonly changeListeners = new Set<() => void>();
  private readonly statusListeners = new Set<(s: StoreStatus) => void>();
  private _status: StoreStatus = { state: 'connecting', slow: false };
  private readyResolve!: () => void;
  private readonly readyPromise = new Promise<void>((resolve) => (this.readyResolve = resolve));
  private started = false;

  constructor(private readonly backend: StorageBackend) {}

  get status(): StoreStatus {
    return this._status;
  }

  private setStatus(status: StoreStatus) {
    this._status = status;
    for (const listener of this.statusListeners) listener(status);
  }

  onStatus(listener: (s: StoreStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Fires when data changed from outside this page (another device, another tab). */
  onExternalChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    const slowTimer = setTimeout(() => {
      if (this._status.state === 'connecting') this.setStatus({ state: 'connecting', slow: true });
    }, 10_000);

    void this.backend
      .connect()
      .then((identity) => {
        if (!identity) {
          clearTimeout(slowTimer);
          this.setStatus({ state: 'unavailable' });
          return;
        }
        this.identity = identity;
        this.backend.listen({
          collection: (name, docs, confirmed) => this.receive(name, docs, confirmed),
          profile: (doc, confirmed) => this.receiveProfile(doc, confirmed),
          error: (error) => {
            if (this._status.state === 'connecting') return; // still waiting: the slow notice covers it
            this.setStatus({ state: 'ready', error: error.message });
          },
        });
        void this.readyPromise.then(() => clearTimeout(slowTimer));
      })
      .catch(() => {
        clearTimeout(slowTimer);
        this.setStatus({ state: 'unavailable' });
      });
  }

  ready(): Promise<void> {
    this.start();
    return this.readyPromise;
  }

  private markSeen(source: Source, confirmed: boolean) {
    this.seen.add(source);
    if (confirmed) this.confirmed.add(source);
    if (this._status.state === 'connecting' && SOURCES.every((s) => this.seen.has(s))) {
      this.setStatus({ state: 'ready', error: null });
      this.readyResolve();
    }
  }

  private receive(name: CollectionName, docs: Json[], confirmed: boolean) {
    if (MONTHLY[name]) {
      const flattened: Json[] = [];
      const months = this.monthOf[name];
      months.clear();
      for (const doc of docs) {
        const month = typeof doc.month === 'string' ? doc.month : null;
        const items =
          doc.items && typeof doc.items === 'object'
            ? (doc.items as Record<string, Json | null>)
            : {};
        if (!month) continue;
        for (const [id, item] of Object.entries(items)) {
          if (!item || item.id !== id) continue;
          flattened.push(item);
          months.set(id, month);
        }
      }
      docs = flattened;
    }
    const codec = codecs[name];
    const nextRows = new Map<string, RowTypes[CollectionName]>();
    const nextStored = new Map<string, string>();
    for (const doc of docs) {
      try {
        const row = codec.from(doc);
        nextRows.set(row.id, row);
        nextStored.set(row.id, JSON.stringify(codec.to(row as never)));
      } catch {
        // A malformed document is skipped rather than trusted.
      }
    }
    const previous = this.stored[name];
    let changed = previous.size !== nextStored.size;
    if (!changed) {
      for (const [id, json] of nextStored) {
        if (previous.get(id) !== json) {
          changed = true;
          break;
        }
      }
    }
    if (changed) {
      (this.rows as Record<CollectionName, Map<string, unknown>>)[name] = nextRows;
      this.stored[name] = nextStored;
    }
    const wasReady = this._status.state === 'ready';
    this.markSeen(name, confirmed);
    if (changed && wasReady) this.emitChange();
  }

  private receiveProfile(doc: Json | null, confirmed: boolean) {
    let next: ProfileRow | null;
    try {
      next = doc ? profileFromJson(doc) : null;
    } catch {
      next = null;
    }
    const json = next ? JSON.stringify(profileToJson(next)) : null;
    const changed = json !== this.storedProfile;
    if (changed) {
      this.profile = next;
      this.storedProfile = json;
    }
    const wasReady = this._status.state === 'ready';
    this.markSeen('profile', confirmed);
    if (changed && wasReady) this.emitChange();
  }

  private changeTimer: ReturnType<typeof setTimeout> | null = null;
  private emitChange() {
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      for (const listener of this.changeListeners) listener();
    }, 150);
  }

  /** Nothing is written until storage has confirmed what it holds. */
  private assertWritable() {
    if (!SOURCES.every((s) => this.confirmed.has(s))) {
      throw new StorageError(
        'unavailable',
        ON_DEVICE
          ? 'Still loading your data. Try again in a moment.'
          : 'Still loading your data from Claude. Try again in a moment.',
      );
    }
  }

  async put<K extends CollectionName>(name: K, row: RowTypes[K]): Promise<void> {
    if (MONTHLY[name]) return this.putMonthly(name, row as RowTypes[K] & { date: string });
    this.assertWritable();
    const map = this.rows[name] as Map<string, RowTypes[K]>;
    const previousRow = map.get(row.id);
    const previousJson = this.stored[name].get(row.id);
    const json = codecs[name].to(row as never);
    map.set(row.id, row);
    this.stored[name].set(row.id, JSON.stringify(json));
    try {
      await this.backend.write(name, row.id, json);
    } catch (error) {
      if (previousRow) map.set(row.id, previousRow);
      else map.delete(row.id);
      if (previousJson !== undefined) this.stored[name].set(row.id, previousJson);
      else this.stored[name].delete(row.id);
      throw error;
    }
  }

  async remove(name: CollectionName, id: string): Promise<void> {
    if (MONTHLY[name]) return this.removeMonthly(name, id);
    this.assertWritable();
    const map = this.rows[name] as Map<string, unknown>;
    const previousRow = map.get(id);
    const previousJson = this.stored[name].get(id);
    map.delete(id);
    this.stored[name].delete(id);
    try {
      await this.backend.write(name, id, null);
    } catch (error) {
      if (previousRow !== undefined) map.set(id, previousRow);
      if (previousJson !== undefined) this.stored[name].set(id, previousJson);
      throw error;
    }
  }

  async putProfile(profile: ProfileRow): Promise<void> {
    this.assertWritable();
    const previous = this.profile;
    const previousJson = this.storedProfile;
    const json = profileToJson(profile);
    this.profile = profile;
    this.storedProfile = JSON.stringify(json);
    try {
      await this.backend.write('profile', 'profile', json);
    } catch (error) {
      this.profile = previous;
      this.storedProfile = previousJson;
      throw error;
    }
  }

  private async putMonthly<K extends CollectionName>(
    name: K,
    row: RowTypes[K] & { date: string },
  ): Promise<void> {
    this.assertWritable();
    const map = this.rows[name] as Map<string, RowTypes[K]>;
    const months = this.monthOf[name];
    const previousRow = map.get(row.id);
    const previousJson = this.stored[name].get(row.id);
    const previousMonth = months.get(row.id);
    const month = MONTHLY[name]!(row);
    const json = codecs[name].to(row as never);
    map.set(row.id, row);
    this.stored[name].set(row.id, JSON.stringify(json));
    months.set(row.id, month);
    try {
      if (previousMonth && previousMonth !== month) {
        await this.backend.merge(name, previousMonth, { items: { [row.id]: null } });
      }
      await this.backend.merge(name, month, { month, items: { [row.id]: json } });
    } catch (error) {
      if (previousRow) map.set(row.id, previousRow);
      else map.delete(row.id);
      if (previousJson !== undefined) this.stored[name].set(row.id, previousJson);
      else this.stored[name].delete(row.id);
      if (previousMonth) months.set(row.id, previousMonth);
      else months.delete(row.id);
      throw error;
    }
  }

  /**
   * Adds new rows to a monthly collection with one write per month, for imports. The rows must
   * be new (not already stored).
   */
  async putManyMonthly<K extends CollectionName>(
    name: K,
    rows: Array<RowTypes[K] & { date: string }>,
  ): Promise<void> {
    const monthFor = MONTHLY[name];
    if (!monthFor) throw new Error(`${name} is not a monthly collection`);
    this.assertWritable();
    const map = this.rows[name] as Map<string, RowTypes[K]>;
    const byMonth = new Map<string, Json>();
    for (const row of rows) {
      const month = monthFor(row);
      const json = codecs[name].to(row as never);
      const items = (byMonth.get(month) ?? {}) as Json;
      items[row.id] = json;
      byMonth.set(month, items);
      map.set(row.id, row);
      this.stored[name].set(row.id, JSON.stringify(json));
      this.monthOf[name].set(row.id, month);
    }
    const written: string[] = [];
    try {
      for (const [month, items] of byMonth) {
        await this.backend.merge(name, month, { month, items });
        written.push(month);
      }
    } catch (error) {
      // Months already written stay; the rest are taken back out of memory.
      for (const row of rows) {
        if (written.includes(monthFor(row))) continue;
        map.delete(row.id);
        this.stored[name].delete(row.id);
        this.monthOf[name].delete(row.id);
      }
      throw error;
    }
  }

  /** Removes rows from a monthly collection with one write per month. */
  async removeManyMonthly(name: CollectionName, ids: string[]): Promise<void> {
    if (!MONTHLY[name]) throw new Error(`${name} is not a monthly collection`);
    this.assertWritable();
    const map = this.rows[name] as Map<string, unknown>;
    const byMonth = new Map<string, string[]>();
    for (const id of ids) {
      const month = this.monthOf[name].get(id);
      if (!month || !map.has(id)) continue;
      byMonth.set(month, [...(byMonth.get(month) ?? []), id]);
    }
    for (const [month, monthIds] of byMonth) {
      await this.backend.merge(name, month, {
        items: Object.fromEntries(monthIds.map((id) => [id, null])),
      });
      for (const id of monthIds) {
        map.delete(id);
        this.stored[name].delete(id);
        this.monthOf[name].delete(id);
      }
    }
  }

  private async removeMonthly(name: CollectionName, id: string): Promise<void> {
    this.assertWritable();
    const map = this.rows[name] as Map<string, unknown>;
    const months = this.monthOf[name];
    const previousRow = map.get(id);
    const previousJson = this.stored[name].get(id);
    const month = months.get(id);
    if (previousRow === undefined || !month) return;
    map.delete(id);
    this.stored[name].delete(id);
    months.delete(id);
    try {
      await this.backend.merge(name, month, { items: { [id]: null } });
    } catch (error) {
      map.set(id, previousRow);
      if (previousJson !== undefined) this.stored[name].set(id, previousJson);
      months.set(id, month);
      throw error;
    }
  }
}
