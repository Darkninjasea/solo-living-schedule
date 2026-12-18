import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema,
  dashboardLayoutSchema,
  loginSchema,
  paginationQuerySchema,
  setupOwnerSchema,
  updateProfileSchema,
} from '@sls/validation';

const valid = { displayName: 'Ana', email: 'ana@example.com', password: 'kape at pandesal 2026' };

describe('setupOwnerSchema', () => {
  it('accepts a valid owner and normalises the email', () => {
    const result = setupOwnerSchema.parse({ ...valid, email: '  ANA@Example.com ' });
    expect(result.email).toBe('ana@example.com');
  });

  it.each([
    ['too short', 'short pass'],
    ['only spaces', ' '.repeat(14)],
    ['too repetitive', 'aaaaaaaaaaaaaaaa'],
    ['too long', 'x'.repeat(10) + 'y'.repeat(130)],
  ])('rejects a password that is %s', (_label, password) => {
    expect(setupOwnerSchema.safeParse({ ...valid, password }).success).toBe(false);
  });

  it('rejects using the email as the password', () => {
    const result = setupOwnerSchema.safeParse({
      ...valid,
      email: 'longername@example.com',
      password: 'LongerName@example.com',
    });
    expect(result.success).toBe(false);
  });

  it('rejects control characters in the display name', () => {
    expect(setupOwnerSchema.safeParse({ ...valid, displayName: 'Ana\u0007' }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('does not apply the password policy (old passwords must still work)', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
  it('requires a password', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });
});

describe('changePasswordSchema', () => {
  it('requires the new password to differ', () => {
    const same = 'kape at pandesal 2026';
    expect(
      changePasswordSchema.safeParse({ currentPassword: same, newPassword: same }).success,
    ).toBe(false);
  });
});

describe('dashboardLayoutSchema', () => {
  it('accepts known widgets', () => {
    expect(dashboardLayoutSchema.safeParse([{ id: 'tasks-progress', visible: true }]).success).toBe(
      true,
    );
  });
  it('rejects duplicates, unknown ids and empty layouts', () => {
    expect(
      dashboardLayoutSchema.safeParse([
        { id: 'tasks-progress', visible: true },
        { id: 'tasks-progress', visible: false },
      ]).success,
    ).toBe(false);
    expect(dashboardLayoutSchema.safeParse([{ id: 'nope', visible: true }]).success).toBe(false);
    expect(dashboardLayoutSchema.safeParse([]).success).toBe(false);
  });
});

describe('misc schemas', () => {
  it('coerces and bounds pagination', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(paginationQuerySchema.parse({ page: '3', pageSize: '50' })).toEqual({
      page: 3,
      pageSize: 50,
    });
    expect(paginationQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(paginationQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });

  it('rejects unknown or empty profile updates', () => {
    expect(updateProfileSchema.safeParse({}).success).toBe(false);
    expect(updateProfileSchema.safeParse({ email: 'x@y.z' }).success).toBe(false);
    expect(updateProfileSchema.parse({ displayName: '  Ana ' })).toEqual({ displayName: 'Ana' });
  });
});
