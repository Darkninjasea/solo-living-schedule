/**
 * SOLO LIVING SCHEDULE design tokens (specification §2).
 * The Tailwind theme in styles/theme.css mirrors these values; use these constants where
 * CSS variables are not available (charts, Electron window chrome, native notifications).
 */
export const palette = {
  background: '#050914',
  card: '#0A172B',
  surface: '#12263F',
  cyan: '#00E5FF',
  cyanStrong: '#36BCEB',
  azure: '#5AA2FF',
  text: '#F2F8FF',
  textMuted: '#A4B8D0',
  success: '#34D9A0',
  warning: '#FFB84D',
  error: '#FF7070',
} as const;

export const radii = {
  /** App shell panels (sidebar, hero). */
  shell: 20,
  /** Widgets and cards. */
  panel: 16,
  /** Inputs, buttons. */
  control: 10,
} as const;

export const fonts = {
  display: '"Sora Variable", "Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif',
  sans: '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif',
} as const;

export type PaletteColor = keyof typeof palette;
