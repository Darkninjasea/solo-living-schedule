import { z } from 'zod';
import {
  LOCKED_PERMISSIONS,
  NOTE_KINDS,
  NOTE_STATUSES,
  PARTNER_PERMISSION_KEYS,
  PARTNER_ROLES,
  REACTIONS,
  THREAD_TYPES,
  type PartnerPermission,
} from '@sls/shared';
import { displayNameSchema, emailSchema, passwordSchema, usernameSchema } from './auth.js';

export const invitationInputSchema = z
  .object({
    email: emailSchema,
    name: z.string().trim().min(1).max(80).nullable().optional(),
    /** LINK: show me the link to send myself. EMAIL: the server emails it too. */
    delivery: z.enum(['LINK', 'EMAIL']).default('LINK'),
  })
  .strict();
export type InvitationInput = z.infer<typeof invitationInputSchema>;

/** Invitation tokens are 43 base64url characters (32 random bytes). */
export const invitationTokenSchema = z
  .string({ message: 'The invitation link is incomplete' })
  .regex(/^[A-Za-z0-9_-]{32,128}$/, 'The invitation link is incomplete');

export const acceptInvitationSchema = z
  .object({
    token: invitationTokenSchema,
    displayName: displayNameSchema,
    /** Optional for older clients: one is made from the email when missing. */
    username: usernameSchema.optional(),
    password: passwordSchema,
  })
  .strict();

/** A signed-in person accepting an invitation with the account they already have. */
export const joinWorkspaceSchema = z.object({ token: invitationTokenSchema }).strict();
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const permissionsPatchSchema = z
  .object({
    permissions: z
      .record(z.string(), z.boolean())
      .refine(
        (r) =>
          Object.keys(r).every((k) => (PARTNER_PERMISSION_KEYS as readonly string[]).includes(k)),
        'Unknown permission',
      )
      .refine(
        (r) =>
          Object.entries(r).every(
            ([k, v]) => !v || !LOCKED_PERMISSIONS.has(k as PartnerPermission),
          ),
        'That permission can never be given to a partner',
      )
      .refine((r) => Object.keys(r).length > 0, 'Nothing to update'),
  })
  .strict();
export type PermissionsPatchInput = z.infer<typeof permissionsPatchSchema>;

/** V2: pick a preset role (its permissions are applied) or name a custom one. */
export const partnerRoleSchema = z
  .object({
    role: z.enum(PARTNER_ROLES, { message: 'Choose a role' }),
    name: z.string().trim().min(1, 'Give the role a name').max(40).nullable().optional(),
  })
  .strict();
export type PartnerRoleInput = z.infer<typeof partnerRoleSchema>;

export const notificationPreferencesSchema = z
  .object({
    types: z.record(z.string(), z.boolean()).optional(),
    browser: z.boolean().optional(),
    email: z.boolean().optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type NotificationPreferencesInput = z.infer<typeof notificationPreferencesSchema>;

/** The browser makers' push services. The server only ever sends to these. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^(.+\.)?push\.services\.mozilla\.com$/,
  /^.+\.notify\.windows\.com$/,
  /^(.+\.)?push\.apple\.com$/,
];
const pushEndpoint = z
  .string()
  .max(1024)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === 'https:' &&
        url.port === '' &&
        url.username === '' &&
        PUSH_HOSTS.some((host) => host.test(url.hostname))
      );
    } catch {
      return false;
    }
  }, 'This browser uses a push service the app does not know');
export const pushEndpointSchema = z.object({ endpoint: pushEndpoint }).strict();
export const pushSubscriptionSchema = z
  .object({
    endpoint: pushEndpoint,
    keys: z
      .object({
        // An uncompressed P-256 point (65 bytes) and a 16-byte secret.
        p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}=?$/),
        auth: z.string().regex(/^[A-Za-z0-9_-]{22}(==)?$/),
      })
      .strict(),
  })
  .strict();

export const noteInputSchema = z
  .object({
    kind: z.enum(NOTE_KINDS, { message: 'Choose a kind of note' }),
    title: z
      .string()
      .trim()
      .max(120, 'Use at most 120 characters')
      .nullable()
      .optional()
      .transform((v) => v || null),
    body: z
      .string()
      .trim()
      .min(1, 'Write something')
      .max(5000, 'Keep a note under 5,000 characters'),
    important: z.boolean().default(false),
    scheduleId: z
      .uuid()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    taskId: z
      .uuid()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
  })
  .strict();
export type NoteInput = z.infer<typeof noteInputSchema>;

export const notePatchSchema = z
  .object({
    title: z.string().trim().max(120).nullable().optional(),
    body: z.string().trim().min(1, 'Write something').max(5000).optional(),
    important: z.boolean().optional(),
    pinned: z.boolean().optional(),
    status: z.enum(NOTE_STATUSES).optional(),
  })
  .strict()
  .refine((p) => Object.keys(p).length > 0, 'Nothing to update');
export type NotePatchInput = z.infer<typeof notePatchSchema>;

export const noteListQuerySchema = z.object({
  kind: z.enum(NOTE_KINDS).optional(),
  status: z.enum(['open', 'all']).default('all'),
});

export const threadQuerySchema = z
  .object({
    threadType: z.enum(THREAD_TYPES).default('GENERAL'),
    threadId: z.uuid().optional(),
  })
  .refine((q) => (q.threadType === 'GENERAL') === !q.threadId, {
    message: 'A schedule, task or note thread needs its id; the general thread has none',
    path: ['threadId'],
  });

export const messageInputSchema = z
  .object({
    threadType: z.enum(THREAD_TYPES),
    threadId: z
      .uuid()
      .nullable()
      .optional()
      .transform((v) => v ?? null),
    body: z
      .string()
      .trim()
      .min(1, 'Write a message')
      .max(2000, 'Keep a message under 2,000 characters'),
  })
  .strict()
  .refine((m) => (m.threadType === 'GENERAL') === !m.threadId, {
    message: 'A schedule, task or note thread needs its id; the general thread has none',
    path: ['threadId'],
  });
export type MessageInput = z.infer<typeof messageInputSchema>;

export const reactionSchema = z
  .object({ emoji: z.enum(REACTIONS, { message: 'Choose one of the reactions' }) })
  .strict();
