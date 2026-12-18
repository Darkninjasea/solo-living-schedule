/** Product identity and fixed locale settings (see specification §1). */
export const APP_NAME = 'SOLO LIVING SCHEDULE';
export const APP_SHORT_NAME = 'Solo Living';
export const APP_TAGLINE = 'Your day. Your money. Your life.';
export const APP_VERSION = '0.1.0';

export const APP_TIMEZONE = 'Asia/Manila';
export const APP_LOCALE = 'en-PH';
export const APP_CURRENCY = 'PHP';
export const APP_CURRENCY_SYMBOL = '₱';

export const API_PREFIX = '/api/v1';

/** Header the clients echo the CSRF token in for every state-changing request. */
export const CSRF_HEADER = 'x-csrf-token';

/** Password policy shared by server validation and client hints. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
