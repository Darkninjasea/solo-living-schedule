import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../config/env.ts';

function baseOptions(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookies.secure,
    sameSite: 'strict',
    path: '/',
  };
}

export function setSessionCookie(
  res: Response,
  config: AppConfig,
  token: string,
  expiresAt: Date,
): void {
  res.cookie(config.cookies.sessionName, token, { ...baseOptions(config), expires: expiresAt });
}

export function clearSessionCookie(res: Response, config: AppConfig): void {
  res.clearCookie(config.cookies.sessionName, baseOptions(config));
}

/**
 * The CSRF cookie is HttpOnly as well: clients receive the token in JSON from
 * GET /auth/csrf (and from login/setup/logout) and echo it in the X-CSRF-Token header.
 */
export function setCsrfCookie(res: Response, config: AppConfig, token: string): void {
  res.cookie(config.cookies.csrfName, token, baseOptions(config));
}
