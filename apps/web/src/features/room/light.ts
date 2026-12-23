/** The room's light through a Manila day. Plain numbers in, plain numbers out. */

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

interface Key {
  at: number;
  skyTop: Rgb;
  skyLow: Rgb;
  sun: Rgb;
  sunPower: number;
  fill: Rgb;
  fillPower: number;
  /** Buildings outside: far, near. */
  far: Rgb;
  near: Rgb;
  /** 0 by day, 1 when lamps and windows are lit. */
  lamps: number;
}

const key = (
  at: number,
  skyTop: string,
  skyLow: string,
  sun: string,
  sunPower: number,
  fill: string,
  fillPower: number,
  far: string,
  near: string,
  lamps: number,
): Key => ({
  at,
  skyTop: rgb(skyTop),
  skyLow: rgb(skyLow),
  sun: rgb(sun),
  sunPower,
  fill: rgb(fill),
  fillPower,
  far: rgb(far),
  near: rgb(near),
  lamps,
});

const NIGHT = [
  '#050a2a',
  '#27307e',
  '#8fb0ff',
  0.5,
  '#4a62c0',
  0.34,
  '#141c4e',
  '#070b26',
] as const;
const KEYS: Key[] = [
  key(0, ...NIGHT, 1),
  key(4.6, ...NIGHT, 1),
  key(5.6, '#3a3f92', '#f28a78', '#ffb08a', 1.1, '#8d86c8', 0.8, '#5a4a86', '#2c2450', 0.7),
  key(6.6, '#6db3e6', '#ffd9a0', '#ffd0a0', 2.6, '#bcd0ee', 1.1, '#8fb0c8', '#56809c', 0),
  key(9, '#4aa8ea', '#cfeefa', '#fff0d6', 3.3, '#d3e6fa', 1.35, '#9cc4dc', '#5f93b4', 0),
  key(13, '#3a9ce6', '#c4ecfb', '#fffaf0', 3.5, '#d8e9fb', 1.45, '#96c2dc', '#588eb2', 0),
  key(16, '#4a9ade', '#ffe2ac', '#ffe2b0', 3.7, '#d6dcee', 1.2, '#a2b4c4', '#5e7c98', 0),
  key(17.5, '#4a3da8', '#ff9a4a', '#ff9a55', 3.9, '#b48cc0', 0.95, '#a04a78', '#4a2260', 0.45),
  key(18.3, '#2a2478', '#f0527a', '#ff7a6a', 1.5, '#7a62b8', 0.75, '#5c2c70', '#241446', 0.9),
  key(19.3, ...NIGHT, 1),
  key(24, ...NIGHT, 1),
];

export interface RoomLight extends Omit<Key, 'at'> {
  /** Where the sun (or, at night, the moon) stands, as a unit vector from the room. */
  toward: [number, number, number];
  daylight: boolean;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

export function roomLight(minutes: number): RoomLight {
  const h = (((minutes % 1440) + 1440) % 1440) / 60;
  const i = Math.max(
    0,
    KEYS.findIndex((k, n) => h >= k.at && h <= (KEYS[n + 1]?.at ?? 24)),
  );
  const a = KEYS[i]!;
  const b = KEYS[i + 1] ?? a;
  const t = b.at === a.at ? 0 : (h - a.at) / (b.at - a.at);

  // The sun rises over the open side of the room and sets outside the window.
  const daylight = h >= 5.5 && h <= 18.5;
  const day = Math.max(0, Math.min(1, (h - 5.5) / 13));
  const turn = daylight ? mix(35, -78, day) : -62;
  const height = daylight ? 12 + Math.sin(day * Math.PI) * 58 : 48;
  const [az, el] = [(turn * Math.PI) / 180, (height * Math.PI) / 180];

  return {
    skyTop: mixRgb(a.skyTop, b.skyTop, t),
    skyLow: mixRgb(a.skyLow, b.skyLow, t),
    sun: mixRgb(a.sun, b.sun, t),
    sunPower: mix(a.sunPower, b.sunPower, t),
    fill: mixRgb(a.fill, b.fill, t),
    fillPower: mix(a.fillPower, b.fillPower, t),
    far: mixRgb(a.far, b.far, t),
    near: mixRgb(a.near, b.near, t),
    lamps: mix(a.lamps, b.lamps, t),
    toward: [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)],
    daylight,
  };
}
