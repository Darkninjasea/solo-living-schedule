/**
 * The sign-in page's backdrop: two layers of faint points drifting at different speeds, drawn
 * once as repeating backgrounds and moved only by the graphics card. Decoration only: hidden
 * from assistive technology, still when motion is reduced, and nowhere else in the app.
 */
const layer = (points: Array<[number, number, number, number]>) =>
  points
    .map(
      ([x, y, r, a]) =>
        `radial-gradient(circle at ${x}px ${y}px, rgb(196 224 255 / ${a}) ${r}px, transparent ${r + 0.6}px)`,
    )
    .join(',');

const FAR = layer([
  [40, 60, 0.8, 0.35],
  [150, 210, 0.7, 0.28],
  [260, 90, 0.9, 0.3],
  [330, 330, 0.7, 0.32],
  [90, 380, 0.8, 0.26],
  [210, 300, 0.6, 0.3],
]);
const NEAR = layer([
  [120, 140, 1.2, 0.42],
  [420, 260, 1.4, 0.34],
  [300, 480, 1.1, 0.4],
  [520, 60, 1.2, 0.3],
]);

export function NightSky() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        className="absolute inset-x-0 top-0 h-[3200px] animate-drift"
        style={{ animationDuration: '280s', backgroundImage: FAR, backgroundSize: '400px 400px' }}
      />
      <div
        className="absolute inset-x-0 top-0 h-[3600px] animate-drift"
        style={{ animationDuration: '170s', backgroundImage: NEAR, backgroundSize: '600px 600px' }}
      />
    </div>
  );
}
