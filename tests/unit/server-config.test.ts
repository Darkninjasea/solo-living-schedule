import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../server/src/config/env.ts';
import { parseDatabaseUrl } from '../../server/src/lib/prisma.ts';

const base = {
  DATABASE_URL: 'mysql://sls:pw@127.0.0.1:3306/solo_living_schedule',
  SESSION_SECRET: 'k3Jd9sLq0aZx7Vb2Nw5Ty8Pm1Rc4Hg6Ef0',
};

describe('loadConfig', () => {
  it('applies defaults from the specification', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      nodeEnv: 'development',
      port: 4000,
      timezone: 'Asia/Manila',
      currency: 'PHP',
      login: { maxFailedAttempts: 5, lockoutMs: 15 * 60_000 },
    });
    expect(config.cookies).toEqual({
      secure: false,
      sessionName: 'sls_session',
      csrfName: 'sls_csrf',
    });
  });

  it('treats empty strings as unset', () => {
    expect(loadConfig({ ...base, PORT: '', SETUP_TOKEN: '' }).setupToken).toBeUndefined();
  });

  it('reports every problem at once', () => {
    try {
      loadConfig({ DATABASE_URL: 'postgres://x', SESSION_SECRET: 'short' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).issues).toHaveLength(2);
    }
  });

  const HEALTH_DATA_KEY = Buffer.alloc(32, 7).toString('base64');

  it('uses secure __Host- cookies in production', () => {
    const config = loadConfig({ ...base, NODE_ENV: 'production', HEALTH_DATA_KEY });
    expect(config.cookies).toEqual({
      secure: true,
      sessionName: '__Host-sls_session',
      csrfName: '__Host-sls_csrf',
    });
  });

  it('refuses placeholder secrets and insecure cookies in production', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        HEALTH_DATA_KEY,
        SESSION_SECRET: 'replace-with-a-long-random-secret-of-32',
      }),
    ).toThrow(/SESSION_SECRET/);
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', HEALTH_DATA_KEY, COOKIE_SECURE: 'false' }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('needs a real health data key in production, and an API key for AI', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/HEALTH_DATA_KEY/);
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', HEALTH_DATA_KEY: 'too-short' }),
    ).toThrow(/HEALTH_DATA_KEY/);
    expect(
      loadConfig({ ...base, NODE_ENV: 'production', HEALTH_DATA_KEY }).healthDataKey,
    ).toHaveLength(32);
    // Outside production a key is derived, so development works without one.
    expect(loadConfig(base).healthDataKey).toHaveLength(32);
    expect(() => loadConfig({ ...base, AI_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(loadConfig(base).ai.provider).toBe('none');
    expect(loadConfig(base).emergency.number).toBe('911');
  });

  it('rejects an idle timeout longer than the session lifetime', () => {
    expect(() =>
      loadConfig({ ...base, SESSION_MAX_AGE_HOURS: '1', SESSION_IDLE_TIMEOUT_HOURS: '2' }),
    ).toThrow(/IDLE/);
  });

  it('parses CORS origins and trust proxy', () => {
    const config = loadConfig({
      ...base,
      CORS_ORIGINS: 'https://a.example, https://b.example',
      TRUST_PROXY: '1',
    });
    expect(config.corsOrigins).toEqual(['https://a.example', 'https://b.example']);
    expect(config.trustProxy).toBe(1);
  });

  it('rejects invalid timezones', () => {
    expect(() => loadConfig({ ...base, APP_TIMEZONE: 'Nowhere/City' })).toThrow(ConfigError);
  });
});

describe('parseDatabaseUrl', () => {
  it('parses credentials, database and pool size and pins sessions to UTC', () => {
    const cfg = parseDatabaseUrl(
      'mysql://u%40x:p%23ss@127.0.0.1:3307/solo_living_schedule?connection_limit=4',
    );
    expect(cfg).toMatchObject({
      host: '127.0.0.1',
      port: 3307,
      user: 'u@x',
      password: 'p#ss',
      database: 'solo_living_schedule',
      connectionLimit: 4,
      allowPublicKeyRetrieval: true,
      initSql: "SET time_zone = '+00:00'",
    });
  });

  it('only allows public key retrieval automatically on loopback hosts', () => {
    expect(parseDatabaseUrl('mysql://u:p@db.internal/x').allowPublicKeyRetrieval).toBe(false);
    expect(parseDatabaseUrl('mysql://u:p@db.internal/x?ssl=true').ssl).toEqual({
      rejectUnauthorized: true,
    });
    expect(
      parseDatabaseUrl('mysql://u:p@db.internal/x?allowPublicKeyRetrieval=true')
        .allowPublicKeyRetrieval,
    ).toBe(true);
  });

  it('requires a database name', () => {
    expect(() => parseDatabaseUrl('mysql://u:p@localhost:3306/')).toThrow(/database name/);
  });
});
