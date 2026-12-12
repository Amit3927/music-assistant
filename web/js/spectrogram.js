// Log-frequency spectrogram with the raga's swaras drawn across it.
// Keeps the last 20 minutes, so a take can be studied after playing:
// wheel = zoom in time, drag = move back and forth, double-click = live.
import { subscribe, meta, animate } from './bus.js';
import { cents, state, onSettings, saHz, nearest, label, swaraCents } from './music.js';

const FMIN = 40, FMAX = 12000;
const LIVE_COLS = 900;          // frames shown when following live (~20 s)
const MAX_FRAMES = 20 * 60 * 44;  // ~20 minutes at ~43 frames/s

function lut() {
  // dark blue -> violet -> orange -> pale yellow
  const stops = [[0, 6, 6, 14], [0.25, 40, 18, 84], [0.5, 140, 30, 110], [0.72, 236, 96, 52], [0.9, 252, 196, 90], [1, 255, 250, 220]];
  const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let j = 0;
    while (j < stops.length - 2 && v > stops[j + 1][0]) j++;
    const [a, b] = [stops[j], stops[j + 1]];
    const f = (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) out[i * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * f;
    out[i * 4 + 3] = 255;
  }
  return out;
}

const fmtT = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

// History of one source: spectrum rows, arrival times, f0 and the takes.
class History {
  constructor() { this.clear(); }
  clear() { this.rows = []; this.times = []; this.f0 = []; this.takes = []; this.base = 0; }
  get length() { return this.rows.length; }
  push(spec, f0, ms) {
    if (!this.rows.length || ms - this.times[this.times.length - 1] > 1500) this.takes.push(this.base + this.rows.length);
    this.rows.push(spec); this.times.push(ms); this.f0.push(f0);
    if (this.rows.length > MAX_FRAMES) {
      const cut = 4400;
      this.rows.splice(0, cut); this.times.splice(0, cut); this.f0.splice(0, cut);
      this.base += cut;
      this.takes = this.takes.filter(t => t >= this.base);
    }
  }
}

export class Spectrogram {
  constructor(canvas, readout, bar) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readout = readout;
    this.bar = bar || {};
    this.lut = lut();
    this.range = [60, 5000];
    this.showSong = false;
    this.hist = { you: new History(), song: new History() };
    this.follow = true;
    this.viewLen = LIVE_COLS;     // frames across the width
    this.viewEnd = 0;             // index (exclusive) of the last frame shown, when not following
    this.mouse = null;
    this.dirty = true;
    this.lastDraw = 0;
    this.img = null;
    subscribe(f => this.push(f));
    onSettings(() => (this.dirty = true));
    this.initMouse();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    animate(() => this.draw());
  }

  get frozen() { return !this.follow; }
  set frozen(v) { if (v) this.pause(); else this.goLive(); }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(10, r.width * devicePixelRatio);
    this.canvas.height = Math.max(10, r.height * devicePixelRatio);
    this.dirty = true;
  }

  push(f) {
    const h = this.hist[f.src];
    if (!h || !f.spec) return;
    h.push(f.spec.slice ? f.spec.slice() : Uint8Array.from(f.spec), f.f0, performance.now());
    if (this.follow) this.dirty = true;
    this.updateBar();
  }

  // ---- navigation ----
  total() { return this.hist.you.length; }
  end() { return this.follow ? this.total() : Math.min(this.viewEnd, this.total()); }
  pause() { if (this.follow) { this.follow = false; this.viewEnd = this.total(); } this.dirty = true; this.updateBar(); }
  goLive() { this.follow = true; this.viewLen = LIVE_COLS; this.dirty = true; this.updateBar(); }
  showLastTake() {
    const h = this.hist.you;
    if (!h.length) return;
    const start = (h.takes.length ? h.takes[h.takes.length - 1] : h.base) - h.base;
    this.follow = false;
    this.viewEnd = h.length;
    this.viewLen = Math.max(200, h.length - start + 20);
    this.dirty = true; this.updateBar();
  }
  showAll() { this.follow = false; this.viewEnd = this.total(); this.viewLen = Math.max(200, this.total()); this.dirty = true; this.updateBar(); }
  clearHistory() { this.hist.you.clear(); this.hist.song.clear(); this.goLive(); }
  zoom(factor, atFrac = 1) {
    if (this.follow && factor < 1) atFrac = 1;
    const end = this.end(), len = this.viewLen;
    const anchor = end - len * (1 - atFrac);
    const nl = Math.max(60, Math.min(Math.max(LIVE_COLS, this.total()), len * factor));
    if (!this.follow) this.viewEnd = Math.round(anchor + nl * (1 - atFrac));
    this.viewLen = nl;
    this.clampView();
  }
  pan(frames) {
    if (this.follow) this.pause();
    this.viewEnd = Math.round(this.viewEnd + frames);
    this.clampView();
    if (this.viewEnd >= this.total() && frames > 0) this.goLive();
  }
  clampView() {
    const t = this.total();
    this.viewEnd = Math.max(Math.min(this.viewLen, t), Math.min(t, this.viewEnd));
    this.dirty = true; this.updateBar();
  }

  initMouse() {
    const c = this.canvas;
    let drag = null;
    c.addEventListener('mousemove', e => {
      const r = c.getBoundingClientRect();
      this.mouse = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      if (drag) this.pan(-(e.clientX - drag.x) / r.width * this.viewLen), drag.x = e.clientX;
      this.dirty = true;
    });
    c.addEventListener('mouseleave', () => { this.mouse = null; drag = null; if (this.readout) this.readout.textContent = ''; this.dirty = true; });
    c.addEventListener('mousedown', e => { drag = { x: e.clientX }; });
    window.addEventListener('mouseup', () => (drag = null));
    c.addEventListener('dblclick', () => this.goLive());
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) this.pan((e.deltaX || e.deltaY) / r.width * this.viewLen);
      else { if (this.follow && e.deltaY < 0) this.pause(); this.zoom(Math.exp(e.deltaY * 0.0015), (e.clientX - r.left) / r.width); }
    }, { passive: false });
    const b = this.bar;
    if (b.live) b.live.onclick = () => this.goLive();
    if (b.take) b.take.onclick = () => this.showLastTake();
    if (b.all) b.all.onclick = () => this.showAll();
    if (b.clear) b.clear.onclick = () => this.clearHistory();
    if (b.scrub) b.scrub.oninput = e => { this.pause(); this.viewEnd = Math.round(+e.target.value / 1000 * this.total()); this.clampView(); };
  }

  updateBar() {
    const b = this.bar;
    if (!b.info) return;
    const now = performance.now();
    if (now - (this._barAt || 0) < 200 && this.follow) return;
    this._barAt = now;
    const h = this.hist.you, n = h.length;
    if (b.live) b.live.classList.toggle('on', this.follow);
    if (!n) { b.info.textContent = 'nothing heard yet'; return; }
    const secs = (h.times[n - 1] - h.times[0]) / 1000;
    const e = this.end(), s = Math.max(0, e - Math.round(this.viewLen));
    const span = ((h.times[Math.max(0, e - 1)] - h.times[s]) / 1000) || 0;
    b.info.textContent = this.follow ? `live · ${fmtT(secs)} kept` : `showing ${fmtT(span)} · ${fmtT((h.times[n - 1] - h.times[Math.max(0, e - 1)]) / 1000)} before the end · ${fmtT(secs)} kept`;
    if (b.scrub && document.activeElement !== b.scrub) b.scrub.value = Math.round(e / n * 1000);
  }

  // fraction of lane height (0 = bottom) for a frequency in the visible range
  yFrac(f) { return Math.log(f / this.range[0]) / Math.log(this.range[1] / this.range[0]); }

  // paint the visible frames of one source into an offscreen image
  paint(h, end, len, rowA, rowB) {
    const cols = Math.max(1, Math.min(Math.round(len), 1400));
    const rows = rowB - rowA;
    if (!this.img || this.img.width !== cols || this.img.height !== rows) {
      this.off = document.createElement('canvas');
      this.off.width = cols; this.off.height = rows;
      this.offx = this.off.getContext('2d');
      this.img = this.offx.createImageData(cols, rows);
    }
    const d = this.img.data, L = this.lut, n = meta.bands;
    const start = end - len;
    const per = len / cols;
    for (let c = 0; c < cols; c++) {
      const a = Math.floor(start + c * per), b = Math.max(a + 1, Math.floor(start + (c + 1) * per));
      for (let r = 0; r < rows; r++) {
        const band = n - 1 - (rowA + r);
        let v = 0;
        for (let i = Math.max(0, a); i < Math.min(b, h.length); i++) { const x = h.rows[i][band]; if (x > v) v = x; }
        const o = (r * cols + c) * 4;
        if (a < 0 || a >= h.length) { d[o] = 6; d[o + 1] = 6; d[o + 2] = 14; d[o + 3] = 255; continue; }
        d[o] = L[v * 4]; d[o + 1] = L[v * 4 + 1]; d[o + 2] = L[v * 4 + 2]; d[o + 3] = 255;
      }
    }
    this.offx.putImageData(this.img, 0, 0);
    return this.off;
  }

  draw() {
    if (!this.dirty) return;
    const now = performance.now();
    // a long zoomed-out view is costly to repaint; a few times a second is enough
    if (this.follow && this.viewLen > 3000 && now - this.lastDraw < 250) return;
    this.dirty = false; this.lastDraw = now;
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
    ctx.fillStyle = '#05050b'; ctx.fillRect(0, 0, W, H);
    const lanes = this.showSong ? ['you', 'song'] : ['you'];
    const lh = H / lanes.length;
    const n = meta.bands;
    const rowOf = f => n * (1 - Math.log(f / FMIN) / Math.log(FMAX / FMIN));
    const rowA = Math.max(0, Math.floor(rowOf(this.range[1]))), rowB = Math.min(n, Math.ceil(rowOf(this.range[0])));
    const end = this.end(), len = Math.round(this.viewLen);
    lanes.forEach((src, li) => {
      const y0 = li * lh;
      const h = this.hist[src];
      // the song lane lines up by arrival time with yours
      const hEnd = src === 'you' ? end : h.length - (this.hist.you.length - end);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.paint(h, hEnd, len, rowA, rowB), 0, y0, W, lh);
      this.drawGrid(y0, lh, W);
      this.drawTakes(h, hEnd, len, y0, lh, W);
      const f0 = this.follow ? h.f0[h.length - 1] : 0;
      if (f0 > 0) this.drawHarmonics(f0, y0, lh, W);
      ctx.fillStyle = src === 'you' ? '#ffb070' : '#7fc8ff';
      ctx.font = `${11 * dpr}px system-ui`;
      ctx.fillText(src === 'you' ? 'you' : 'song', 6 * dpr, y0 + 14 * dpr);
      if (li > 0) { ctx.fillStyle = '#222'; ctx.fillRect(0, y0, W, 2); }
    });
    this.drawTimeAxis(end, len, W, H);
    if (this.mouse) this.drawCursor(lh, W, H, end, len);
  }

  drawTakes(h, end, len, y0, lh, W) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (const t of h.takes) {
      const i = t - h.base;
      if (i <= end - len || i >= end || i === 0) continue;
      ctx.fillRect((i - (end - len)) / len * W, y0, 1.5 * devicePixelRatio, lh);
    }
  }

  drawTimeAxis(end, len, W, H) {
    const h = this.hist.you;
    if (!h.length) return;
    const { ctx } = this, dpr = devicePixelRatio;
    const tEnd = h.times[h.length - 1];
    const secs = len / 43;
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => secs / s <= 8) || 600;
    ctx.font = `${10 * dpr}px system-ui`; ctx.fillStyle = 'rgba(220,220,235,0.55)';
    const i0 = Math.max(0, Math.round(end - len)), i1 = Math.min(h.length - 1, end - 1);
    if (i1 <= i0) return;
    const ta = h.times[i0], tb = h.times[i1];
    for (let back = Math.ceil((tEnd - tb) / 1000 / step) * step; ; back += step) {
      const ms = tEnd - back * 1000;
      if (ms < ta) break;
      // find the column for this time
      const frac = (ms - ta) / Math.max(1, tb - ta);
      const x = (i0 - (end - len) + frac * (i1 - i0)) / len * W;
      ctx.fillRect(x, H - 5 * dpr, 1, 5 * dpr);
      ctx.fillText(back === 0 ? 'now' : '−' + fmtT(back), x + 3 * dpr, H - 4 * dpr);
    }
  }

  drawGrid(y0, lh, W) {
    const { ctx } = this;
    const sa = saHz();
    ctx.font = `${10 * devicePixelRatio}px system-ui`;
    for (let oct = -4; oct <= 6; oct++) {
      for (let i = 0; i < 12; i++) {
        const f = sa * Math.pow(2, oct + swaraCents(i) / 1200);
        if (f < this.range[0] || f > this.range[1]) continue;
        const y = y0 + lh * (1 - this.yFrac(f));
        const inside = state.allowed.has(i);
        if (i === 0) { ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1.5 * devicePixelRatio; }
        else if (inside) { ctx.strokeStyle = 'rgba(71,209,195,0.16)'; ctx.lineWidth = 1 * devicePixelRatio; }
        else { ctx.strokeStyle = 'rgba(255,70,90,0.07)'; ctx.lineWidth = 1 * devicePixelRatio; }
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        if (inside && lh > 120 * devicePixelRatio && (i === 0 || this.range[1] / this.range[0] < 40)) {
          ctx.fillStyle = i === 0 ? 'rgba(255,255,255,0.7)' : 'rgba(71,209,195,0.6)';
          ctx.fillText(label(i, oct), W - 34 * devicePixelRatio, y - 2);
        }
      }
    }
  }

  drawHarmonics(f0, y0, lh, W) {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2 * devicePixelRatio;
    for (let k = 1; k <= 16; k++) {
      const f = f0 * k;
      if (f > this.range[1]) break;
      if (f < this.range[0]) continue;
      const y = y0 + lh * (1 - this.yFrac(f));
      const len = (k === 1 ? 18 : 9) * devicePixelRatio;
      ctx.beginPath(); ctx.moveTo(W - len, y); ctx.lineTo(W, y); ctx.stroke();
    }
  }

  drawCursor(lh, W, H, end, len) {
    const { ctx } = this;
    const yPix = this.mouse.y * H, xPix = this.mouse.x * W;
    const within = 1 - ((yPix % lh) / lh);
    const f = this.range[0] * Math.pow(this.range[1] / this.range[0], within);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, yPix); ctx.lineTo(W, yPix); ctx.moveTo(xPix, 0); ctx.lineTo(xPix, H); ctx.stroke(); ctx.setLineDash([]);
    const n = nearest(1200 * Math.log2(f / saHz()));
    const h = this.hist.you;
    const i = Math.floor(end - len + this.mouse.x * len);
    let when = '', played = '';
    if (i >= 0 && i < h.length) {
      when = ` · ${fmtT((h.times[h.length - 1] - h.times[i]) / 1000)} ago`;
      const f0 = h.f0[i];
      if (f0 > 0) { const p = nearest(1200 * Math.log2(f0 / saHz())); played = ` · playing ${label(p.idx, p.octave)} ${cents(p.bend)}`; }
    }
    if (this.readout) this.readout.textContent = `${f.toFixed(1)} Hz ${label(n.idx, n.octave)} ${cents(n.bend)}${when}${played}`;
  }

  setRange(lo, hi) { this.range = [lo, hi]; this.dirty = true; }
}
