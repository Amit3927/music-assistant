// Raga map: your pitch as a trail across the swara lanes, with the raga's
// boundaries. Green lanes are inside the raga, red lanes are outside.
import { subscribe, animate } from './bus.js';
import { Follower } from './spring.js';
import { cents, state, onSettings, centsFromSa, nearest, label, swaraCents, SWARA_LONG } from './music.js';

const SPAN_MS = 20000;
// fixed pitch windows (cents from Sa), so the lanes never move under you
export const RANGES = { low: [-1700, 700], mid: [-500, 1900], high: [700, 3100], wide: [-1250, 3150] };

export class RagaTrail {
  constructor(canvas, nowEls) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.now = nowEls;
    this.pts = [];
    this.view = localStorage.getItem('trail.view') || 'mid';
    if (!RANGES[this.view]) this.view = 'mid';
    this.last = null;           // {c, ts} latest pitch, for the you-are-here marker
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
      if (f.src === (this.focus || 'you')) { this.updateNow(f, c); this.last = { c, ts }; }
    } else {
      this.pts.push({ ts, c: null, src: f.src });
      if (f.src === (this.focus || 'you') && f.rms < -60) this.updateNow(null);
    }
    while (this.pts.length && this.pts[0].ts < ts - SPAN_MS - 500) this.pts.shift();
  }

  setView(v) { if (RANGES[v]) { this.view = v; localStorage.setItem('trail.view', v); } }

  updateNow(f, c) {
    const el = this.now;
    if (!el) return;
    if (!f) { el.swara.textContent = '·'; el.detail.textContent = ''; el.needle.style.opacity = 0.2; return; }
    const n = nearest(c);
    el.swara.textContent = label(n.idx, n.octave);
    el.swara.className = 'now-swara ' + (n.inRaga ? 'in' : 'out');
    el.detail.textContent = `${state.names === 'swara' ? SWARA_LONG[n.idx] : SWARA_LONG[n.idx] + ' (' + label(n.idx, n.octave) + ')'} · ${f.f0.toFixed(1)} Hz · ${cents(n.bend)} from ${state.reference}`;
    const x = Math.max(-50, Math.min(50, n.bend));
    (this.needleF ||= new Follower(v => (el.needle.style.left = `${50 + v}%`), { k: 300, c: 26, eps: 0.05 })).set(x);
    el.needle.style.opacity = 1;
    el.needle.style.background = Math.abs(n.bend) <= state.tolerance ? '#47d1c3' : '#ffb347';
  }

  draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
    const tnow = this.frozen ? this.frozenAt : performance.now();
    if (!this.frozen) this.frozenAt = tnow;
    const [lo, hi] = RANGES[this.view];
    const L = 58 * dpr, R = W - 92 * dpr;          // plot area between the name column and the you-are-here column
    const yOf = c => H - (c - lo) / (hi - lo) * H;
    const xOf = ts => R - (tnow - ts) / SPAN_MS * (R - L);
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);

    // ---- lanes: each swara owns the space halfway to its neighbours ----
    const pos = [];
    for (let oct = Math.floor(lo / 1200) - 1; oct <= Math.ceil(hi / 1200); oct++)
      for (let i = 0; i < 12; i++) pos.push({ c: oct * 1200 + swaraCents(i), i, oct });
    pos.sort((a, b) => a.c - b.c);
    const tolPx = state.tolerance / (hi - lo) * H;
    const lanes = [];
    for (let k = 1; k < pos.length - 1; k++) {
      const p = pos[k];
      if (p.c < lo - 60 || p.c > hi + 60) continue;
      const y0 = yOf((p.c + pos[k + 1].c) / 2), y1 = yOf((p.c + pos[k - 1].c) / 2);
      lanes.push({ ...p, y: yOf(p.c), y0, y1, inside: state.allowed.has(p.i) });
    }
    if (!this.hatch) {
      const c = document.createElement('canvas'); c.width = c.height = 10;
      const x = c.getContext('2d'); x.strokeStyle = 'rgba(255,70,90,0.22)'; x.lineWidth = 1.5;
      x.beginPath(); x.moveTo(0, 10); x.lineTo(10, 0); x.moveTo(-2, 2); x.lineTo(2, -2); x.moveTo(8, 12); x.lineTo(12, 8); x.stroke();
      this.hatch = ctx.createPattern(c, 'repeat');
    }
    const big = (lanes[0] ? Math.abs(lanes[0].y1 - lanes[0].y0) : 20) > 15 * dpr;
    for (const ln of lanes) {
      const h = ln.y1 - ln.y0;
      if (ln.inside) {
        ctx.fillStyle = ln.i === 0 ? '#1d1d2c' : '#0c2522';
        ctx.fillRect(0, ln.y0, R, h);
        ctx.fillStyle = ln.i === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(71,209,195,0.22)';
        ctx.fillRect(L, ln.y - tolPx, R - L, tolPx * 2);          // the "on it" strip
        ctx.fillStyle = ln.i === 0 ? '#ffffff' : '#7fe3d8';
        ctx.fillRect(L, ln.y - 0.5 * dpr, R - L, 1 * dpr);
      } else {
        ctx.fillStyle = '#140a0e'; ctx.fillRect(0, ln.y0, R, h);
        ctx.fillStyle = this.hatch; ctx.fillRect(L, ln.y0, R - L, h);
      }
      ctx.fillStyle = '#05050a'; ctx.fillRect(0, ln.y0, R, 1 * dpr);   // crisp edge between lanes
      const fs = Math.max(9, Math.min(14, h / dpr * 0.7));
      if (ln.inside || big) {
        ctx.font = `${ln.inside ? 600 : 400} ${fs * dpr}px system-ui`;
        ctx.fillStyle = ln.inside ? (ln.i === 0 ? '#fff' : '#9ff0e6') : 'rgba(255,120,135,0.6)';
        ctx.fillText((ln.inside ? '' : '✕ ') + label(ln.i, ln.oct), 6 * dpr, ln.y + fs * 0.35 * dpr);
      }
    }
    ctx.fillStyle = '#1c1c2c'; ctx.fillRect(L - 1 * dpr, 0, 1 * dpr, H);

    // ---- lanes you are hitting blink (outside ones flash red: a wall) ----
    for (const [key, v] of this.flash) {
      if (v < 0.03) { this.flash.delete(key); continue; }
      const [oct, i] = key.split(':').map(Number);
      const ln = lanes.find(l => l.i === i && l.oct === oct);
      if (ln) {
        ctx.fillStyle = ln.inside ? `rgba(71,209,195,${0.28 * v})` : `rgba(255,60,85,${0.55 * v})`;
        ctx.fillRect(L, ln.y0, R - L, ln.y1 - ln.y0);
      }
      if (!this.frozen) this.flash.set(key, v * 0.92);
    }

    // ---- held notes become blocks on their lane ----
    ctx.save(); ctx.beginPath(); ctx.rect(L, 0, R - L, H); ctx.clip();
    for (const src of ['song', 'you']) {
      let run = null;
      const flush = () => {
        if (!run || run.x1 - run.x0 < 2 * dpr) { run = null; return; }
        const y = yOf(run.oct * 1200 + swaraCents(run.idx));
        const hh = Math.max(tolPx * 1.6, 8 * dpr);
        ctx.fillStyle = run.inRaga ? (src === 'you' ? '#2fbfb0' : '#5aa0ee') : '#ff4d63';
        ctx.globalAlpha = Math.max(0.45, Math.min(0.95, (run.rms + 60) / 45));
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(run.x0, y - hh / 2, run.x1 - run.x0, hh, 3 * dpr) : ctx.rect(run.x0, y - hh / 2, run.x1 - run.x0, hh); ctx.fill();
        ctx.globalAlpha = 1;
        run = null;
      };
      for (const p of this.pts) {
        if (p.src !== src) continue;
        if (p.c == null) { flush(); continue; }
        const x = xOf(p.ts);
        const n = nearest(p.c);
        if (Math.abs(n.bend) > Math.max(state.tolerance, 30)) { flush(); continue; }
        if (run && run.idx === n.idx && run.oct === n.octave && p.ts - run.ts < 120) { run.x1 = x; run.ts = p.ts; run.rms = Math.max(run.rms, p.rms); }
        else { flush(); run = { idx: n.idx, oct: n.octave, inRaga: n.inRaga, x0: x, x1: x, ts: p.ts, rms: p.rms }; }
      }
      flush();
    }
    // the exact pitch as a thin line on top, so bends and slides show
    for (const src of ['song', 'you']) {
      let prev = null;
      ctx.strokeStyle = src === 'you' ? 'rgba(255,236,210,0.85)' : 'rgba(170,200,255,0.6)';
      ctx.lineWidth = 1.5 * dpr;
      for (const p of this.pts) {
        if (p.src !== src) continue;
        if (p.c == null) { prev = null; continue; }
        const x = xOf(p.ts), y = yOf(p.c);
        if (prev && p.ts - prev.ts < 120 && Math.abs(p.c - prev.c) < 400) { ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(x, y); ctx.stroke(); }
        prev = { ...p, x, y };
      }
    }
    ctx.restore();

    // ---- you are here ----
    ctx.fillStyle = '#0b0b14'; ctx.fillRect(R, 0, W - R, H);
    ctx.fillStyle = '#1c1c2c'; ctx.fillRect(R, 0, 1 * dpr, H);
    ctx.fillStyle = '#556'; ctx.font = `${10 * dpr}px system-ui`; ctx.fillText('you are here', R + 8 * dpr, 12 * dpr);
    const last = this.last;
    if (last && tnow - last.ts < 600) {
      const n = nearest(last.c);
      const on = Math.abs(n.bend) <= state.tolerance;
      const col = !n.inRaga ? '#ff4d63' : on ? '#47d1c3' : '#ffb347';
      const txt = `${label(n.idx, n.octave)} ${n.bend >= 0 ? '+' : '−'}${Math.abs(Math.round(n.bend))}¢`;
      ctx.font = `600 ${13 * dpr}px system-ui`;
      if (last.c < lo || last.c > hi) {
        const up = last.c > hi, y = up ? 30 * dpr : H - 14 * dpr;
        ctx.fillStyle = col; ctx.fillText(`${up ? '▲' : '▼'} ${txt}`, R + 8 * dpr, y);
        ctx.font = `${10 * dpr}px system-ui`; ctx.fillStyle = '#aab';
        ctx.fillText(up ? 'above: try "high"' : 'below: try "low"', R + 8 * dpr, y + (up ? 14 : -16) * dpr);
      } else {
        const y = yOf(last.c);
        ctx.strokeStyle = col; ctx.lineWidth = 1 * dpr; ctx.setLineDash([3 * dpr, 4 * dpr]);
        ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(R, y); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.moveTo(R + 2 * dpr, y); ctx.lineTo(R + 12 * dpr, y - 8 * dpr); ctx.lineTo(R + 12 * dpr, y + 8 * dpr); ctx.fill();
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(R + 12 * dpr, y - 11 * dpr, W - R - 16 * dpr, 22 * dpr, 6 * dpr) : ctx.rect(R + 12 * dpr, y - 11 * dpr, W - R - 16 * dpr, 22 * dpr); ctx.fill();
        ctx.fillStyle = '#081010'; ctx.fillText(txt, R + 18 * dpr, y + 5 * dpr);
      }
    }
  }
}
