import { createHash } from 'node:crypto';
import { z } from 'zod';
import { APP_CURRENCY, APP_TIMEZONE, isValidTimeZone } from '@sls/shared';

const booleanString = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((value) => value === 'true' || value === '1' || value === 'yes');

const positiveInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: positiveInt(1, 65_535).default(4000),
  HOST: z.string().min(1).default('127.0.0.1'),

  DATABASE_URL: z
    .string({ message: 'DATABASE_URL is required' })
    .refine(
      (value) => value.startsWith('mysql://'),
      'DATABASE_URL must be a mysql:// connection string',
    ),

  SESSION_SECRET: z
    .string({ message: 'SESSION_SECRET is required' })
    .min(32, 'SESSION_SECRET must be at least 32 characters'),
  SESSION_MAX_AGE_HOURS: positiveInt(1, 24 * 365).default(720),
  SESSION_IDLE_TIMEOUT_HOURS: positiveInt(1, 24 * 365).default(168),
  COOKIE_SECURE: booleanString.optional(),

  SETUP_TOKEN: z.string().min(16, 'SETUP_TOKEN must be at least 16 characters').max(256).optional(),
  /** open: anyone who can reach the server can create an account. invite-only: only through a partner invitation (after the first account). */
  REGISTRATION: z.enum(['open', 'invite-only']).default('open'),
  /** Public address of the web app, used in emailed links (verification, password reset, invitations). */
  APP_URL: z
    .url({ message: 'APP_URL must be a full URL such as https://schedule.example.com' })
    .optional(),
  /** smtp:// or smtps:// URL with credentials. Without it, emails are written to the server log instead of sent. */
  SMTP_URL: z
    .string()
    .refine((v) => /^smtps?:\/\//.test(v), 'SMTP_URL must start with smtp:// or smtps://')
    .optional(),
  MAIL_FROM: z.string().min(3).max(200).default('SOLO LIVING SCHEDULE <no-reply@localhost>'),

  CORS_ORIGINS: z.string().optional(),
  TRUST_PROXY: z.string().optional(),

  SERVE_WEB_DIST: booleanString.default(false),
  WEB_DIST_DIR: z.string().optional(),

  RATE_LIMIT_ENABLED: booleanString.default(true),
  RATE_LIMIT_GLOBAL_PER_MINUTE: positiveInt(10, 100_000).default(300),
  RATE_LIMIT_AUTH_PER_15_MIN: positiveInt(3, 10_000).default(20),

  LOGIN_MAX_FAILED_ATTEMPTS: positiveInt(1, 100).default(5),
  LOGIN_LOCKOUT_MINUTES: positiveInt(1, 24 * 60).default(15),

  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),

  REMINDERS_INTERVAL_SECONDS: positiveInt(5, 3600).default(60),

  APP_TIMEZONE: z
    .string()
    .default(APP_TIMEZONE)
    .refine(isValidTimeZone, 'APP_TIMEZONE must be an IANA timezone'),
  APP_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, 'APP_CURRENCY must be an ISO 4217 code')
    .default(APP_CURRENCY),

  /** 32 random bytes, base64. Encrypts sensitive health and sleep text. Required in production. */
  HEALTH_DATA_KEY: z
    .string()
    .refine(
      (v) => Buffer.from(v, 'base64').length === 32,
      'HEALTH_DATA_KEY must be 32 random bytes encoded as base64',
    )
    .optional(),

  /** 32 random bytes, base64. Encrypts automatic backups. Without it they are off in production. */
  BACKUP_KEY: z
    .string()
    .refine(
      (v) => Buffer.from(v, 'base64').length === 32,
      'BACKUP_KEY must be 32 random bytes encoded as base64',
    )
    .optional(),
  BACKUP_DIR: z.string().min(1).default('backups'),
  BACKUP_KEEP_DAILY: positiveInt(1, 365).default(7),
  BACKUP_KEEP_WEEKLY: positiveInt(1, 104).default(5),
  /** Local hour (0-23) after which the day's automatic backup is made. */
  BACKUP_HOUR: positiveInt(0, 23).default(2),
  /** Day of the week for the weekly full backup: 0 Sunday … 6 Saturday. */
  BACKUP_WEEKLY_DAY: z.coerce.number().int().min(0).max(6).default(0),

  /** Optional AI provider for the Health Checker. "none" keeps AI off. */
  AI_PROVIDER: z.enum(['none', 'anthropic']).default('none'),
  ANTHROPIC_API_KEY: z.string().min(20).optional(),
  AI_MODEL: z.string().min(1).max(100).default('claude-sonnet-5-5'),

  /** Emergency guidance shown when the Health Checker sees emergency signs. */
  EMERGENCY_NUMBER: z.string().min(1).max(40).default('911'),
  EMERGENCY_SERVICE_NAME: z
    .string()
    .min(1)
    .max(120)
    .default('Unified 911 (police, fire and medical emergencies, Philippines)'),
  CRISIS_LINE: z
    .string()
    .min(1)
    .max(200)
    .default('NCMH Crisis Hotline: 1553 (landline) or 0917 899 8727'),
});

export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  nodeEnv: NodeEnv;
  isProduction: boolean;
  port: number;
  host: string;
  databaseUrl: string;
  session: {
    secret: string;
    maxAgeMs: number;
    idleTimeoutMs: number;
    /** Minimum interval between last_seen_at writes for the same session. */
    touchIntervalMs: number;
  };
  cookies: {
    secure: boolean;
    sessionName: string;
    csrfName: string;
  };
  setupToken: string | undefined;
  /** Who may create an account (the first account can always be created). */
  registration: 'open' | 'invite-only';
  /** Public address of the web app for emailed links; undefined means "derive in development". */
  appUrl: string | undefined;
  mail: {
    /** Undefined: emails go to the server log (development and servers without email). */
    smtpUrl: string | undefined;
    from: string;
  };
  corsOrigins: string[];
  trustProxy: boolean | number | string | undefined;
  web: {
    serveDist: boolean;
    distDir: string | undefined;
  };
  rateLimit: {
    enabled: boolean;
    globalPerMinute: number;
    authPer15Min: number;
  };
  login: {
    maxFailedAttempts: number;
    lockoutMs: number;
  };
  logLevel: z.infer<typeof envSchema>['LOG_LEVEL'];
  jobs: {
    /** How often the reminder job looks for due reminders. */
    remindersIntervalMs: number;
  };
  timezone: string;
  currency: string;
  /** AES-256-GCM key for sensitive health and sleep text. */
  healthDataKey: Buffer;
  backup: {
    /** Null when automatic backups can't run (production without BACKUP_KEY). */
    key: Buffer | null;
    /** True when the key was derived for development rather than configured. */
    keyDerived: boolean;
    dir: string;
    keepDaily: number;
    keepWeekly: number;
    hour: number;
    weeklyDay: number;
  };
  ai: {
    provider: 'none' | 'anthropic';
    apiKey: string | undefined;
    model: string;
  };
  emergency: EmergencyGuidance;
}

export interface EmergencyGuidance {
  number: string;
  serviceName: string;
  crisisLine: string;
}

export class ConfigError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

const PLACEHOLDER_SECRET_MARKERS = ['replace-with', 'change-me', 'dev-only', 'example'];

function parseTrustProxy(value: string | undefined): AppConfig['trustProxy'] {
  if (value === undefined) return undefined;
  if (value === 'true') return true;
  if (value === 'false') return false;
  const asNumber = Number(value);
  if (Number.isInteger(asNumber) && asNumber >= 0) return asNumber;
  return value;
}

/**
 * Parses and validates environment variables into a typed configuration.
 * Empty strings are treated as "not set". Throws ConfigError listing every problem at once.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, value]) => value !== undefined && value.trim() !== ''),
  );

  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';

  const problems: string[] = [];
  if (isProduction) {
    const lowered = e.SESSION_SECRET.toLowerCase();
    if (PLACEHOLDER_SECRET_MARKERS.some((marker) => lowered.includes(marker))) {
      problems.push(
        'SESSION_SECRET: replace the placeholder with a long random secret in production',
      );
    }
    if (e.COOKIE_SECURE === false) {
      problems.push('COOKIE_SECURE: must not be false in production (serve over HTTPS)');
    }
  }
  if (isProduction && !e.HEALTH_DATA_KEY) {
    problems.push(
      'HEALTH_DATA_KEY: required in production (32 random bytes, base64) to encrypt health data',
    );
  }
  if (e.AI_PROVIDER === 'anthropic' && !e.ANTHROPIC_API_KEY) {
    problems.push('ANTHROPIC_API_KEY: required when AI_PROVIDER is anthropic');
  }
  if (e.SESSION_IDLE_TIMEOUT_HOURS > e.SESSION_MAX_AGE_HOURS) {
    problems.push('SESSION_IDLE_TIMEOUT_HOURS: must not exceed SESSION_MAX_AGE_HOURS');
  }
  if (problems.length > 0) throw new ConfigError(problems);

  const secureCookies = e.COOKIE_SECURE ?? isProduction;
  const hour = 60 * 60 * 1000;

  return {
    nodeEnv: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL,
    session: {
      secret: e.SESSION_SECRET,
      maxAgeMs: e.SESSION_MAX_AGE_HOURS * hour,
      idleTimeoutMs: e.SESSION_IDLE_TIMEOUT_HOURS * hour,
      touchIntervalMs: 5 * 60 * 1000,
    },
    cookies: {
      secure: secureCookies,
      // The __Host- prefix makes browsers reject the cookie unless it is Secure, host-only and Path=/.
      sessionName: secureCookies ? '__Host-sls_session' : 'sls_session',
      csrfName: secureCookies ? '__Host-sls_csrf' : 'sls_csrf',
    },
    setupToken: e.SETUP_TOKEN,
    registration: e.REGISTRATION,
    appUrl: e.APP_URL?.replace(/\/$/, ''),
    mail: { smtpUrl: e.SMTP_URL, from: e.MAIL_FROM },
    corsOrigins: (e.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    web: {
      serveDist: e.SERVE_WEB_DIST,
      distDir: e.WEB_DIST_DIR,
    },
    rateLimit: {
      enabled: e.RATE_LIMIT_ENABLED,
      globalPerMinute: e.RATE_LIMIT_GLOBAL_PER_MINUTE,
      authPer15Min: e.RATE_LIMIT_AUTH_PER_15_MIN,
    },
    login: {
      maxFailedAttempts: e.LOGIN_MAX_FAILED_ATTEMPTS,
      lockoutMs: e.LOGIN_LOCKOUT_MINUTES * 60 * 1000,
    },
    logLevel: e.LOG_LEVEL,
    jobs: { remindersIntervalMs: e.REMINDERS_INTERVAL_SECONDS * 1000 },
    timezone: e.APP_TIMEZONE,
    currency: e.APP_CURRENCY,
    // Outside production, without a key, one is derived from SESSION_SECRET so development
    // works out of the box; production refuses to start without its own key (above).
    healthDataKey: e.HEALTH_DATA_KEY
      ? Buffer.from(e.HEALTH_DATA_KEY, 'base64')
      : createHash('sha256').update(`sls-health-data:${e.SESSION_SECRET}`).digest(),
    backup: {
      // Like the health key: development derives one; production needs its own.
      key: e.BACKUP_KEY
        ? Buffer.from(e.BACKUP_KEY, 'base64')
        : isProduction
          ? null
          : createHash('sha256').update(`sls-backup:${e.SESSION_SECRET}`).digest(),
      keyDerived: !e.BACKUP_KEY,
      dir: e.BACKUP_DIR,
      keepDaily: e.BACKUP_KEEP_DAILY,
      keepWeekly: e.BACKUP_KEEP_WEEKLY,
      hour: e.BACKUP_HOUR,
      weeklyDay: e.BACKUP_WEEKLY_DAY,
    },
    ai: {
      provider: e.AI_PROVIDER,
      apiKey: e.ANTHROPIC_API_KEY,
      model: e.AI_MODEL,
    },
    emergency: {
      number: e.EMERGENCY_NUMBER,
      serviceName: e.EMERGENCY_SERVICE_NAME,
      crisisLine: e.CRISIS_LINE,
    },
  };
}
