import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_PREFIX, todayLocal } from '@sls/shared';
import { ApiClient, createHarness, resetDatabase, type TestHarness } from './helpers.ts';

/**
 * V2 Phase 6: a security pass over the V2 surface. Two independent accounts (Ana, Carlo) and
 * Ana's partner (Bea): nobody reaches another workspace's records by changing ids or headers,
 * partners stay inside their permissions, and the usual web protections hold.
 */
const PASSWORD = 'a long passphrase for tests 2026';
const today = todayLocal();
const tokenOf = (link: string) => link.slice(link.indexOf('#') + 1);

const person = (name: string) => ({
  displayName: `${name} Reyes`,
  username: name.toLowerCase(),
  email: `${name.toLowerCase()}@example.com`,
  password: PASSWORD,
  confirmPassword: PASSWORD,
  dateOfBirth: '1995-05-05',
  timezone: 'Asia/Manila',
  currency: 'PHP',
});

describe('V2 security: isolation, partner boundaries and web protections', () => {
  let h: TestHarness;
  let ana: ApiClient;
  let carlo: ApiClient;
  let bea: ApiClient;
  const ids: Record<string, string> = {};

  beforeAll(() => {
    h = createHarness();
  });
  afterAll(() => h.close());
  beforeEach(async () => {
    await resetDatabase(h.prisma);
    ana = new ApiClient(h.app);
    carlo = new ApiClient(h.app);
    expect((await ana.post('/auth/register', person('Ana'))).status).toBe(201);
    expect((await carlo.post('/auth/register', person('Carlo'))).status).toBe(201);
    const inv = await ana.post('/workspace/invitations', { email: 'bea@example.com' });
    bea = new ApiClient(h.app, 'workspace');
    const joined = await bea.post('/auth/accept-invitation', {
      token: tokenOf(inv.body.link),
      displayName: 'Bea',
      password: 'another long passphrase 2026',
    });
    expect(joined.status, JSON.stringify(joined.body)).toBe(201);

    // Ana's records of every V2 kind.
    const ok = (res: { status: number; body: unknown }, status = 201) => {
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      return res.body as Record<string, { id: string }>;
    };
    ids.task = ok(
      await ana.post('/tasks', { title: 'Private task', visibility: 'PRIVATE' }),
    ).task!.id;
    ids.schedule = ok(
      await ana.post('/schedules', {
        title: 'Private event',
        startDate: today,
        startTime: '20:00',
        endDate: today,
        endTime: '21:00',
        visibility: 'PRIVATE',
      }),
    ).schedule!.id;
    ids.transaction = ok(
      await ana.post('/finance/transactions', {
        type: 'EXPENSE',
        amount: '99.00',
        category: 'food',
        date: today,
        description: 'Private lunch',
      }),
    ).transaction!.id;
    ids.exercise = ok(
      await ana.post('/wellness/exercise', {
        date: today,
        activity: 'walking',
        minutes: 20,
        intensity: 'MODERATE',
      }),
    ).exercise!.id;
    ids.expense = ok(
      await ana.post('/shared-expenses', {
        date: today,
        description: 'Rent',
        category: 'housing',
        amount: '100.00',
        paidBy: 'ME',
        split: 'EQUAL',
      }),
    ).expense!.id;
    ids.meal = ok(
      await ana.post('/meal-plans', { date: today, meal: 'LUNCH', title: 'Adobo', servings: '1' }),
    ).plan!.id;
    ids.challenge = ok(
      await ana.post('/challenges', {
        title: 'Walk daily',
        area: 'exercise',
        days: 7,
        startDate: today,
        unit: null,
        dailyTarget: null,
      }),
    ).challenge!.id;
  });

  it("keeps one account out of another's records, whatever id is sent", async () => {
    const probes: Array<[string, string, unknown?]> = [
      ['get', `/tasks/${ids.task}`],
      ['patch', `/tasks/${ids.task}`, { title: 'Hijacked' }],
      ['delete', `/tasks/${ids.task}?confirm=true`],
      ['get', `/schedules/${ids.schedule}`],
      ['get', `/schedules/${ids.schedule}/history`],
      ['delete', `/schedules/${ids.schedule}?confirm=true`],
      ['get', `/finance/transactions/${ids.transaction}`],
      ['patch', `/finance/transactions/${ids.transaction}`, { amount: '1.00' }],
      ['delete', `/wellness/exercise/${ids.exercise}`],
      ['patch', `/shared-expenses/${ids.expense}`, { description: 'Mine now' }],
      ['delete', `/shared-expenses/${ids.expense}`],
      ['post', `/shared-expenses/${ids.expense}/my-books`, {}],
      ['patch', `/meal-plans/${ids.meal}`, { title: 'Taken' }],
      ['post', `/meal-plans/${ids.meal}/eaten`, { servings: '1', logNutrition: false }],
      ['put', `/challenges/${ids.challenge}/checkin`, { date: today, done: true }],
    ];
    for (const [method, path, body] of probes) {
      const res =
        method === 'get'
          ? await carlo.get(path)
          : await carlo[method as 'post' | 'patch' | 'put' | 'delete'](path, body);
      // Carlo has no partner: shared ledgers refuse with 409, everything else isn't found.
      expect([404, 409], `${method.toUpperCase()} ${path} → ${res.status}`).toContain(res.status);
    }
    // Asking for someone else's workspace with the header changes nothing for a non-partner.
    const forced = await carlo.inSpace('workspace').get('/tasks');
    expect(JSON.stringify(forced.body)).not.toContain('Private task');
    // And Ana's records are untouched.
    expect((await ana.get(`/tasks/${ids.task}`)).body.task.title).toBe('Private task');
    expect((await ana.get('/shared-expenses')).body.items).toHaveLength(1);
  });

  it('keeps a partner inside their permissions and out of private and personal areas', async () => {
    // Private records are invisible to the partner, by list and by id.
    expect((await bea.get(`/tasks/${ids.task}`)).status).toBe(404);
    expect((await bea.get(`/schedules/${ids.schedule}`)).status).toBe(404);
    expect(JSON.stringify((await bea.get('/tasks?status=all')).body)).not.toContain('Private task');
    // Owner-only and personal areas, whatever the permissions.
    for (const path of [
      '/wellness/today',
      '/health/profile',
      '/audit-logs',
      '/backup/settings',
      '/ai/status',
    ]) {
      expect((await bea.get(path)).status, path).toBe(403);
    }
    // Finance without the permission, then only shared transactions with it.
    expect((await bea.get('/finance/transactions')).status).toBe(403);
    await ana.patch('/workspace/permissions', { permissions: { 'finance.manage': true } });
    const list = (await bea.get('/finance/transactions')).body.items as Array<{ id: string }>;
    expect(list.map((t) => t.id)).not.toContain(ids.transaction);
    // A partner can't hand themselves more permissions.
    expect(
      (await bea.patch('/workspace/permissions', { permissions: { 'ai.access': true } })).status,
    ).toBe(403);
    // After the owner ends the partnership, the old session can't reach the workspace.
    await ana.post('/workspace/partner/revoke');
    const after = await bea.get('/tasks');
    expect([401, 403]).toContain(after.status);
  });

  it('requires the CSRF token on every change, and a session for everything', async () => {
    const raw = (method: 'post' | 'put' | 'delete', path: string) =>
      ana.agent[method](`${API_PREFIX}${path}`).send({});
    for (const [m, p] of [
      ['post', '/shared-expenses'],
      ['put', '/wellness/checkins'],
      ['post', '/wellness/exercise'],
      ['delete', `/shared-expenses/${ids.expense}`],
      ['put', '/settings/dashboard-layout'],
    ] as const) {
      const res = await raw(m, p);
      expect(res.status, `${m} ${p}`).toBe(403);
    }
    const anon = new ApiClient(h.app);
    for (const path of [
      '/shared-expenses',
      '/wellness/today',
      `/schedules/optimize?date=${today}`,
      '/dashboard',
    ]) {
      expect((await anon.get(path)).status, path).toBe(401);
    }
  });

  it('treats injection attempts as plain data', async () => {
    const nasty = `<img src=x onerror=alert(1)>' OR 1=1; DROP TABLE users; --`;
    const res = await ana.post('/shared-expenses', {
      date: today,
      description: nasty.slice(0, 120),
      category: 'food',
      amount: '10.00',
      paidBy: 'ME',
      split: 'EQUAL',
    });
    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.expense.description).toBe(nasty.slice(0, 120));
    const search = await ana.get(`/finance/transactions?q=${encodeURIComponent("' OR '1'='1")}`);
    expect(search.status).toBe(200);
    expect(search.body.items).toEqual([]);
    expect(await h.prisma.user.count()).toBe(3);
    // Bad ids and dates are refused before any query.
    expect((await ana.get('/schedules/optimize?date=2026-13-45')).status).toBe(400);
    expect((await ana.delete("/wellness/exercise/1' OR '1'='1")).status).toBe(400);
    expect((await ana.get('/meal-plans/suggest?date=2026-01-01&slots=BRUNCH')).status).toBe(400);
  });

  it('sends the protective headers and secure session cookies', async () => {
    const res = await ana.get('/auth/me');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-frame-options'] ?? res.headers['content-security-policy']).toBeTruthy();
    expect(res.headers['cache-control']).toMatch(/no-store/);
    const login = await new ApiClient(h.app).post('/auth/login', {
      identifier: 'ana',
      password: PASSWORD,
    });
    const cookies = ([] as string[]).concat(login.headers['set-cookie'] ?? []);
    const session = cookies.find((c) => /session/i.test(c));
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=(Lax|Strict)/i);
    // The journal and other wellness text never travel to a partner, and are sealed at rest.
    await ana.put('/wellness/checkins', {
      date: today,
      mood: 3,
      energy: 3,
      stress: 3,
      journal: 'secret words',
    });
    const row = await h.prisma.wellnessCheckin.findFirstOrThrow();
    expect(row.journalSealed).not.toContain('secret');
  });
});
