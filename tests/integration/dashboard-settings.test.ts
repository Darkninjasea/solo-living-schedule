import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DASHBOARD_WIDGET_IDS, type DashboardResponse } from '@sls/shared';
import {
  ApiClient,
  createHarness,
  login,
  OWNER,
  resetDatabase,
  setupOwner,
  type TestHarness,
} from './helpers.ts';

describe('dashboard, settings and audit log', () => {
  let h: TestHarness;
  let client: ApiClient;

  beforeAll(() => {
    h = createHarness();
  });
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    client = new ApiClient(h.app);
    await setupOwner(client);
  });
  afterAll(() => h.close());

  it('requires authentication', async () => {
    const anon = new ApiClient(h.app);
    for (const path of ['/dashboard', '/settings', '/settings/dashboard-layout', '/audit-logs']) {
      const res = await anon.get(path);
      expect(res.status, path).toBe(401);
    }
  });

  it('returns the default layout and honest widget states', async () => {
    const res = await client.get('/dashboard');
    expect(res.status).toBe(200);
    const body = res.body as DashboardResponse;

    expect(body.timezone).toBe('Asia/Manila');
    expect(body.currency).toBe('PHP');
    expect(body.owner.displayName).toBe(OWNER.displayName);
    expect(body.layout.map((w) => w.id)).toEqual([...DASHBOARD_WIDGET_IDS]);

    const byId = new Map(body.widgets.map((w) => [w.id, w]));
    expect(byId.get('account-security')?.status).toBe('ready');
    // Every widget's module is built (Phase 5); with no records they show empty states, never
    // made-up figures.
    expect(byId.get('sleep-summary')).toMatchObject({
      status: 'ready',
      data: { lastNight: null, weekAvgSleepMinutes: null, nights: 0, goalMinutes: null },
    });
    expect(byId.get('wellness-reminders')).toMatchObject({
      status: 'ready',
      data: { appointments: [], ongoingSymptoms: 0, activeMedications: 0 },
    });
    expect(body.widgets.filter((w) => w.status === 'ready').map((w) => w.id)).toEqual([
      'daily-summary',
      'schedule-today',
      'tasks-progress',
      'weekly-productivity',
      'account-security',
      'daily-allowance',
      'monthly-budget',
      'upcoming-bills',
      'savings-progress',
      'planned-meals',
      'nutrition-today',
      'sleep-summary',
      'wellness-reminders',
      'habit-completion',
      'household-reminders',
      'smart-suggestions',
      'partner-activity',
      'shared-expenses',
      'wellness-week',
    ]);
    // A new owner has nothing to act on yet: no invented suggestions.
    expect(byId.get('smart-suggestions')).toMatchObject({ data: { items: [], total: 0 } });
    expect(body.widgets.filter((w) => w.status === 'not_implemented')).toHaveLength(0);
  });

  it('builds the account widget from real records', async () => {
    // Two failed attempts, then a second sign-in from another device.
    await login(new ApiClient(h.app), OWNER.email, 'wrong password one');
    await login(new ApiClient(h.app), OWNER.email, 'wrong password two');
    const second = new ApiClient(h.app);
    await login(second);

    const res = await second.get('/dashboard');
    const widget = (res.body as DashboardResponse).widgets.find((w) => w.id === 'account-security');
    if (widget?.status !== 'ready' || widget.id !== 'account-security')
      throw new Error('account widget not ready');

    expect(widget.data.activeSessions).toBe(2);
    expect(widget.data.failedSignInsSincePrevious).toBe(2);
    // The setup created the first session without a "login" event, so there is no earlier sign-in.
    expect(widget.data.previousSignInAt).toBeNull();

    const third = new ApiClient(h.app);
    await login(third);
    const later = (await third.get('/dashboard')).body as DashboardResponse;
    const w2 = later.widgets.find((w) => w.id === 'account-security');
    if (w2?.status !== 'ready' || w2.id !== 'account-security')
      throw new Error('account widget not ready');
    expect(w2.data.previousSignInAt).not.toBeNull();
    expect(w2.data.failedSignInsSincePrevious).toBe(0);
    expect(w2.data.activeSessions).toBe(3);
  });

  it('saves widget order and visibility, and skips hidden widgets', async () => {
    const layout = [
      { id: 'account-security', visible: true },
      { id: 'tasks-progress', visible: false },
    ];
    const res = await client.put('/settings/dashboard-layout', { layout });
    expect(res.status).toBe(200);
    expect(res.body.layout).toHaveLength(DASHBOARD_WIDGET_IDS.length);
    expect(res.body.layout.slice(0, 2)).toEqual(layout);

    const dash = (await client.get('/dashboard')).body as DashboardResponse;
    expect(dash.layout.slice(0, 2)).toEqual(layout);
    expect(dash.widgets.map((w) => w.id)).not.toContain('tasks-progress');

    const reset = await client.delete('/settings/dashboard-layout');
    expect(reset.body.layout.map((w: { id: string }) => w.id)).toEqual([...DASHBOARD_WIDGET_IDS]);
    const settings = await h.prisma.userSettings.findFirstOrThrow();
    expect(settings.dashboardLayout).toBeNull();
  });

  it('rejects invalid layouts', async () => {
    const duplicate = await client.put('/settings/dashboard-layout', {
      layout: [
        { id: 'tasks-progress', visible: true },
        { id: 'tasks-progress', visible: false },
      ],
    });
    expect(duplicate.status).toBe(400);

    const unknown = await client.put('/settings/dashboard-layout', {
      layout: [{ id: 'crypto-portfolio', visible: true }],
    });
    expect(unknown.status).toBe(400);

    const notBoolean = await client.put('/settings/dashboard-layout', {
      layout: [{ id: 'tasks-progress', visible: 'yes' }],
    });
    expect(notBoolean.status).toBe(400);
  });

  it('updates the profile display name', async () => {
    const res = await client.patch('/settings/profile', { displayName: '  Ana R.  ' });
    expect(res.status).toBe(200);
    expect(res.body.profile.displayName).toBe('Ana R.');

    const rejected = await client.patch('/settings/profile', { email: 'new@example.com' });
    expect(rejected.status).toBe(400);
  });

  it('paginates the security activity log', async () => {
    for (let i = 0; i < 4; i++)
      await login(new ApiClient(h.app), OWNER.email, `wrong attempt ${i} xx`);

    const page1 = await client.get('/audit-logs?page=1&pageSize=2');
    expect(page1.status).toBe(200);
    expect(page1.body).toMatchObject({ page: 1, pageSize: 2, total: 5, totalPages: 3 });
    expect(page1.body.items).toHaveLength(2);

    const page3 = await client.get('/audit-logs?page=3&pageSize=2');
    expect(page3.body.items).toHaveLength(1);
    expect(page3.body.items[0].action).toBe('auth.setup.owner_created');

    const bad = await client.get('/audit-logs?pageSize=1000');
    expect(bad.status).toBe(400);
  });
});
