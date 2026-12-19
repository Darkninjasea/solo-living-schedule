import request from 'supertest';
import type { Express } from 'express';
import { API_PREFIX } from '@sls/shared';
import { loadConfig } from '../../server/src/config/env.ts';
import { createApp } from '../../server/src/app.ts';
import { createLogger } from '../../server/src/lib/logger.ts';
import { createPrismaClient, type PrismaClient } from '../../server/src/lib/prisma.ts';
import type { AppContext } from '../../server/src/context.ts';
import type { Services } from '../../server/src/services/index.ts';
import { getTestDatabaseUrl } from './test-env.ts';

export const OWNER = {
  displayName: 'Ana Reyes',
  email: 'ana@example.com',
  password: 'kape at pandesal 2026',
} as const;

export interface TestHarness {
  app: Express;
  ctx: AppContext;
  services: Services;
  prisma: PrismaClient;
  close: () => Promise<void>;
}

/** Builds a fresh app instance against the test database with optional env overrides. */
export function createHarness(
  envOverrides: Record<string, string> = {},
  options: Parameters<typeof createApp>[1] = {},
): TestHarness {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: getTestDatabaseUrl(),
    SESSION_SECRET: 'integration-test-secret-that-is-long-enough-123',
    RATE_LIMIT_ENABLED: 'false',
    LOG_LEVEL: 'silent',
    COOKIE_SECURE: 'false',
    ...envOverrides,
  });
  const logger = createLogger(config);
  const prisma = createPrismaClient(config.databaseUrl);
  const ctx: AppContext = { config, prisma, logger };
  const { app, services } = createApp(ctx, options);
  return { app, ctx, services, prisma, close: () => prisma.$disconnect() };
}

/** Removes every row, children first. */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.expenseSettlement.deleteMany();
  await prisma.sharedExpense.deleteMany();
  await prisma.exerciseLog.deleteMany();
  await prisma.wellnessCheckin.deleteMany();
  await prisma.wellnessGoal.deleteMany();
  await prisma.mealPortion.deleteMany();
  await prisma.backupRecord.deleteMany();
  await prisma.backupSettings.deleteMany();
  await prisma.idempotencyKey.deleteMany();
  await prisma.aiConversation.deleteMany();
  await prisma.weeklyReport.deleteMany();
  await prisma.automationLog.deleteMany();
  await prisma.automationRule.deleteMany();
  await prisma.foodPhotoAnalysis.deleteMany();
  await prisma.healthAiConversation.deleteMany();
  await prisma.healthAssessment.deleteMany();
  await prisma.healthConsent.deleteMany();
  await prisma.healthProfile.deleteMany();
  await prisma.healthCondition.deleteMany();
  await prisma.healthAllergy.deleteMany();
  await prisma.healthMedication.deleteMany();
  await prisma.healthReading.deleteMany();
  await prisma.healthSymptom.deleteMany();
  await prisma.healthAppointment.deleteMany();
  await prisma.mealPlan.deleteMany();
  await prisma.sleepLog.deleteMany();
  await prisma.sleepImportLog.deleteMany();
  await prisma.sleepReminder.deleteMany();
  await prisma.sleepGoal.deleteMany();
  await prisma.goal.deleteMany();
  await prisma.habit.deleteMany();
  await prisma.chore.deleteMany();
  await prisma.shoppingList.deleteMany();
  await prisma.inventoryItem.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.foodLog.deleteMany();
  await prisma.waterLog.deleteMany();
  await prisma.food.deleteMany();
  await prisma.nutritionTarget.deleteMany();
  await prisma.billPayment.deleteMany();
  await prisma.savingsEntry.deleteMany();
  await prisma.savingsGoal.deleteMany();
  await prisma.budgetCategory.deleteMany();
  await prisma.budget.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.bill.deleteMany();
  await prisma.paymentMethod.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.routineStepLog.deleteMany();
  await prisma.routineStep.deleteMany();
  await prisma.scheduleException.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.task.deleteMany();
  await prisma.taskCategory.deleteMany();
  await prisma.scheduledJob.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.session.deleteMany();
  await prisma.userSettings.deleteMany();
  await prisma.user.deleteMany();
}

type Method = 'post' | 'put' | 'patch' | 'delete';

/**
 * A browser-like API client: keeps cookies and transparently sends the CSRF token,
 * updating it whenever the server issues a new one (login, setup, logout).
 */
export class ApiClient {
  readonly agent: ReturnType<typeof request.agent>;
  /** Shared by every view of the same signed-in browser (see inSpace). */
  private tokenBox: { value: string | null } = { value: null };
  get csrfToken(): string | null {
    return this.tokenBox.value;
  }
  set csrfToken(value: string | null) {
    this.tokenBox.value = value;
  }

  /**
   * V2: 'workspace' makes every request in the partner's view of the owner's workspace
   * (header x-sls-space), like the web app after switching spaces. null: the person's own space.
   */
  constructor(
    app: Express,
    public space: 'workspace' | null = null,
  ) {
    this.agent = request.agent(app);
  }

  /** The same signed-in person (same cookies), looking at another space. */
  inSpace(space: 'workspace' | 'personal'): ApiClient {
    const view = Object.create(ApiClient.prototype) as ApiClient;
    Object.assign(view, {
      agent: this.agent,
      tokenBox: this.tokenBox,
      space: space === 'personal' ? null : space,
    });
    return view;
  }

  async refreshCsrf(): Promise<string> {
    const res = await this.agent.get(`${API_PREFIX}/auth/csrf`);
    this.csrfToken = res.body.csrfToken as string;
    return this.csrfToken;
  }

  get(path: string) {
    const req = this.agent.get(`${API_PREFIX}${path}`);
    return this.space ? req.set('x-sls-space', this.space) : req;
  }

  async send(method: Method, path: string, body?: unknown) {
    const token = this.csrfToken ?? (await this.refreshCsrf());
    let req = this.agent[method](`${API_PREFIX}${path}`).set('x-csrf-token', token);
    if (this.space) req = req.set('x-sls-space', this.space);
    if (body !== undefined) req = req.send(body as object);
    const res = await req;
    if (res.body && typeof res.body.csrfToken === 'string') this.csrfToken = res.body.csrfToken;
    return res;
  }

  post(path: string, body?: unknown) {
    return this.send('post', path, body);
  }
  put(path: string, body?: unknown) {
    return this.send('put', path, body);
  }
  patch(path: string, body?: unknown) {
    return this.send('patch', path, body);
  }
  delete(path: string, body?: unknown) {
    return this.send('delete', path, body);
  }
}

export async function setupOwner(
  client: ApiClient,
  overrides: Partial<Record<keyof typeof OWNER, string>> = {},
) {
  const res = await client.post('/auth/setup', { ...OWNER, ...overrides });
  if (res.status !== 201)
    throw new Error(`Setup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res;
}

export async function login(
  client: ApiClient,
  email: string = OWNER.email,
  password: string = OWNER.password,
) {
  return client.post('/auth/login', { email, password });
}

/** Parses Set-Cookie headers into a name → attributes map. */
export function parseSetCookies(header: string | string[] | undefined): Map<string, string> {
  const map = new Map<string, string>();
  const list = Array.isArray(header) ? header : header ? [header] : [];
  for (const cookie of list) {
    const name = cookie.split('=')[0] ?? '';
    map.set(name, cookie);
  }
  return map;
}

/** Creates a second, non-owner user directly in the database (for owner-scoping tests). */
export async function createOtherUser(prisma: PrismaClient) {
  return prisma.user.create({
    data: { email: `other-${Date.now()}@example.com`, displayName: 'Other', passwordHash: 'x' },
  });
}
