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
