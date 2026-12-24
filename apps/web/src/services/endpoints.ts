import type {
  AchievementsResponse,
  ActivityStatus,
  AiStatusDTO,
  AssistantConversationDTO,
  AssistantConversationDetail,
  AssistantMessageDTO,
  AuditLogEntry,
  AutomationKind,
  AutomationLogDTO,
  AutomationsResponse,
  BackupFileDTO,
  BackupOverviewDTO,
  BackupPreviewDTO,
  BillDTO,
  BillDetailResponse,
  BillPayResponse,
  BudgetResponse,
  ChallengeDTO,
  ChallengesResponse,
  ChoreAgendaResponse,
  ChoreCompletionDTO,
  ChoreDTO,
  CommandCenterDTO,
  CompleteListResponse,
  CookMatchDTO,
  DashboardLayoutItem,
  DashboardLayoutResponse,
  DashboardResponse,
  ExerciseLogDTO,
  FeedResponse,
  FinanceOptionsResponse,
  FinanceSummaryResponse,
  FoodDTO,
  FoodLogDTO,
  GoalDTO,
  GoalDetailResponse,
  HabitCalendarResponse,
  HabitDTO,
  HabitTrackerDTO,
  HealthAiStatusDTO,
  HealthCheckInput,
  HealthCheckResultDTO,
  HealthConsentDTO,
  HealthConversationDTO,
  HealthConversationDetailDTO,
  HealthProfileDTO,
  HealthRecordDTO,
  HealthRecordKind,
  HealthSummaryDTO,
  HistoryResponse,
  InventoryItemDTO,
  InventoryListResponse,
  InventoryUsageDTO,
  InvitationCreatedResponse,
  InvitationPreview,
  JoinResult,
  MeResponse,
  MealEatenResponse,
  MealPlanDTO,
  MealPlanRangeResponse,
  MealSlot,
  MessageDTO,
  MessageResponse,
  NoteDTO,
  NotificationDTO,
  NotificationPreferences,
  NotificationsResponse,
  NutritionDayResponse,
  NutritionTargetsDTO,
  NutritionWeekResponse,
  OccurrencesResponse,
  Paginated,
  PartnerPermission,
  PartnerRole,
  PlannedGroceriesResponse,
  ProfileResponse,
  QuickAnswerDTO,
  QuickQuestionId,
  RecipeDTO,
  RecommendationDTO,
  ReportDTO,
  ReportKind,
  RoutineOccurrenceDTO,
  SavingsEntryResponse,
  SavingsGoalDTO,
  SavingsGoalDetailResponse,
  SavingsGoalsResponse,
  ScheduleDTO,
  ScheduleMutationResponse,
  SessionInfo,
  SettingsResponse,
  SettlementDTO,
  SetupStatusResponse,
  SharedExpenseDTO,
  SharedExpensesResponse,
  ShoppingItemDTO,
  ShoppingListDTO,
  ShoppingListDetailResponse,
  SleepAnalyticsResponse,
  SleepGoalDTO,
  SleepImportDTO,
  SleepImportResponse,
  SleepLogDTO,
  SleepReminderDTO,
  TaskCategoryDTO,
  TaskCompleteResponse,
  SearchResponse,
  TaskDTO,
  ThreadSummaryDTO,
  ThreadType,
  TimelineResponse,
  TogetherOverview,
  TransactionDTO,
  TransactionsResponse,
  UseRecipeResponse,
  WaterLogDTO,
  WellnessCheckinDTO,
  WellnessGoalsDTO,
  WellnessTodayResponse,
  WellnessWeekResponse,
  WorkspaceResponse,
} from '@sls/shared';
import type {
  ChangeEmailInput,
  AcceptInvitationInput,
  AiRecipeIdea,
  AutomationRulePatchInput,
  BillInput,
  BillPatchInput,
  BillPayInput,
  BudgetInput,
  ChallengeCheckinInput,
  ChallengeInput,
  ChangePasswordInput,
  CheckinInput,
  ChoreCompleteInput,
  ChoreInput,
  ChorePatchInput,
  CompleteListInput,
  CompleteSetupInput,
  CookingIdeasRequestInput,
  ExerciseInput,
  FoodInput,
  FoodLogInput,
  FoodLogPatchInput,
  FoodPatchInput,
  FoodPhotoItem,
  GoalEntryInput,
  GoalInput,
  GoalPatchInput,
  HabitCheckinInput,
  HabitInput,
  HabitPatchInput,
  HealthConsentInput,
  HealthProfileInput,
  HealthRecordInputMap,
  InventoryAdjustInput,
  InventoryItemInput,
  InventoryItemPatchInput,
  InvitationInput,
  ListFromPlanInput,
  LoginInput,
  MealEatenInput,
  MealPlanInput,
  MealPlanPatchInput,
  MoveOccurrenceInput,
  NoteInput,
  NotePatchInput,
  NutritionTargetsInput,
  PhotoConfirmInput,
  ProfilePatchInput,
  RecipeInput,
  RecipePatchInput,
  RegisterInput,
  ResetPasswordInput,
  SavingsEntryInput,
  SavingsGoalInput,
  SavingsGoalPatchInput,
  ScheduleInput,
  SchedulePatchInput,
  SettlementInput,
  SetupOwnerInput,
  SharedExpenseInput,
  SharedExpensePatchInput,
  ShoppingItemInput,
  ShoppingItemPatchInput,
  ShoppingListInput,
  ShoppingListPatchInput,
  SleepGoalInput,
  SleepImportInput,
  SleepLogInput,
  SleepLogPatchInput,
  SleepReminderInput,
  SleepReminderPatchInput,
  TaskInput,
  TaskPatchInput,
  TransactionInput,
  TransactionPatchInput,
  UpdatePreferencesInput,
  UpdateProfileInput,
  UseRecipeInput,
  WaterLogInput,
  WellnessGoalsInput,
} from '@sls/validation';
import { api, apiBlob, apiText } from './api';

/** Typed wrappers for every /api/v1 endpoint the web client uses. */

export const authApi = {
  setupStatus: () => api<SetupStatusResponse>('/auth/setup-status'),
  me: () => api<MeResponse>('/auth/me'),
  setup: (input: SetupOwnerInput) =>
    api<MeResponse>('/auth/setup', { method: 'POST', body: input }),
  login: (input: LoginInput) => api<MeResponse>('/auth/login', { method: 'POST', body: input }),
  logout: () => api<{ csrfToken: string }>('/auth/logout', { method: 'POST' }),
  changePassword: (input: ChangePasswordInput) =>
    api<void>('/auth/change-password', { method: 'POST', body: input }),
  sessions: () => api<{ items: SessionInfo[] }>('/auth/sessions'),
  revokeSession: (id: string) =>
    api<void>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  acceptInvitation: (input: AcceptInvitationInput) =>
    api<MeResponse>('/auth/accept-invitation', { method: 'POST', body: input }),
  register: (input: RegisterInput) =>
    api<MeResponse>('/auth/register', { method: 'POST', body: input }),
  verifyEmail: (token: string) =>
    api<MessageResponse>('/auth/verify-email', { method: 'POST', body: { token } }),
  resendVerification: () =>
    api<MessageResponse>('/auth/resend-verification', { method: 'POST', space: 'personal' }),
  forgotPassword: (email: string) =>
    api<MessageResponse>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (input: ResetPasswordInput) =>
    api<void>('/auth/reset-password', { method: 'POST', body: input }),
  completeSetup: (input: CompleteSetupInput) =>
    api<void>('/auth/complete-setup', { method: 'POST', body: input, space: 'personal' }),
};

/** V2: your own profile and photo (always your own space). */
export const profileApi = {
  changeEmail: (input: ChangeEmailInput) =>
    api<ProfileResponse>('/users/me/email', { method: 'POST', body: input, space: 'personal' }),
  get: () => api<ProfileResponse>('/users/me/profile', { space: 'personal' }),
  update: (patch: ProfilePatchInput) =>
    api<ProfileResponse>('/users/me/profile', { method: 'PATCH', body: patch, space: 'personal' }),
  setAvatar: (dataUrl: string) =>
    api<ProfileResponse>('/users/me/avatar', {
      method: 'PUT',
      body: { dataUrl },
      space: 'personal',
    }),
  removeAvatar: () =>
    api<ProfileResponse>('/users/me/avatar', { method: 'DELETE', space: 'personal' }),
};

export const settingsApi = {
  get: () => api<SettingsResponse>('/settings'),
  updateProfile: (input: UpdateProfileInput) =>
    api<SettingsResponse>('/settings/profile', { method: 'PATCH', body: input }),
  saveLayout: (layout: DashboardLayoutItem[]) =>
    api<DashboardLayoutResponse>('/settings/dashboard-layout', { method: 'PUT', body: { layout } }),
  resetLayout: () =>
    api<DashboardLayoutResponse>('/settings/dashboard-layout', { method: 'DELETE' }),
  updatePreferences: (input: UpdatePreferencesInput) =>
    api<SettingsResponse>('/settings/preferences', { method: 'PATCH', body: input }),
};

export const categoriesApi = {
  list: () => api<{ items: TaskCategoryDTO[] }>('/task-categories'),
};

export const schedulesApi = {
  history: (id: string) => api<HistoryResponse>(`/schedules/${id}/history`),
  occurrences: (start: string, end: string) =>
    api<OccurrencesResponse>(`/schedules?start=${start}&end=${end}`),
  get: (id: string) => api<{ schedule: ScheduleDTO }>(`/schedules/${id}`),
  create: (input: ScheduleInput) =>
    api<ScheduleMutationResponse>('/schedules', { method: 'POST', body: input }),
  update: (id: string, patch: SchedulePatchInput) =>
    api<ScheduleMutationResponse>(`/schedules/${id}`, { method: 'PATCH', body: patch }),
  /** Called only after the person confirmed in the interface (a partner's deletes need it). */
  remove: (id: string) => api<void>(`/schedules/${id}?confirm=true`, { method: 'DELETE' }),
  moveOccurrence: (id: string, originalStart: number, input: MoveOccurrenceInput) =>
    api<ScheduleMutationResponse>(`/schedules/${id}/occurrences/${originalStart}`, {
      method: 'PUT',
      body: input,
    }),
  cancelOccurrence: (id: string, originalStart: number) =>
    api<void>(`/schedules/${id}/occurrences/${originalStart}?confirm=true`, { method: 'DELETE' }),
  setStatus: (id: string, originalStart: number, status: ActivityStatus) =>
    api<{ schedule: ScheduleDTO }>(`/schedules/${id}/occurrences/${originalStart}/status`, {
      method: 'PUT',
      body: { status },
    }),
  setStep: (id: string, stepId: string, date: string, completed: boolean) =>
    api<RoutineOccurrenceDTO>(`/schedules/${id}/steps/${stepId}/completions/${date}`, {
      method: completed ? 'PUT' : 'DELETE',
    }),
};

export const searchApi = {
  find: (q: string, signal?: AbortSignal) =>
    api<SearchResponse>(`/search?q=${encodeURIComponent(q)}`, { signal }),
};

export const tasksApi = {
  get: (id: string) => api<{ task: TaskDTO }>(`/tasks/${id}`),
  list: (status: 'open' | 'completed', page = 1, pageSize = 200) =>
    api<Paginated<TaskDTO>>(`/tasks?status=${status}&page=${page}&pageSize=${pageSize}`),
  create: (input: TaskInput) =>
    api<{ task: TaskDTO }>('/tasks', {
      method: 'POST',
      body: input,
      queue: { kind: 'task-create', label: `New task: ${input.title}` },
    }),
  update: (id: string, patch: TaskPatchInput) =>
    api<{ task: TaskDTO }>(`/tasks/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/tasks/${id}?confirm=true`, { method: 'DELETE' }),
  history: (id: string) => api<HistoryResponse>(`/tasks/${id}/history`),
  setCompleted: (id: string, completed: boolean, title = 'a task') =>
    api<TaskCompleteResponse>(`/tasks/${id}/${completed ? 'complete' : 'reopen'}`, {
      method: 'POST',
      queue: completed
        ? { kind: 'task-complete', label: `Done: ${title}` }
        : { kind: 'task-reopen', label: `Not done: ${title}` },
    }),
};

export const notificationsApi = {
  list: (page = 1, unreadOnly = false, pageSize = 20) =>
    api<NotificationsResponse>(
      `/notifications?page=${page}&pageSize=${pageSize}&unreadOnly=${unreadOnly}`,
    ),
  unreadCount: () => api<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) =>
    api<{ notification: NotificationDTO }>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllRead: () => api<{ updated: number }>('/notifications/read-all', { method: 'POST' }),
};

export const dashboardApi = {
  get: () => api<DashboardResponse>('/dashboard'),
};

export const auditApi = {
  list: (page: number, pageSize = 10, actor?: 'owner' | 'partner') =>
    api<Paginated<AuditLogEntry>>(
      `/audit-logs?page=${page}&pageSize=${pageSize}${actor ? `&actor=${actor}` : ''}`,
    ),
};

const qs = (params: Record<string, string | number | undefined>) =>
  Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');

export interface TransactionFilters {
  from?: string;
  to?: string;
  type?: 'INCOME' | 'EXPENSE';
  category?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export const financeApi = {
  options: () => api<FinanceOptionsResponse>('/finance/options'),
  summary: (month: string) => api<FinanceSummaryResponse>(`/finance/summary?month=${month}`),
  transactions: (filters: TransactionFilters) =>
    api<TransactionsResponse>(`/finance/transactions?${qs({ ...filters })}`),
  create: (input: TransactionInput) =>
    api<{ transaction: TransactionDTO }>('/finance/transactions', {
      method: 'POST',
      body: input,
      queue: {
        kind: 'transaction-create',
        label: `${input.type === 'INCOME' ? 'Income' : 'Expense'}: ₱${input.amount}${input.description ? `, ${input.description}` : ''}`,
      },
    }),
  update: (id: string, patch: TransactionPatchInput) =>
    api<{ transaction: TransactionDTO }>(`/finance/transactions/${id}`, {
      method: 'PATCH',
      body: patch,
    }),
  remove: (id: string) =>
    api<void>(`/finance/transactions/${id}?confirm=true`, { method: 'DELETE' }),
  exportCsv: (from: string, to: string) =>
    apiText(`/finance/transactions/export?${qs({ from, to })}`),
};

export const budgetsApi = {
  get: (month: string) => api<BudgetResponse>(`/budgets?month=${month}`),
  save: (input: BudgetInput) => api<BudgetResponse>('/budgets', { method: 'POST', body: input }),
};

export const billsApi = {
  list: (status: 'active' | 'archived' | 'all' = 'active') =>
    api<{ items: BillDTO[] }>(`/bills?status=${status}`),
  detail: (id: string) => api<BillDetailResponse>(`/bills/${id}`),
  create: (input: BillInput) => api<{ bill: BillDTO }>('/bills', { method: 'POST', body: input }),
  update: (id: string, patch: BillPatchInput) =>
    api<{ bill: BillDTO }>(`/bills/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/bills/${id}`, { method: 'DELETE' }),
  pay: (id: string, input: BillPayInput) =>
    api<BillPayResponse>(`/bills/${id}/pay`, { method: 'POST', body: input }),
  undoPayment: (id: string, paymentId: string) =>
    api<void>(`/bills/${id}/payments/${paymentId}`, { method: 'DELETE' }),
};

export const savingsApi = {
  goals: (archived = false) => api<SavingsGoalsResponse>(`/savings/goals?archived=${archived}`),
  goal: (id: string) => api<SavingsGoalDetailResponse>(`/savings/goals/${id}`),
  create: (input: SavingsGoalInput) =>
    api<{ goal: SavingsGoalDTO }>('/savings/goals', { method: 'POST', body: input }),
  update: (id: string, patch: SavingsGoalPatchInput) =>
    api<{ goal: SavingsGoalDTO }>(`/savings/goals/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/savings/goals/${id}`, { method: 'DELETE' }),
  addEntry: (input: SavingsEntryInput) =>
    api<SavingsEntryResponse>('/savings/entries', { method: 'POST', body: input }),
};

export interface RecipeFilters {
  q?: string;
  category?: string;
  favorite?: boolean;
}

export const recipesApi = {
  list: (filters: RecipeFilters = {}) =>
    api<{ items: RecipeDTO[] }>(
      `/recipes?${qs({ q: filters.q, category: filters.category, favorite: filters.favorite === undefined ? undefined : String(filters.favorite) })}`,
    ),
  get: (id: string) => api<{ recipe: RecipeDTO }>(`/recipes/${id}`),
  create: (input: RecipeInput) =>
    api<{ recipe: RecipeDTO }>('/recipes', { method: 'POST', body: input }),
  update: (id: string, patch: RecipePatchInput) =>
    api<{ recipe: RecipeDTO }>(`/recipes/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/recipes/${id}`, { method: 'DELETE' }),
};

export const nutritionApi = {
  foods: (q?: string) => api<{ items: FoodDTO[] }>(`/nutrition/foods?${qs({ q })}`),
  createFood: (input: FoodInput) =>
    api<{ food: FoodDTO }>('/nutrition/foods', { method: 'POST', body: input }),
  updateFood: (id: string, patch: FoodPatchInput) =>
    api<{ food: FoodDTO }>(`/nutrition/foods/${id}`, { method: 'PATCH', body: patch }),
  removeFood: (id: string) => api<void>(`/nutrition/foods/${id}`, { method: 'DELETE' }),
  targets: () => api<{ targets: NutritionTargetsDTO }>('/nutrition/targets'),
  setTargets: (input: NutritionTargetsInput) =>
    api<{ targets: NutritionTargetsDTO }>('/nutrition/targets', { method: 'PUT', body: input }),
  day: (date: string) => api<NutritionDayResponse>(`/nutrition/day?${qs({ date })}`),
  week: (date: string) => api<NutritionWeekResponse>(`/nutrition/week?${qs({ date })}`),
  log: (input: FoodLogInput) =>
    api<{ entry: FoodLogDTO }>('/nutrition/logs', { method: 'POST', body: input }),
  removeLog: (id: string) => api<void>(`/nutrition/logs/${id}`, { method: 'DELETE' }),
  updateLog: (id: string, patch: FoodLogPatchInput) =>
    api<{ entry: FoodLogDTO }>(`/nutrition/logs/${id}`, { method: 'PATCH', body: patch }),
  addWater: (input: WaterLogInput) =>
    api<{ water: WaterLogDTO }>('/nutrition/water', { method: 'POST', body: input }),
  removeWater: (id: string) => api<void>(`/nutrition/water/${id}`, { method: 'DELETE' }),
};

export const mealPlansApi = {
  range: (from: string, to: string) =>
    api<MealPlanRangeResponse>(`/meal-plans?${qs({ from, to })}`),
  groceries: (from: string, to: string) =>
    api<PlannedGroceriesResponse>(`/meal-plans/groceries?${qs({ from, to })}`),
  create: (input: MealPlanInput) =>
    api<{ plan: MealPlanDTO }>('/meal-plans', { method: 'POST', body: input }),
  update: (id: string, patch: MealPlanPatchInput) =>
    api<{ plan: MealPlanDTO }>(`/meal-plans/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/meal-plans/${id}`, { method: 'DELETE' }),
  eaten: (id: string, input: MealEatenInput) =>
    api<MealEatenResponse>(`/meal-plans/${id}/eaten`, { method: 'POST', body: input }),
  skip: (id: string) =>
    api<{ plan: MealPlanDTO }>(`/meal-plans/${id}/skip`, { method: 'POST', body: {} }),
  undo: (id: string) =>
    api<{ plan: MealPlanDTO }>(`/meal-plans/${id}/undo`, { method: 'POST', body: {} }),
};

export const groceriesApi = {
  lists: () => api<{ items: ShoppingListDTO[] }>('/groceries/lists'),
  list: (id: string) => api<ShoppingListDetailResponse>(`/groceries/lists/${id}`),
  create: (input: ShoppingListInput) =>
    api<ShoppingListDetailResponse>('/groceries/lists', { method: 'POST', body: input }),
  fromPlan: (input: ListFromPlanInput) =>
    api<ShoppingListDetailResponse>('/groceries/lists/from-plan', { method: 'POST', body: input }),
  updateList: (id: string, patch: ShoppingListPatchInput) =>
    api<ShoppingListDetailResponse>(`/groceries/lists/${id}`, { method: 'PATCH', body: patch }),
  removeList: (id: string) => api<void>(`/groceries/lists/${id}`, { method: 'DELETE' }),
  addItem: (listId: string, input: ShoppingItemInput) =>
    api<{ item: ShoppingItemDTO }>(`/groceries/lists/${listId}/items`, {
      method: 'POST',
      body: input,
    }),
  updateItem: (id: string, patch: ShoppingItemPatchInput) =>
    api<{ item: ShoppingItemDTO }>(`/groceries/items/${id}`, { method: 'PATCH', body: patch }),
  removeItem: (id: string) => api<void>(`/groceries/items/${id}`, { method: 'DELETE' }),
  complete: (id: string, input: CompleteListInput) =>
    api<CompleteListResponse>(`/groceries/lists/${id}/complete`, { method: 'POST', body: input }),
};

export const inventoryApi = {
  list: (filters: { location?: string; q?: string } = {}) =>
    api<InventoryListResponse>(`/inventory?${qs(filters)}`),
  create: (input: InventoryItemInput) =>
    api<{ item: InventoryItemDTO }>('/inventory', { method: 'POST', body: input }),
  update: (id: string, patch: InventoryItemPatchInput) =>
    api<{ item: InventoryItemDTO }>(`/inventory/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/inventory/${id}`, { method: 'DELETE' }),
  adjust: (id: string, input: InventoryAdjustInput) =>
    api<{ item: InventoryItemDTO }>(`/inventory/${id}/adjust`, { method: 'POST', body: input }),
  usage: (id: string) => api<{ items: InventoryUsageDTO[] }>(`/inventory/${id}/usage`),
  useRecipe: (input: UseRecipeInput) =>
    api<UseRecipeResponse>('/inventory/use-recipe', { method: 'POST', body: input }),
};

export const householdApi = {
  chores: () => api<{ items: ChoreDTO[] }>('/household/chores'),
  agenda: (from: string, to: string) =>
    api<ChoreAgendaResponse>(`/household/agenda?${qs({ from, to })}`),
  create: (input: ChoreInput) =>
    api<{ chore: ChoreDTO }>('/household/chores', { method: 'POST', body: input }),
  update: (id: string, patch: ChorePatchInput) =>
    api<{ chore: ChoreDTO }>(`/household/chores/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/household/chores/${id}`, { method: 'DELETE' }),
  done: (id: string, input: ChoreCompleteInput) =>
    api<{ chore: ChoreDTO }>(`/household/chores/${id}/done`, { method: 'POST', body: input }),
  undo: (id: string, date: string) =>
    api<{ chore: ChoreDTO }>(`/household/chores/${id}/done/${date}`, { method: 'DELETE' }),
  history: (id: string) => api<{ items: ChoreCompletionDTO[] }>(`/household/chores/${id}/history`),
};

export const habitsApi = {
  list: () => api<{ items: HabitDTO[] }>('/habits'),
  create: (input: HabitInput) =>
    api<{ habit: HabitDTO }>('/habits', { method: 'POST', body: input }),
  update: (id: string, patch: HabitPatchInput) =>
    api<{ habit: HabitDTO }>(`/habits/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/habits/${id}`, { method: 'DELETE' }),
  checkin: (id: string, input: HabitCheckinInput) =>
    api<{ habit: HabitDTO }>(`/habits/${id}/checkin`, { method: 'PUT', body: input }),
  calendar: (id: string, month: string) =>
    api<HabitCalendarResponse>(`/habits/${id}/calendar?${qs({ month })}`),
  trackers: () => api<{ items: HabitTrackerDTO[] }>('/habits/trackers'),
};

/** V2: the signed-in person's own achievements, whichever space the app shows. */
export const achievementsApi = {
  list: () => api<AchievementsResponse>('/achievements'),
};

/** V2: challenges shared with the partner. */
export const challengesApi = {
  list: () => api<ChallengesResponse>('/challenges'),
  create: (input: ChallengeInput) =>
    api<{ challenge: ChallengeDTO }>('/challenges', { method: 'POST', body: input }),
  checkin: (id: string, input: ChallengeCheckinInput) =>
    api<{ challenge: ChallengeDTO }>(`/challenges/${id}/checkin`, { method: 'PUT', body: input }),
  remove: (id: string) => api<void>(`/challenges/${id}`, { method: 'DELETE' }),
};

/** V2: invitations to your own confirmed email, answered inside the app. */
export const myInvitationsApi = {
  list: () =>
    api<{
      emailVerified: boolean;
      items: Array<{ id: string; ownerName: string; createdAt: string; expiresAt: string }>;
    }>('/invitations/mine', { space: 'personal' }),
  accept: (id: string) =>
    api<JoinResult>(`/invitations/${id}/accept`, { method: 'POST', space: 'personal' }),
  decline: (id: string) =>
    api<void>(`/invitations/${id}/decline`, { method: 'POST', space: 'personal' }),
};

export const goalsApi = {
  list: () => api<{ items: GoalDTO[] }>('/goals'),
  get: (id: string) => api<GoalDetailResponse>(`/goals/${id}`),
  create: (input: GoalInput) => api<{ goal: GoalDTO }>('/goals', { method: 'POST', body: input }),
  update: (id: string, patch: GoalPatchInput) =>
    api<{ goal: GoalDTO }>(`/goals/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/goals/${id}`, { method: 'DELETE' }),
  addEntry: (id: string, input: GoalEntryInput) =>
    api<GoalDetailResponse>(`/goals/${id}/entries`, { method: 'POST', body: input }),
  removeEntry: (entryId: string) =>
    api<GoalDetailResponse>(`/goals/entries/${entryId}`, { method: 'DELETE' }),
};

export const sleepApi = {
  logs: (from?: string, to?: string) =>
    api<{ items: SleepLogDTO[] }>(`/sleep/logs?${qs({ from, to })}`),
  create: (input: SleepLogInput) =>
    api<{ log: SleepLogDTO }>('/sleep/logs', { method: 'POST', body: input }),
  update: (id: string, patch: SleepLogPatchInput) =>
    api<{ log: SleepLogDTO }>(`/sleep/logs/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/sleep/logs/${id}`, { method: 'DELETE' }),
  goal: () => api<{ goal: SleepGoalDTO }>('/sleep/goals'),
  setGoal: (input: SleepGoalInput) =>
    api<{ goal: SleepGoalDTO }>('/sleep/goals', { method: 'PATCH', body: input }),
  analytics: () => api<SleepAnalyticsResponse>('/sleep/analytics'),
  reminders: () => api<{ items: SleepReminderDTO[] }>('/sleep/reminders'),
  addReminder: (input: SleepReminderInput) =>
    api<{ reminder: SleepReminderDTO }>('/sleep/reminders', { method: 'POST', body: input }),
  updateReminder: (id: string, patch: SleepReminderPatchInput) =>
    api<{ reminder: SleepReminderDTO }>(`/sleep/reminders/${id}`, { method: 'PATCH', body: patch }),
  removeReminder: (id: string) => api<void>(`/sleep/reminders/${id}`, { method: 'DELETE' }),
  imports: () => api<{ items: SleepImportDTO[] }>('/sleep/imports'),
  importCsv: (input: SleepImportInput) =>
    api<SleepImportResponse>('/sleep/imports', { method: 'POST', body: input }),
  removeImport: (id: string) => api<void>(`/sleep/imports/${id}`, { method: 'DELETE' }),
};

export const healthApi = {
  list: <K extends HealthRecordKind>(kind: K) =>
    api<{ items: HealthRecordDTO<K>[] }>(`/health/${kind}`),
  create: <K extends HealthRecordKind>(kind: K, input: HealthRecordInputMap[K]) =>
    api<{ record: HealthRecordDTO<K> }>(`/health/${kind}`, { method: 'POST', body: input }),
  update: <K extends HealthRecordKind>(kind: K, id: string, input: HealthRecordInputMap[K]) =>
    api<{ record: HealthRecordDTO<K> }>(`/health/${kind}/${id}`, { method: 'PATCH', body: input }),
  remove: (id: string) => api<void>(`/health/records/${id}`, { method: 'DELETE' }),
  removeEverything: () => api<void>('/health/data', { method: 'DELETE' }),
  profile: () => api<{ profile: HealthProfileDTO }>('/health/profile'),
  setProfile: (input: HealthProfileInput) =>
    api<{ profile: HealthProfileDTO }>('/health/profile', { method: 'PATCH', body: input }),
  setConsent: (input: HealthConsentInput) =>
    api<{ consent: HealthConsentDTO }>('/health/consents', { method: 'POST', body: input }),
  aiStatus: () => api<HealthAiStatusDTO>('/health/ai/status'),
  check: (input: { conversationId: string | null; input: HealthCheckInput }) =>
    api<{ result: HealthCheckResultDTO }>('/health/ai/check', { method: 'POST', body: input }),
  history: () => api<{ items: HealthConversationDTO[] }>('/health/ai/history'),
  conversation: (id: string) => api<HealthConversationDetailDTO>(`/health/ai/history/${id}`),
  removeConversation: (id: string) => api<void>(`/health/ai/history/${id}`, { method: 'DELETE' }),
  summary: (from: string, to: string) =>
    api<{ summary: HealthSummaryDTO }>(`/health/summary?${qs({ from, to })}`),
  exportCsv: (kinds: HealthRecordKind[], from: string, to: string) =>
    apiText(`/health/reports?${qs({ kinds: kinds.join(','), from, to })}`),
};

// ── Phase 6: intelligence ───────────────────────────────────────────────────

export interface ReportSummaryDTO {
  summary: string;
  highlights: string[];
  dropped: number;
  generatedAt: string;
  includesSleep: boolean;
}

export interface SavedWeeklyReportDTO {
  weekStart: string;
  label: string;
  savedAt: string;
  report: ReportDTO;
  summary: ReportSummaryDTO | null;
}

export interface FoodPhotoAnalysisDTO {
  id: string;
  meal: MealSlot;
  status: 'PENDING' | 'CONFIRMED' | 'DISCARDED';
  items: FoodPhotoItem[];
  notes: string;
  createdAt: string;
}

export const aiApi = {
  status: () => api<{ status: AiStatusDTO }>('/ai/status'),
  setEnabled: (enabled: boolean) =>
    api<{ status: AiStatusDTO }>('/ai/settings', { method: 'PUT', body: { enabled } }),
  chat: (message: string, conversationId?: string) =>
    api<{ conversation: AssistantConversationDTO; messages: AssistantMessageDTO[] }>('/ai/chat', {
      method: 'POST',
      body: { message, ...(conversationId ? { conversationId } : {}) },
    }),
  conversations: () => api<{ items: AssistantConversationDTO[] }>('/ai/conversations'),
  conversation: (id: string) => api<AssistantConversationDetail>(`/ai/conversations/${id}`),
  removeConversation: (id: string) => api<void>(`/ai/conversations/${id}`, { method: 'DELETE' }),
  confirm: (messageId: string, actionId: string) =>
    api<{ message: AssistantMessageDTO }>(`/ai/messages/${messageId}/actions/${actionId}/confirm`, {
      method: 'POST',
    }),
  dismiss: (messageId: string, actionId: string) =>
    api<{ message: AssistantMessageDTO }>(`/ai/messages/${messageId}/actions/${actionId}/dismiss`, {
      method: 'POST',
    }),
  quick: (id: QuickQuestionId) => api<{ answer: QuickAnswerDTO }>(`/ai/quick/${id}`),
};

export const reportsApi = {
  get: (kind: ReportKind, date: string) =>
    api<{ report: ReportDTO }>(`/reports/${kind}?${qs({ date })}`),
  history: () => api<{ items: SavedWeeklyReportDTO[] }>('/reports/history'),
  recommendations: () => api<{ items: RecommendationDTO[] }>('/reports/recommendations'),
  summarize: (kind: ReportKind, date: string) =>
    api<{ report: ReportDTO; summary: ReportSummaryDTO }>('/reports/summary', {
      method: 'POST',
      body: { kind, date },
    }),
};

export const automationsApi = {
  list: () => api<AutomationsResponse>('/automations'),
  update: (kind: AutomationKind, patch: AutomationRulePatchInput) =>
    api<AutomationsResponse>(`/automations/${kind}`, { method: 'PATCH', body: patch }),
  run: (kind: AutomationKind) =>
    api<{ log: AutomationLogDTO }>(`/automations/${kind}/run`, { method: 'POST' }),
};

export const cookingApi = {
  matches: () => api<{ items: CookMatchDTO[] }>('/cooking/matches'),
  ideas: (input: Partial<CookingIdeasRequestInput>) =>
    api<{ ideas: AiRecipeIdea[]; note: string; generatedAt: string }>('/cooking/ideas', {
      method: 'POST',
      body: input,
    }),
  analyzePhoto: (input: { meal: MealSlot; image: string; mediaType: string }) =>
    api<{ analysis: FoodPhotoAnalysisDTO }>('/nutrition/analyze-photo', {
      method: 'POST',
      body: input,
    }),
  confirmPhoto: (id: string, input: PhotoConfirmInput) =>
    api<{ logged: number }>(`/nutrition/photo-analyses/${id}/confirm`, {
      method: 'POST',
      body: input,
    }),
  discardPhoto: (id: string) =>
    api<void>(`/nutrition/photo-analyses/${id}/discard`, { method: 'POST' }),
};

// ── Shared partner workspace ────────────────────────────────────────────────

export const workspaceApi = {
  get: () => api<WorkspaceResponse>('/workspace'),
  invite: (input: InvitationInput) =>
    api<InvitationCreatedResponse>('/workspace/invitations', { method: 'POST', body: input }),
  cancelInvitation: (id: string) => api<void>(`/workspace/invitations/${id}`, { method: 'DELETE' }),
  setPermissions: (permissions: Partial<Record<PartnerPermission, boolean>>) =>
    api<WorkspaceResponse>('/workspace/permissions', { method: 'PATCH', body: { permissions } }),
  setRole: (role: PartnerRole, name?: string | null) =>
    api<WorkspaceResponse>('/workspace/role', {
      method: 'PATCH',
      body: role === 'CUSTOM' ? { role, name: name || null } : { role },
    }),
  revokePartner: () => api<WorkspaceResponse>('/workspace/partner/revoke', { method: 'POST' }),
  /** Accept an invitation with the account you're signed in with. */
  join: (token: string) =>
    api<JoinResult>('/workspace/join', { method: 'POST', body: { token }, space: 'personal' }),
  /** Leave the workspace you joined as a partner. */
  leave: () => api<void>('/workspace/leave', { method: 'POST', space: 'personal' }),
  preview: (token: string) =>
    api<{ invitation: InvitationPreview }>('/invitations/preview', {
      method: 'POST',
      body: { token },
    }),
};

export const notificationPrefsApi = {
  get: () => api<{ preferences: NotificationPreferences }>('/notifications/preferences'),
  update: (patch: Partial<NotificationPreferences>) =>
    api<{ preferences: NotificationPreferences }>('/notifications/preferences', {
      method: 'PATCH',
      body: patch,
    }),
};

export type PushTestResult = 'sent' | 'gone' | 'failed';
export const pushApi = {
  get: () => api<{ publicKey: string; devices: number }>('/notifications/push'),
  subscribe: (subscription: unknown) =>
    api<void>('/notifications/push', { method: 'PUT', body: subscription }),
  test: (endpoint: string) =>
    api<{ result: PushTestResult }>('/notifications/push/test', {
      method: 'POST',
      body: { endpoint },
    }),
  unsubscribe: (endpoint: string) =>
    api<void>('/notifications/push', { method: 'DELETE', body: { endpoint } }),
};

export const togetherApi = {
  overview: () => api<TogetherOverview>('/together'),
  timeline: (start: string, end: string) =>
    api<TimelineResponse>(`/together/timeline?start=${start}&end=${end}`),
  feed: (cursor?: string | null) =>
    api<FeedResponse>(`/together/feed${cursor ? `?cursor=${cursor}` : ''}`),
};

export const commandCenterApi = {
  get: () => api<CommandCenterDTO>('/partner/command-center'),
};

export const notesApi = {
  list: (status: 'open' | 'all' = 'all') => api<{ notes: NoteDTO[] }>(`/notes?status=${status}`),
  create: (input: NoteInput) => api<{ note: NoteDTO }>('/notes', { method: 'POST', body: input }),
  update: (id: string, patch: NotePatchInput) =>
    api<{ note: NoteDTO }>(`/notes/${id}`, { method: 'PATCH', body: patch }),
  remove: (id: string) => api<void>(`/notes/${id}`, { method: 'DELETE' }),
};

export const messagesApi = {
  threads: () => api<{ threads: ThreadSummaryDTO[] }>('/messages/threads'),
  thread: (type: ThreadType, id: string | null) =>
    api<{ title: string; threadType: ThreadType; threadId: string | null; messages: MessageDTO[] }>(
      `/messages?threadType=${type}${id ? `&threadId=${id}` : ''}`,
    ),
  send: (input: { threadType: ThreadType; threadId: string | null; body: string }) =>
    api<{ message: MessageDTO }>('/messages', { method: 'POST', body: input }),
  edit: (id: string, body: string) =>
    api<{ message: MessageDTO }>(`/messages/${id}`, { method: 'PATCH', body: { body } }),
  remove: (id: string) => api<void>(`/messages/${id}`, { method: 'DELETE' }),
  react: (id: string, emoji: string) =>
    api<{ message: MessageDTO }>(`/messages/${id}/reactions`, { method: 'POST', body: { emoji } }),
};

// ── Phase 8: backup and restore ─────────────────────────────────────────────

export const backupApi = {
  overview: () => api<BackupOverviewDTO>('/backup'),
  settings: (patch: {
    autoEnabled?: boolean;
    includeSensitive?: boolean;
    sensitiveConsent?: boolean;
  }) => api<BackupOverviewDTO>('/backup/settings', { method: 'PATCH', body: patch }),
  export: (input: {
    passphrase: string;
    includeSensitive: boolean;
    sensitiveConsent: boolean;
    password: string;
  }) => apiBlob('/backup/export', { method: 'POST', body: input }),
  preview: (input: { file?: string; storedId?: string; passphrase?: string; password: string }) =>
    api<{ preview: BackupPreviewDTO }>('/backup/restore', {
      method: 'POST',
      body: { ...input, dryRun: true },
    }),
  restore: (input: {
    file?: string;
    storedId?: string;
    passphrase?: string;
    password: string;
    confirm: string;
  }) =>
    api<{ restored: true; rows: number }>('/backup/restore', {
      method: 'POST',
      body: { ...input, dryRun: false },
    }),
  download: (id: string) => apiBlob(`/backup/files/${id}`),
  erase: (input: { password: string; confirm: string; deleteServerBackups: boolean }) =>
    api<{ erased: true }>('/backup/erase', { method: 'POST', body: input }),
  verify: (id: string) =>
    api<{ file: BackupFileDTO }>(`/backup/files/${id}/verify`, { method: 'POST', body: {} }),
};

/** V2: expenses shared with a partner, and settling up. */
export const sharedExpensesApi = {
  list: (month?: string) => api<SharedExpensesResponse>(`/shared-expenses?${qs({ month })}`),
  create: (input: SharedExpenseInput) =>
    api<{ expense: SharedExpenseDTO }>('/shared-expenses', {
      method: 'POST',
      body: input,
    }),
  update: (id: string, patch: SharedExpensePatchInput) =>
    api<{ expense: SharedExpenseDTO }>(`/shared-expenses/${id}`, {
      method: 'PATCH',
      body: patch,
    }),
  addToMyBooks: (id: string) =>
    api<{ expense: SharedExpenseDTO }>(`/shared-expenses/${id}/my-books`, {
      method: 'POST',
      body: {},
    }),
  remove: (id: string) => api<void>(`/shared-expenses/${id}`, { method: 'DELETE' }),
  settle: (input: SettlementInput) =>
    api<{ settlement: SettlementDTO }>('/shared-expenses/settlements', {
      method: 'POST',
      body: input,
    }),
  removeSettlement: (id: string) =>
    api<void>(`/shared-expenses/settlements/${id}`, { method: 'DELETE' }),
};

/** V2: personal wellness (never shared). */
export const wellnessApi = {
  today: () => api<WellnessTodayResponse>('/wellness/today'),
  week: (start?: string) => api<WellnessWeekResponse>(`/wellness/week?${qs({ start })}`),
  setGoals: (input: WellnessGoalsInput) =>
    api<{ goals: WellnessGoalsDTO }>('/wellness/goals', {
      method: 'PUT',
      body: input,
    }),
  exercise: (from?: string, to?: string) =>
    api<{ items: ExerciseLogDTO[] }>(`/wellness/exercise?${qs({ from, to })}`),
  addExercise: (input: ExerciseInput) =>
    api<{ exercise: ExerciseLogDTO }>('/wellness/exercise', {
      method: 'POST',
      body: input,
    }),
  removeExercise: (id: string) => api<void>(`/wellness/exercise/${id}`, { method: 'DELETE' }),
  checkins: (from?: string, to?: string) =>
    api<{ items: WellnessCheckinDTO[] }>(`/wellness/checkins?${qs({ from, to })}`),
  saveCheckin: (input: CheckinInput) =>
    api<{ checkin: WellnessCheckinDTO }>('/wellness/checkins', {
      method: 'PUT',
      body: input,
    }),
  removeCheckin: (date: string) => api<void>(`/wellness/checkins/${date}`, { method: 'DELETE' }),
};
