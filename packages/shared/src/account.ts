/** Which records a request works on: the person's own life, or their partner's shared one. */
export type Space = 'personal' | 'workspace';
/** Request header that selects the space; absent means "personal". */
export const SPACE_HEADER = 'x-sls-space';

/** Time zones and currencies the app can calculate in today. */
export const SUPPORTED_TIMEZONES = ['Asia/Manila'] as const;
export const SUPPORTED_CURRENCIES = ['PHP'] as const;
export type SupportedTimezone = (typeof SUPPORTED_TIMEZONES)[number];
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];
export const TIMEZONE_LABELS: Record<SupportedTimezone, string> = {
  'Asia/Manila': 'Philippines (Manila, GMT+8)',
};
export const CURRENCY_LABELS: Record<SupportedCurrency, string> = {
  PHP: 'Philippine peso (₱)',
};

/** How long emailed links work. */
export const EMAIL_VERIFICATION_HOURS = 48;
export const PASSWORD_RESET_MINUTES = 60;
