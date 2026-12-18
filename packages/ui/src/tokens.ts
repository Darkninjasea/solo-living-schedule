/**
 * SOLO LIVING SCHEDULE design tokens (specification §2).
 * The Tailwind theme in styles/theme.css mirrors these values; use these constants where
 * CSS variables are not available (charts, Electron window chrome, native notifications).
 */
export const palette = {
  background: '#0B1220',
  card: '#101B2D',
  surface: '#182A40',
  cyan: '#65D9FF',
  cyanStrong: '#36BCEB',
  text: '#F3F7FC',
  textMuted: '#9CAFC4',
  success: '#35D39A',
  warning: '#FFBF69',
  error: '#FF647C',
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
