// Raga map: your pitch as a trail across the swara lanes, with the raga's
// boundaries. Green lanes are inside the raga, red lanes are outside.
import { subscribe, animate } from './bus.js';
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
    this.flash = new Map();     // lane "octave:idx" -> brightness, blinks when you hit it
    subscribe(f => this.push(f));
    onSettings(() => {});
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    animate(() => this.draw());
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
      if (f.src === 'you') {
        const n = nearest(c);
        if (Math.abs(n.bend) <= Math.max(state.tolerance, 30)) this.flash.set(n.octave + ':' + n.idx, Math.min(1, 0.5 + (f.rms + 60) / 40));
      }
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

    // lanes you are hitting blink
    for (const [key, v] of this.flash) {
      if (v < 0.03) { this.flash.delete(key); continue; }
      const [oct, i] = key.split(':').map(Number);
      const y = yOf(oct * 1200 + swaraCents(i));
      const inside = state.allowed.has(i);
      const band = Math.max(tolPx, 5 * dpr);
      ctx.fillStyle = inside ? `rgba(71,209,195,${0.22 * v})` : `rgba(255,77,99,${0.3 * v})`;
      ctx.fillRect(0, y - band, W, band * 2);
      const g = ctx.createRadialGradient(W - 10 * dpr, y, 0, W - 10 * dpr, y, 26 * dpr);
      g.addColorStop(0, inside ? `rgba(160,255,240,${v})` : `rgba(255,150,160,${v})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(W - 40 * dpr, y - 26 * dpr, 40 * dpr, 52 * dpr);
      ctx.fillStyle = inside ? `rgba(220,255,250,${0.4 + 0.6 * v})` : `rgba(255,200,205,${0.4 + 0.6 * v})`;
      ctx.font = `bold ${13 * dpr}px system-ui`;
      ctx.fillText(label(i, oct), 6 * dpr, y + 4 * dpr);
      ctx.font = `${11 * dpr}px system-ui`;
      if (!this.frozen) this.flash.set(key, v * 0.93);
    }

    // held notes become blocks on their lane
    for (const src of ['song', 'you']) {
      let run = null;
      const flush = () => {
        if (!run || run.x1 - run.x0 < 2 * dpr) { run = null; return; }
        const y = yOf(run.oct * 1200 + swaraCents(run.idx));
        const hh = Math.max(tolPx * 1.6, 6 * dpr);
        const a = Math.max(0.25, Math.min(0.75, (run.rms + 60) / 50));
        ctx.fillStyle = run.inRaga ? (src === 'you' ? `rgba(71,209,195,${a})` : `rgba(111,182,255,${a})`) : `rgba(255,77,99,${a})`;
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(run.x0, y - hh / 2, run.x1 - run.x0, hh, 3 * dpr) : ctx.rect(run.x0, y - hh / 2, run.x1 - run.x0, hh); ctx.fill();
        run = null;
      };
      for (const p of this.pts) {
        if (p.src !== src) continue;
        const x = W - (tnow - p.ts) / SPAN_MS * W;
        if (p.c == null) { flush(); continue; }
        const n = nearest(p.c);
        if (Math.abs(n.bend) > Math.max(state.tolerance, 30)) { flush(); continue; }
        if (run && run.idx === n.idx && run.oct === n.octave && p.ts - run.ts < 120) { run.x1 = x; run.ts = p.ts; run.rms = Math.max(run.rms, p.rms); }
        else { flush(); run = { idx: n.idx, oct: n.octave, inRaga: n.inRaga, x0: x, x1: x, ts: p.ts, rms: p.rms }; }
      }
      flush();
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
