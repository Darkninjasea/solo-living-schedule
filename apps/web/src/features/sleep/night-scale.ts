/** Minutes from "22:30" to a line that starts at 6 PM, so a night never breaks at midnight. */
export const EVENING = 18 * 60;

export function fromEvening(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return (h * 60 + m - EVENING + 1440) % 1440;
}

/** Hour marks covering every night, on whole three-hour steps: [first, last] in minutes. */
export function nightRange(nights: Array<{ start: number; end: number }>): [number, number] {
  const step = 180;
  const first = Math.min(...nights.map((n) => n.start));
  const last = Math.max(...nights.map((n) => n.end));
  return [Math.floor(first / step) * step, Math.max(step, Math.ceil(last / step) * step)];
}

/** 0 at 6 PM → "6 PM". */
export function hourName(minutes: number): string {
  const h = Math.floor(((minutes + EVENING) % 1440) / 60);
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The time to be asleep by, to wake at `wake` ("06:30") after `minutes` of sleep. */
export function lightsOut(wake: string, minutes: number): string | null {
  const m = /^(\d{2}):(\d{2})/.exec(wake);
  if (!m) return null;
  const at = (((Number(m[1]) * 60 + Number(m[2]) - minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}

/** An average such as "06:32" as a time people set alarms for: "06:30". */
export function toFive(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  const at = (Math.round((h * 60 + m) / 5) * 5) % 1440;
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}
