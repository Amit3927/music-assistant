// Scrolling log-frequency spectrogram with the raga's swaras drawn across it.
import { subscribe, meta } from './bus.js';
import { cents, state, onSettings, saHz, nearest, label, swaraCents } from './music.js';

const FMIN = 40, FMAX = 12000;
const COLS = 900;   // history width in frames (~19 s)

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

export class Spectrogram {
  constructor(canvas, readout) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readout = readout;
    this.lut = lut();
    this.lanes = {};
    this.range = [60, 5000];
    this.frozen = false;
    this.showSong = false;
    this.lastF0 = { you: 0, song: 0 };
    this.mouseY = null;
    this.dirty = true;
    for (const src of ['you', 'song']) {
      const c = document.createElement('canvas');
      c.width = COLS; c.height = meta.bands;
      const x = c.getContext('2d');
      x.fillStyle = '#06060e'; x.fillRect(0, 0, COLS, meta.bands);
      this.lanes[src] = { c, x, col: x.createImageData(1, meta.bands) };
    }
    subscribe(f => this.push(f));
    onSettings(() => (this.dirty = true));
    canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); this.mouseY = (e.clientY - r.top) / r.height; });
    canvas.addEventListener('mouseleave', () => { this.mouseY = null; if (this.readout) this.readout.textContent = ''; });
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    const loop = () => { this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(10, r.width * devicePixelRatio);
    this.canvas.height = Math.max(10, r.height * devicePixelRatio);
    this.dirty = true;
  }

  push(f) {
    if (this.frozen) return;
    const lane = this.lanes[f.src];
    if (!lane) return;
    const { x, c, col } = lane;
    x.drawImage(c, -1, 0);
    const n = meta.bands;
    for (let i = 0; i < n; i++) {
      const v = f.spec[i] || 0;
      const o = (n - 1 - i) * 4;   // low frequencies at the bottom
      col.data[o] = this.lut[v * 4]; col.data[o + 1] = this.lut[v * 4 + 1]; col.data[o + 2] = this.lut[v * 4 + 2]; col.data[o + 3] = 255;
    }
    x.putImageData(col, COLS - 1, 0);
    this.lastF0[f.src] = f.f0;
    this.dirty = true;
  }

  // fraction of lane height (0 = bottom) for a frequency in the visible range
  yFrac(f) { return Math.log(f / this.range[0]) / Math.log(this.range[1] / this.range[0]); }

  draw() {
    if (!this.dirty) return;
    this.dirty = false;
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#05050b'; ctx.fillRect(0, 0, W, H);
    const lanes = this.showSong ? ['you', 'song'] : ['you'];
    const lh = H / lanes.length;
    // source rows for the visible range (rows are bands from FMIN to FMAX, top = high)
    const n = meta.bands;
    const rowOf = f => n * (1 - Math.log(f / FMIN) / Math.log(FMAX / FMIN));
    const sy0 = rowOf(this.range[1]), sy1 = rowOf(this.range[0]);
    lanes.forEach((src, li) => {
      const y0 = li * lh;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.lanes[src].c, 0, sy0, COLS, sy1 - sy0, 0, y0, W, lh);
      this.drawGrid(y0, lh, W);
      const f0 = this.lastF0[src];
      if (f0 > 0) this.drawHarmonics(f0, y0, lh, W);
      ctx.fillStyle = src === 'you' ? '#ffb070' : '#7fc8ff';
      ctx.font = `${11 * devicePixelRatio}px system-ui`;
      ctx.fillText(src === 'you' ? 'you' : 'song', 6 * devicePixelRatio, y0 + 14 * devicePixelRatio);
      if (li > 0) { ctx.fillStyle = '#222'; ctx.fillRect(0, y0, W, 2); }
    });
    if (this.mouseY != null) this.drawCursor(lh, W, H);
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

  drawCursor(lh, W, H) {
    const { ctx } = this;
    const yPix = this.mouseY * H;
    const within = 1 - ((yPix % lh) / lh);
    const f = this.range[0] * Math.pow(this.range[1] / this.range[0], within);
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, yPix); ctx.lineTo(W, yPix); ctx.stroke(); ctx.setLineDash([]);
    const n = nearest(1200 * Math.log2(f / saHz()));
    if (this.readout) this.readout.textContent = `${f.toFixed(1)} Hz  ·  ${label(n.idx, n.octave)} ${cents(n.bend)}`;
  }

  setRange(lo, hi) { this.range = [lo, hi]; this.dirty = true; }
}
