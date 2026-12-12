// Raga map: your pitch as a trail across the swara lanes, with the raga's
// boundaries. Green lanes are inside the raga, red lanes are outside.
import { subscribe } from './bus.js';
import { cents, state, onSettings, centsFromSa, nearest, label, swaraCents, SWARA_LONG } from './music.js';

const SPAN_MS = 12000;

export class RagaTrail {
  constructor(canvas, nowEls) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.now = nowEls;
    this.pts = [];
    this.range = [-500, 1900];
    this.frozen = false;
    subscribe(f => this.push(f));
    onSettings(() => {});
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    const loop = () => { this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(10, r.width * devicePixelRatio);
    this.canvas.height = Math.max(10, r.height * devicePixelRatio);
  }

  push(f) {
    if (this.frozen) return;
    const ts = performance.now();
    if (f.f0 > 0 && f.conf > 0.75) {
      const c = centsFromSa(f.f0);
      this.pts.push({ ts, c, rms: f.rms, src: f.src });
      if (f.src === (this.focus || 'you')) this.updateNow(f, c);
    } else {
      this.pts.push({ ts, c: null, src: f.src });
      if (f.src === (this.focus || 'you') && f.rms < -60) this.updateNow(null);
    }
    while (this.pts.length && this.pts[0].ts < ts - SPAN_MS - 500) this.pts.shift();
  }

  updateNow(f, c) {
    const el = this.now;
    if (!el) return;
    if (!f) { el.swara.textContent = '·'; el.detail.textContent = ''; el.needle.style.opacity = 0.2; return; }
    const n = nearest(c);
    el.swara.textContent = label(n.idx, n.octave);
    el.swara.className = 'now-swara ' + (n.inRaga ? 'in' : 'out');
    el.detail.textContent = `${state.names === 'swara' ? SWARA_LONG[n.idx] : SWARA_LONG[n.idx] + ' (' + label(n.idx, n.octave) + ')'} · ${f.f0.toFixed(1)} Hz · ${cents(n.bend)} from ${state.reference}`;
    const x = Math.max(-50, Math.min(50, n.bend));
    el.needle.style.left = `${50 + x}%`;
    el.needle.style.opacity = 1;
    el.needle.style.background = Math.abs(n.bend) <= state.tolerance ? '#47d1c3' : '#ffb347';
  }

  draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
    const tnow = this.frozen ? this.frozenAt : performance.now();
    if (!this.frozen) this.frozenAt = tnow;

    // follow the playing range gently
    const recent = this.pts.filter(p => p.c != null && p.ts > tnow - SPAN_MS);
    if (recent.length > 5) {
      const cs = recent.map(p => p.c).sort((a, b) => a - b);
      let lo = cs[Math.floor(cs.length * 0.03)] - 250, hi = cs[Math.floor(cs.length * 0.97)] + 250;
      if (hi - lo < 1500) { const m = (hi + lo) / 2; lo = m - 750; hi = m + 750; }
      this.range[0] += (lo - this.range[0]) * 0.03;
      this.range[1] += (hi - this.range[1]) * 0.03;
    }
    const [lo, hi] = this.range;
    const yOf = c => H - (c - lo) / (hi - lo) * H;
    const tolPx = state.tolerance / (hi - lo) * H;

    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
    ctx.font = `${11 * dpr}px system-ui`;
    for (let oct = Math.floor(lo / 1200) - 1; oct <= Math.ceil(hi / 1200); oct++) {
      for (let i = 0; i < 12; i++) {
        const c = oct * 1200 + swaraCents(i);
        if (c < lo - 100 || c > hi + 100) continue;
        const y = yOf(c);
        const inside = state.allowed.has(i);
        if (inside) {
          ctx.fillStyle = i === 0 ? 'rgba(255,255,255,0.10)' : 'rgba(71,209,195,0.10)';
          ctx.fillRect(0, y - tolPx, W, tolPx * 2);
          ctx.strokeStyle = i === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(71,209,195,0.45)';
          ctx.lineWidth = (i === 0 ? 1.5 : 1) * dpr;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
          ctx.fillStyle = i === 0 ? '#fff' : '#7fe3d8';
          ctx.fillText(label(i, oct), 6 * dpr, y + 4 * dpr);
        } else {
          ctx.fillStyle = 'rgba(255,60,80,0.07)';
          ctx.fillRect(0, y - tolPx, W, tolPx * 2);
          if (100 / (hi - lo) * H > 22 * dpr) {   // room for out-of-raga names too
            ctx.fillStyle = 'rgba(255,110,120,0.4)';
            ctx.fillText(label(i, oct), 30 * dpr, y + 4 * dpr);
          }
        }
      }
    }

    // trails
    for (const src of ['song', 'you']) {
      let prev = null;
      for (const p of this.pts) {
        if (p.src !== src) continue;
        if (p.c == null) { prev = null; continue; }
        const x = W - (tnow - p.ts) / SPAN_MS * W;
        const y = yOf(p.c);
        if (prev && p.ts - prev.ts < 120 && Math.abs(p.c - prev.c) < 400) {
          const n = nearest(p.c);
          let col;
          if (Math.abs(n.bend) <= state.tolerance) col = n.inRaga ? (src === 'you' ? '#47d1c3' : '#6fb6ff') : '#ff4d63';
          else col = src === 'you' ? 'rgba(255,230,200,0.75)' : 'rgba(170,200,255,0.6)';
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1.5, Math.min(6, (p.rms + 60) / 6)) * dpr;
          ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke();
        }
        prev = { ...p, x, y };
      }
    }
  }
}
