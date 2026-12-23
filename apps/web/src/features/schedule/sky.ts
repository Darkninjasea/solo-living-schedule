/**
 * The day view's sky: midnight at the top, sunrise near six, a blue noon, sunset near six in the
 * evening. The sun keeps those hours all year in the Philippines, give or take half an hour.
 * Every colour is dark enough for white text (at least 4.5 to 1).
 */
export const SKY: ReadonlyArray<[hour: number, color: string]> = [
  [0, '#070b24'],
  [4.5, '#141a4e'],
  [5.4, '#4b2f86'],
  [6, '#8f3d78'],
  [6.6, '#985038'],
  [7.6, '#2c6290'],
  [10, '#1a6496'],
  [13, '#1b6da3'],
  [16, '#2a6493'],
  [17.2, '#9a5524'],
  [17.9, '#a83a58'],
  [18.6, '#5c2c80'],
  [19.6, '#1a1d56'],
  [24, '#070b24'],
];

export const skyGradient = `linear-gradient(180deg, ${SKY.map(
  ([hour, color]) => `${color} ${((hour / 24) * 100).toFixed(1)}%`,
).join(', ')})`;

/** Whether the light in the sky at this minute is the sun or the moon. */
export const isDaylight = (minutes: number): boolean => minutes >= 345 && minutes < 1080;
