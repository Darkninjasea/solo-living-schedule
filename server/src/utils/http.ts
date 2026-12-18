import type { Request } from 'express';
import type { z } from 'zod';
import { AppError } from './errors.ts';

export function getClientIp(req: Request): string | null {
  const ip = req.ip ?? req.socket.remoteAddress ?? null;
  if (!ip) return null;
  // Normalise IPv4-mapped IPv6 addresses (::ffff:127.0.0.1)
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip.slice(0, 45);
}

export function getUserAgent(req: Request): string | null {
  const ua = req.get('user-agent');
  return ua ? ua.slice(0, 255) : null;
}

export function zodIssuesToDetails(issues: z.core.$ZodIssue[]) {
  return issues.map((issue) => ({
    path: issue.path.map(String).join('.') || '(root)',
    message: issue.message,
  }));
}

/** Parses untrusted input with a Zod schema, throwing a 400 VALIDATION_ERROR on failure. */
export function parseWith<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw AppError.validation(zodIssuesToDetails(result.error.issues));
  return result.data;
}
