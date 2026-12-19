// Raga map as a fretboard: your guitar neck with every place the raga's
// notes can be played lit and named, the off-limits ones dark with a cross,
// and the note you play now glowing wherever it sits on the neck. Beside it
// the raga's notes as a fixed ladder, and under it your last few notes with
// the step between them. Nothing moves except the glow.
import { animate, subscribe } from './bus.js';
import { state, onSettings, label, nearest, centsFromSa } from './music.js';

export const TUNINGS = {
  'standard E A D G B E': [40, 45, 50, 55, 59, 64],
  'drop D': [38, 45, 50, 55, 59, 64],
  'DADGAD': [38, 45, 50, 55, 57, 62],
  'open D': [38, 45, 50, 54, 57, 62],
  'open G': [38, 43, 50, 55, 59, 62],
  'half step down': [39, 44, 49, 54, 58, 63],
};
const FRETS = 15;

export class Fretboard {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tuning = localStorage.getItem('fret.tuning') || 'standard E A D G B E';
    if (!TUNINGS[this.tuning]) this.tuning = 'standard E A D G B E';
    this.now = null;          // {midi (float), loud, at}
    this.recent = [];         // last notes: {midi, idx, oct}
    this.cur = null;
    subscribe(f => this.push(f));
    onSettings(() => (this.dirty = true));
    new ResizeObserver(() => (this.dirty = true)).observe(canvas);
    new ResizeObserver(() => { this.dirty = true; }).observe(canvas);
    animate(() => this.draw(), canvas);
  }

  setTuning(name) { if (TUNINGS[name]) { this.tuning = name; localStorage.setItem('fret.tuning', name); this.dirty = true; } }

  push(f) {
    // your playing first; a playing song when you're quiet
    if (f.src !== 'you' && this.now && this.now.src === 'you' && performance.now() - this.now.at < 1000) return;
    if (f.f0 > 0 && f.conf > 0.8 && f.rms > -60) {
      const midi = 69 + 12 * Math.log2(f.f0 / 440);
      this.now = { midi, loud: Math.max(0, Math.min(1, (f.rms + 60) / 45)), at: performance.now(), src: f.src, f0: f.f0 };
      const mi = Math.round(midi);
      if (!this.cur || this.cur.mi !== mi) this.cur = { mi, n: 0 };
      if (++this.cur.n === 4) {      // held for a few frames: count it as a note
        const last = this.recent[this.recent.length - 1];
        if (!last || last.mi !== mi) { this.recent.push({ mi }); if (this.recent.length > 12) this.recent.shift(); }
      }
    }
    this.dirty = true;
  }

  saMidi() { return 12 * (state.saOctave + 1) + state.saPc; }
  swara(mi) {
    const rel = mi - this.saMidi();
    const idx = ((rel % 12) + 12) % 12;
    return { idx, oct: Math.floor(rel / 12), inRaga: state.allowed.has(idx) };
  }

  draw() {
    const fresh = this.now && performance.now() - this.now.at < 300;
    if (!this.dirty && !fresh && !this.wasFresh) return;
    this.wasFresh = fresh;
    this.dirty = false;
    const c = this.canvas;
    if (!c.getClientRects().length) return;
    const r = c.getBoundingClientRect();
    const W = Math.max(10, Math.round(r.width * devicePixelRatio)), H = Math.max(10, Math.round(r.height * devicePixelRatio));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = this.ctx, d = devicePixelRatio;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    const w = r.width, h = r.height;
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, w, h);

    const ladderW = Math.min(150, w * 0.2);
    const nx0 = 62, nx1 = w - ladderW - 16, ny0 = 26, ny1 = h - 64;
    const open = TUNINGS[this.tuning];
    const fx = n => nx0 + (1 - Math.pow(2, -n / 12)) / (1 - Math.pow(2, -FRETS / 12)) * (nx1 - nx0);
    const sy = s => ny0 + (5 - s) / 5 * (ny1 - ny0);    // string 0 = low E at the bottom, like looking down at the neck
    // neck
    ctx.fillStyle = '#15121c'; ctx.fillRect(fx(0), ny0 - 12, nx1 - fx(0), ny1 - ny0 + 24);
    for (const n of [3, 5, 7, 9, 15]) { ctx.fillStyle = '#2a2436'; ctx.beginPath(); ctx.arc((fx(n - 1) + fx(n)) / 2, (ny0 + ny1) / 2, 5, 0, 7); ctx.fill(); }
    for (const yy of [ny0 + (ny1 - ny0) * 0.3, ny0 + (ny1 - ny0) * 0.7]) { ctx.fillStyle = '#2a2436'; ctx.beginPath(); ctx.arc((fx(11) + fx(12)) / 2, yy, 5, 0, 7); ctx.fill(); }
    for (let n = 0; n <= FRETS; n++) {
      ctx.fillStyle = n === 0 ? '#d8d0bf' : '#5a5466';
      ctx.fillRect(fx(n) - (n === 0 ? 2 : 0.75), ny0 - 12, n === 0 ? 4 : 1.5, ny1 - ny0 + 24);
      ctx.fillStyle = '#6a6a84'; ctx.font = '10px system-ui'; ctx.textAlign = 'center';
      if (n) ctx.fillText(String(n), (fx(n - 1) + fx(n)) / 2, ny1 + 26);
    }
    for (let s = 0; s < 6; s++) {
      ctx.fillStyle = '#8a8496'; ctx.fillRect(fx(0), sy(s) - (0.5 + (5 - s) * 0.2), nx1 - fx(0), 1 + (5 - s) * 0.4);
      ctx.fillStyle = '#9a9ab4'; ctx.font = '11px system-ui'; ctx.textAlign = 'right';
      ctx.fillText(nameOf(open[s]), nx0 - 32, sy(s) + 4);
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const nowMi = fresh ? Math.round(this.now.midi) : null;
    const rad = Math.min(11, (ny1 - ny0) / 12);
    for (let s = 0; s < 6; s++) for (let n = 0; n <= FRETS; n++) {
      const mi = open[s] + n;
      const sw = this.swara(mi);
      const x = n === 0 ? fx(0) - 14 : (fx(n - 1) + fx(n)) / 2, y = sy(s);
      const isNow = mi === nowMi;
      if (isNow) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.6);
        g.addColorStop(0, sw.inRaga ? 'rgba(255,230,150,0.95)' : 'rgba(255,90,110,0.95)'); g.addColorStop(1, 'rgba(255,200,120,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 2.6, 0, 7); ctx.fill();
      }
      if (sw.inRaga) {
        ctx.fillStyle = sw.idx === 0 ? '#f4f4ff' : isNow ? '#ffe7a0' : '#1f6b63';
        ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
        if (sw.idx === 0) { ctx.strokeStyle = '#47d1c3'; ctx.lineWidth = 2; ctx.stroke(); }
        ctx.fillStyle = sw.idx === 0 || isNow ? '#111' : '#dffaf6';
        ctx.font = `${sw.idx === 0 ? 600 : 500} ${Math.max(8, rad * 0.95)}px system-ui`;
        ctx.fillText(label(sw.idx, sw.oct), x, y + 0.5);
      } else {
        ctx.strokeStyle = isNow ? '#ff5d73' : '#ff465a55'; ctx.lineWidth = 1.2;
        const k = rad * 0.35;
        ctx.beginPath(); ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); ctx.stroke();
      }
    }
    // what you play now: swara, how far off, in words
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '11px system-ui'; ctx.fillStyle = '#7d7d96';
    ctx.fillText(`${state.raga} · ${this.tuning} · green = in the raga, ✕ = outside it, glow = what you play now`, nx0, 14);
    if (fresh) {
      const n = nearest(centsFromSa(this.now.f0));
      const b = Math.round(n.bend);
      ctx.font = '600 13px system-ui'; ctx.fillStyle = n.inRaga ? '#7fe3d8' : '#ff8a98';
      ctx.textAlign = 'right';
      ctx.fillText(`${label(n.idx, n.octave)} ${b > 0 ? '+' : b < 0 ? '−' : '±'}${Math.abs(b)}¢`, nx1, 14);
      ctx.textAlign = 'left';
    }
    // your last notes, with the step between
    let x = nx0;
    ctx.font = '12px system-ui';
    ctx.fillStyle = '#7d7d96'; ctx.fillText('last notes', x, h - 12); x += 64;
    let prev = null;
    for (const r0 of this.recent.slice(-10)) {
      const sw = this.swara(r0.mi);
      if (prev != null) {
        const st = r0.mi - prev;
        ctx.fillStyle = st > 0 ? '#9be564' : '#ff9a52'; ctx.font = '10px system-ui';
        const t = (st > 0 ? '↑' : '↓') + Math.abs(st); ctx.fillText(t, x, h - 12); x += ctx.measureText(t).width + 4;
      }
      ctx.font = '600 13px system-ui'; ctx.fillStyle = sw.inRaga ? '#dffaf6' : '#ff8a98';
      const t = label(sw.idx, sw.oct); ctx.fillText(t, x, h - 12); x += ctx.measureText(t).width + 6;
      prev = r0.mi;
      if (x > nx1) break;
    }
    // the raga as a ladder: Sa at the bottom to Sa above
    const lx = w - ladderW, ly0 = 26, ly1 = h - 14;
    const steps = [...state.allowed].sort((a, b) => a - b);
    const all = [...steps, 12];
    ctx.fillStyle = '#7d7d96'; ctx.font = '10px system-ui'; ctx.fillText('the raga, low to high', lx, 14);
    const nowSw = fresh ? this.swara(nowMi) : null;
    const rowH = (ly1 - ly0) / all.length;
    all.forEach((i, k) => {
      const y = ly1 - (k + 1) * rowH;
      const idx = i % 12, on = nowSw && nowSw.idx === idx && nowSw.inRaga;
      ctx.fillStyle = on ? '#ffe7a0' : idx === 0 ? '#2a2a40' : '#123c38';
      ctx.fillRect(lx, y + 2, ladderW - 8, rowH - 4);
      ctx.fillStyle = on ? '#111' : '#dffaf6'; ctx.font = `${idx === 0 ? 600 : 500} ${Math.min(14, rowH * 0.55)}px system-ui`;
      ctx.textBaseline = 'middle';
      ctx.fillText(label(idx, i === 12 ? 1 : 0), lx + 8, y + rowH / 2);
      if (k > 0) { ctx.fillStyle = '#7d7d96'; ctx.font = '9px system-ui'; ctx.textAlign = 'right'; ctx.fillText(`+${i - all[k - 1]}`, lx + ladderW - 12, y + rowH / 2); ctx.textAlign = 'left'; }
      ctx.textBaseline = 'alphabetic';
    });
    if (nowSw && !nowSw.inRaga) { ctx.fillStyle = '#ff8a98'; ctx.font = '11px system-ui'; ctx.fillText(`${label(nowSw.idx, 0)} is outside the raga`, lx, ly1 + 10); }
  }
}

const WEST = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function nameOf(mi) { return WEST[mi % 12]; }
