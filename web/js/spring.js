// One spring for every movement in the app: a mass on a spring with damping.
// It moves quickly, overshoots a little, then comes to rest and stops (nothing drifts).
// stiffness 420, damping 34, mass 1 -> damping ratio about 0.83.

export const SPRING = { k: 420, c: 34 };
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const live = new Set();
let running = false, last = 0;

function tick(t) {
  const dt = Math.min(0.032, last ? (t - last) / 1000 : 0.016);
  last = t;
  for (const s of live) {
    for (let i = 0; i < 4; i++) {            // sub-steps keep stiff springs stable
      const a = -s.k * (s.x - s.to) - s.c * s.v;
      s.v += a * dt / 4; s.x += s.v * dt / 4;
    }
    if (Math.abs(s.v) < s.eps * 10 && Math.abs(s.x - s.to) < s.eps) {
      s.x = s.to; live.delete(s); s.step(s.x); s.done && s.done();
    } else s.step(s.x);
  }
  if (live.size) requestAnimationFrame(tick); else { running = false; last = 0; }
}

// spring(from, to, step, {k, c, v, eps, done}) -> handle with .stop()
export function spring(from, to, step, o = {}) {
  const s = { x: from, to, v: o.v || 0, k: o.k || SPRING.k, c: o.c || SPRING.c, eps: o.eps || 0.001, step, done: o.done };
  s.stop = () => live.delete(s);
  if (reduced()) { step(to); o.done && o.done(); return s; }
  live.add(s);
  if (!running) { running = true; requestAnimationFrame(tick); }
  return s;
}

// A value that follows a moving target on the spring (needles, meters).
export class Follower {
  constructor(step, o = {}) { this.x = o.start ?? 0; this.v = 0; this.step = step; this.o = o; this.s = null; }
  set(target) {
    if (this.s && live.has(this.s)) { this.s.to = target; return; }
    this.s = spring(this.x, target, x => { this.x = x; this.step(x); }, { ...this.o, v: this.v });
    const s = this.s, st = s.step;
    s.step = x => { this.v = s.v; st(x); };
  }
}
