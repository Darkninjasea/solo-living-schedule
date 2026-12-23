/** The background's fine particles: few, slow, drawn at most 30 times a second. */
export interface Particle {
  x: number;
  y: number;
  r: number;
  /** 0 far to 1 near: nearer ones are brighter and move more with the page. */
  depth: number;
  vx: number;
  vy: number;
  phase: number;
}

/** About one per 34,000 px² of screen, never more than 48. */
export function particleCount(width: number, height: number): number {
  return Math.min(48, Math.max(12, Math.round((width * height) / 34_000)));
}

export function scatter(count: number, random: () => number = Math.random): Particle[] {
  return Array.from({ length: count }, () => {
    const depth = random();
    return {
      x: random(),
      y: random(),
      r: 0.5 + depth * 1.1,
      depth,
      vx: (random() - 0.5) * 0.006,
      vy: -0.002 - random() * 0.005,
      phase: random() * Math.PI * 2,
    };
  });
}

const wrap = (n: number) => ((n % 1) + 1) % 1;

export function runParticles(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  let particles: Particle[] = [];
  let frame = 0;
  let last = 0;
  const size = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const wanted = particleCount(canvas.width, canvas.height);
    // On a phone the address bar resizes the page constantly: keep the ones there are.
    if (Math.abs(wanted - particles.length) > 4) particles = scatter(wanted);
  };
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    if (now - last < 32) return;
    last = now;
    const { width: w, height: h } = canvas;
    const t = now / 1000;
    const scrolled = window.scrollY / h;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgb(176 232 255)';
    for (const p of particles) {
      ctx.globalAlpha = (0.12 + p.depth * 0.4) * (0.65 + 0.35 * Math.sin(t * 0.7 + p.phase));
      ctx.beginPath();
      ctx.arc(
        wrap(p.x + p.vx * t) * w,
        wrap(p.y + p.vy * t - scrolled * p.depth * 0.22) * h,
        p.r,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };
  const start = () => {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame(draw);
  };
  size();
  start();
  window.addEventListener('resize', size, { passive: true });
  document.addEventListener('visibilitychange', start);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', size);
    document.removeEventListener('visibilitychange', start);
  };
}
