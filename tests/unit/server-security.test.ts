import { argon2id, hash } from 'argon2';
import { describe, expect, it } from 'vitest';
import type { AppContext } from '../../server/src/context.ts';
import { loadConfig } from '../../server/src/config/env.ts';
import { CsrfService } from '../../server/src/services/csrf.service.ts';
import {
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from '../../server/src/services/password.service.ts';
import { SessionService } from '../../server/src/services/session.service.ts';
import { generateToken, safeEqual, sha256Hex } from '../../server/src/utils/crypto.ts';
import { AppError } from '../../server/src/utils/errors.ts';

describe('password hashing (Argon2id)', () => {
  it('hashes with Argon2id and the configured parameters', async () => {
    const hashed = await hashPassword('kape at pandesal 2026');
    expect(hashed).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
    expect(await verifyPassword(hashed, 'kape at pandesal 2026')).toBe(true);
    expect(await verifyPassword(hashed, 'Kape at pandesal 2026')).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same password here')).not.toBe(
      await hashPassword('same password here'),
    );
  });

  it('flags weaker hashes for upgrade and treats malformed hashes as a failed match', async () => {
    const weak = await hash('legacy password 1', {
      type: argon2id,
      memoryCost: 8192,
      timeCost: 1,
      parallelism: 1,
    });
    expect(passwordNeedsRehash(weak)).toBe(true);
    expect(passwordNeedsRehash(await hashPassword('fresh password 1'))).toBe(false);
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });
});

describe('crypto helpers', () => {
  it('generates URL-safe 256-bit tokens', () => {
    const token = generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(token);
  });

  it('hashes deterministically and compares safely', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('CsrfService', () => {
  const csrf = new CsrfService('unit-test-secret-that-is-long-enough!!');
  const sessionA = sha256Hex('session-a');
  const sessionB = sha256Hex('session-b');

  it('verifies tokens bound to the same session only', () => {
    const token = csrf.issue(sessionA);
    expect(csrf.verify(token, sessionA)).toBe(true);
    expect(csrf.verify(token, sessionB)).toBe(false);
    expect(csrf.verify(token, null)).toBe(false);
  });

  it('distinguishes anonymous tokens from session tokens', () => {
    const anon = csrf.issue(null);
    expect(csrf.verify(anon, null)).toBe(true);
    expect(csrf.verify(anon, sessionA)).toBe(false);
  });

  it('rejects tampered, malformed and foreign-secret tokens', () => {
    const token = csrf.issue(sessionA);
    const [random, sig] = token.split('.') as [string, string];
    expect(csrf.verify(`${random}x.${sig}`, sessionA)).toBe(false);
    const flipped = sig.slice(0, -1) + (sig.endsWith('0') ? '1' : '0');
    expect(csrf.verify(`${random}.${flipped}`, sessionA)).toBe(false);
    expect(csrf.verify('no-dot', sessionA)).toBe(false);
    expect(csrf.verify('', sessionA)).toBe(false);
    expect(csrf.verify(undefined, sessionA)).toBe(false);
    expect(new CsrfService('another-secret-that-is-long-enough!!!').verify(token, sessionA)).toBe(
      false,
    );
  });
});

describe('SessionService expiry rules', () => {
  const config = loadConfig({
    DATABASE_URL: 'mysql://u:p@127.0.0.1/x',
    SESSION_SECRET: 'unit-test-secret-that-is-long-enough!!',
    SESSION_MAX_AGE_HOURS: '24',
    SESSION_IDLE_TIMEOUT_HOURS: '2',
  });
  const service = new SessionService({ config } as AppContext);
  const now = new Date('2026-12-14T06:00:00Z');
  const hour = 3_600_000;

  it('accepts an active, unexpired session', () => {
    expect(
      service.isExpired({ expiresAt: new Date(now.getTime() + hour), lastSeenAt: now }, now),
    ).toBe(false);
  });

  it('expires at the absolute lifetime', () => {
    expect(service.isExpired({ expiresAt: now, lastSeenAt: now }, now)).toBe(true);
  });

  it('expires after the idle timeout', () => {
    expect(
      service.isExpired(
        {
          expiresAt: new Date(now.getTime() + hour),
          lastSeenAt: new Date(now.getTime() - 2 * hour),
        },
        now,
      ),
    ).toBe(true);
  });
});

describe('AppError', () => {
  it('builds lockout errors with Retry-After and friendly minutes', () => {
    const error = AppError.locked(61);
    expect(error.status).toBe(423);
    expect(error.headers).toEqual({ 'Retry-After': '61' });
    expect(error.message).toContain('2 minutes');
    expect(AppError.locked(30).message).toContain('1 minute.');
  });
});
