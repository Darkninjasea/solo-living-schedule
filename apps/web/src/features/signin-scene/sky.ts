/** The sky over Manila Bay at any minute. Numbers only, so it can be tested without drawing. */
type Rgb = readonly [number, number, number];

/** sRGB hex to the linear light the renderer works in. */
const lin = (hex: string): Rgb =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;

interface Key {
  at: number;
  zenith: Rgb;
  mid: Rgb;
  horizon: Rgb;
  sun: Rgb;
  cloud: Rgb;
  shade: Rgb;
  sunPower: number;
  /** 0 by day, 1 with stars and city lights out. */
  night: number;
}
const key = (
  at: number,
  [zenith, mid, horizon, sun, cloud, shade]: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
  ],
  sunPower: number,
  night: number,
): Key => ({
  at,
  zenith: lin(zenith),
  mid: lin(mid),
  horizon: lin(horizon),
  sun: lin(sun),
  cloud: lin(cloud),
  shade: lin(shade),
  sunPower,
  night,
});

const NIGHT = ['#02040e', '#08142f', '#1b3258', '#bcd2ff', '#33496f', '#0a1430'] as const;
const DAY = ['#07306f', '#2468ad', '#a5cfe6', '#fff3dc', '#f3f7fb', '#7d9dbd'] as const;
const KEYS: readonly Key[] = [
  key(0, NIGHT, 0.5, 1),
  key(4.7, NIGHT, 0.5, 1),
  key(5.6, ['#0b1742', '#424c86', '#f19a70', '#ffb27a', '#f0a08a', '#3c3f70'], 1.1, 0.45),
  key(6.8, ['#0b377c', '#4a80b6', '#fbd3a0', '#ffd9a0', '#ffe3c2', '#7888a8'], 1.7, 0),
  key(9, DAY, 1.7, 0),
  key(14.5, DAY, 1.7, 0),
  key(16.4, ['#0a3474', '#3f74aa', '#f5cf96', '#ffdd9c', '#ffe6c0', '#8090a8'], 1.8, 0),
  key(17.8, ['#141a50', '#73407c', '#ff8b3e', '#ff9c4a', '#ff9a62', '#4a2d62'], 1.9, 0.12),
  key(18.5, ['#0a1038', '#38275f', '#d4525a', '#ff7a5a', '#a8485e', '#241d48'], 0.9, 0.6),
  key(19.4, NIGHT, 0.5, 1),
  key(24, NIGHT, 0.5, 1),
];

export interface Sky extends Omit<Key, 'at'> {
  /** Toward the sun or, after dark, the moon. The bay lies along −z. */
  toward: [number, number, number];
  moon: boolean;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

export function skyAt(minutes: number): Sky {
  const h = (((minutes % 1440) + 1440) % 1440) / 60;
  const i = KEYS.findIndex((k, n) => h >= k.at && h <= (KEYS[n + 1]?.at ?? 24));
  const a = KEYS[Math.max(0, i)]!;
  const b = KEYS[i + 1] ?? a;
  const t = b.at === a.at ? 0 : (h - a.at) / (b.at - a.at);

  const moon = h < 5.3 || h > 18.6;
  const day = Math.min(1, Math.max(0, (h - 5.5) / 12.9));
  // It sets into the bay, inside the ring. The moon hangs beside the ring.
  const across = moon ? 12.5 : mix(26, 5.6, day);
  const height = moon ? 19.5 : Math.sin(day * Math.PI) * 60 + mix(2.2, 0.9, day);
  const [az, el] = [(across * Math.PI) / 180, (height * Math.PI) / 180];
  return {
    zenith: blend(a.zenith, b.zenith, t),
    mid: blend(a.mid, b.mid, t),
    horizon: blend(a.horizon, b.horizon, t),
    sun: blend(a.sun, b.sun, t),
    cloud: blend(a.cloud, b.cloud, t),
    shade: blend(a.shade, b.shade, t),
    sunPower: mix(a.sunPower, b.sunPower, t),
    night: mix(a.night, b.night, t),
    toward: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
    moon,
  };
}
