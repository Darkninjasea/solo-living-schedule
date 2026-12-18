import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type TestHarness } from './helpers.ts';

describe('system & HTTP behaviour', () => {
  let h: TestHarness;

  beforeAll(() => {
    h = createHarness();
  });
  afterAll(() => h.close());

  it('reports health with a live database check', async () => {
    const res = await request(h.app).get('/api/v1/system/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'up', version: '0.1.0' });
    expect(new Date(res.body.time).toString()).not.toBe('Invalid Date');
  });

  it('sends security headers and never caches API responses', async () => {
    const res = await request(h.app).get('/api/v1/system/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await request(h.app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('rejects malformed JSON with 400 (after CSRF has passed)', async () => {
    const agent = request.agent(h.app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken as string;
    const res = await agent
      .post('/api/v1/auth/login')
      .set('x-csrf-token', csrf)
      .set('content-type', 'application/json')
      .send('{"email": broken');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('rejects oversized bodies with 413', async () => {
    const agent = request.agent(h.app);
    const csrf = (await agent.get('/api/v1/auth/csrf')).body.csrfToken as string;
    const res = await agent
      .post('/api/v1/auth/login')
      .set('x-csrf-token', csrf)
      .send({ email: 'a@b.co', password: 'x'.repeat(200_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('does not leak stack traces or internals in error bodies', async () => {
    const res = await request(h.app).get('/api/v1/does-not-exist');
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts:\d+/);
  });
});
