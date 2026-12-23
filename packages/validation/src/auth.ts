import { z } from 'zod';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SUPPORTED_CURRENCIES,
  SUPPORTED_TIMEZONES,
} from '@sls/shared';

/**
 * Password policy follows NIST SP 800-63B: length over composition rules,
 * a generous maximum, and no silent truncation.
 */
export const passwordSchema = z
  .string({ message: 'Password is required' })
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`)
  .refine((value) => value.trim().length > 0, 'Password cannot be only spaces')
  .refine((value) => new Set(value).size >= 4, 'Password is too repetitive');

export const emailSchema = z
  .string({ message: 'Email is required' })
  .trim()
  .toLowerCase()
  .max(191, 'Email is too long')
  .pipe(z.email({ message: 'Enter a valid email address' }));

export const displayNameSchema = z
  .string({ message: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(80, 'Use at most 80 characters')
  .refine(
    (value) =>
      ![...value].some((ch) => {
        const code = ch.charCodeAt(0);
        return code < 0x20 || code === 0x7f;
      }),
    'Name contains invalid characters',
  );

export const setupOwnerSchema = z
  .object({
    displayName: displayNameSchema,
    email: emailSchema,
    password: passwordSchema,
    setupToken: z.string().max(256).optional(),
  })
  .refine((data) => data.password.toLowerCase() !== data.email.toLowerCase(), {
    path: ['password'],
    message: 'Password must not be your email address',
  });

export type SetupOwnerInput = z.infer<typeof setupOwnerSchema>;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'owner',
  'partner',
  'me',
  'api',
  'null',
  'undefined',
]);

/** 3–30 lowercase letters, digits, dots or underscores; starts and ends with a letter or digit. */
export const usernameSchema = z
  .string({ message: 'Username is required' })
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(30, 'Use at most 30 characters')
  .regex(
    /^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/,
    'Use letters, numbers, dots and underscores, starting and ending with a letter or number',
  )
  .refine((v) => !/[._]{2}/.test(v), "Don't put two dots or underscores together")
  .refine((v) => !RESERVED_USERNAMES.has(v), 'That username is reserved. Choose another.');

/** A calendar date in the past (optional date of birth). */
export const dateOfBirthSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 1999-08-21')
  .refine((v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, 'Enter a real date')
  .refine((v) => v >= '1900-01-01', 'Enter a date after 1900')
  .refine(
    (v) => v <= new Date().toISOString().slice(0, 10),
    'Your date of birth must be in the past',
  );

export const timezoneSchema = z.enum(SUPPORTED_TIMEZONES, {
  message: 'Choose a supported time zone',
});
export const currencySchema = z.enum(SUPPORTED_CURRENCIES, {
  message: 'Choose a supported currency',
});

/** One-use tokens in emailed or shared links: 32 random bytes as base64url. */
export const linkTokenSchema = z
  .string({ message: 'The link is incomplete' })
  .regex(/^[A-Za-z0-9_-]{32,128}$/, 'The link is incomplete or damaged');

export const registerSchema = z
  .object({
    displayName: displayNameSchema,
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string({ message: 'Confirm your password' }).max(PASSWORD_MAX_LENGTH),
    dateOfBirth: dateOfBirthSchema.nullable().optional(),
    timezone: timezoneSchema.default('Asia/Manila'),
    currency: currencySchema.default('PHP'),
    setupToken: z.string().max(256).optional(),
    /** Signing up from a partner invitation: the account joins that workspace once created. */
    invitationToken: linkTokenSchema.optional(),
  })
  .strict()
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: "The passwords don't match",
  })
  .refine((d) => d.password.toLowerCase() !== d.email.toLowerCase(), {
    path: ['password'],
    message: 'Password must not be your email address',
  })
  .refine((d) => d.password.toLowerCase() !== d.username.toLowerCase(), {
    path: ['password'],
    message: 'Password must not be your username',
  });
export type RegisterInput = z.infer<typeof registerSchema>;

/**
 * Sign in with an email address or a username. Older clients send `email`; both are accepted.
 * Login deliberately does not apply the password policy: it only checks shape and size.
 */
export const loginSchema = z
  .object({
    identifier: z.string().trim().max(191).optional(),
    email: z.string().trim().max(191).optional(),
    password: z
      .string({ message: 'Password is required' })
      .min(1, 'Password is required')
      .max(PASSWORD_MAX_LENGTH),
  })
  .refine((d) => Boolean((d.identifier ?? d.email)?.length), {
    path: ['identifier'],
    message: 'Enter your email or username',
  })
  .transform((d) => ({
    identifier: (d.identifier ?? d.email ?? '').toLowerCase(),
    password: d.password,
  }));

export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailSchema = z.object({ token: linkTokenSchema }).strict();
export const forgotPasswordSchema = z.object({ email: emailSchema }).strict();
export const resetPasswordSchema = z
  .object({
    token: linkTokenSchema,
    password: passwordSchema,
    confirmPassword: z.string({ message: 'Confirm your password' }).max(PASSWORD_MAX_LENGTH),
  })
  .strict()
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: "The passwords don't match",
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** The setup wizard's last step: Solo or Partner mode. */
export const completeSetupSchema = z
  .object({
    mode: z.enum(['SOLO', 'PARTNER'], { message: 'Choose Solo or Partner mode' }),
    workspaceName: z.string().trim().min(1).max(80).nullable().optional(),
  })
  .strict();
export type CompleteSetupInput = z.infer<typeof completeSetupSchema>;

export const profilePatchSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    username: usernameSchema.optional(),
    dateOfBirth: dateOfBirthSchema.nullable().optional(),
    timezone: timezoneSchema.optional(),
    currency: currencySchema.optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update');
export type ProfilePatchInput = z.infer<typeof profilePatchSchema>;

/** A profile photo as a data: URL (PNG, JPEG or WebP); the server checks the bytes too. */
export const AVATAR_MAX_BYTES = 1024 * 1024;
export const avatarUploadSchema = z
  .object({
    dataUrl: z
      .string({ message: 'Choose a photo' })
      .max(Math.ceil((AVATAR_MAX_BYTES * 4) / 3) + 64, 'Use a photo under 1 MB')
      .regex(
        /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/,
        'Use a PNG, JPEG or WebP photo',
      ),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current password',
  });

/** Changing the sign-in email needs the current password again. */
export const changeEmailSchema = z
  .object({
    email: emailSchema,
    currentPassword: z.string().min(1, 'Current password is required').max(PASSWORD_MAX_LENGTH),
  })
  .strict();
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
