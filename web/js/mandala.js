// Swara wheel: where you dwell (glow) and how you move between swaras
// (arcs). Click a swara to move it inside or outside your boundary.
import { onNoteEvent } from './notes.js';
import { state, onSettings, settingsChanged, label, swaraCents } from './music.js';

export class Mandala {
  constructor(canvas, onCustom) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onCustom = onCustom;
    this.dwell = { you: new Float32Array(12), song: new Float32Array(12) };
    this.moves = { you: new Float32Array(144), song: new Float32Array(144) };
    this.last = { you: -1, song: -1 };
    this.showSong = false;
    onNoteEvent(ev => this.onNote(ev));
    onSettings(() => {});
    canvas.addEventListener('click', e => this.click(e));
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    setInterval(() => this.decay(), 1000);
    const loop = () => { this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(10, r.width * devicePixelRatio);
    this.canvas.height = Math.max(10, r.height * devicePixelRatio);
  }

  onNote(ev) {
    if (ev.type !== 'note') return;
    this.dwell[ev.src][ev.idx] += ev.dur;
    if (ev.prev && ev.prev.idx !== ev.idx) this.moves[ev.src][ev.prev.idx * 12 + ev.idx] += 1;
    this.last[ev.src] = ev.idx;
  }

  decay() {
    for (const s of ['you', 'song']) {
      for (let i = 0; i < 12; i++) this.dwell[s][i] *= 0.985;
      for (let i = 0; i < 144; i++) this.moves[s][i] *= 0.985;
    }
  }

  reset() {
    for (const s of ['you', 'song']) { this.dwell[s].fill(0); this.moves[s].fill(0); }
  }

  pos(i, R) {
    // place swaras by their true position in the octave, Sa at the top
    const a = (swaraCents(i) / 1200) * Math.PI * 2 - Math.PI / 2;
    return [this.cx + R * Math.cos(a), this.cy + R * Math.sin(a)];
  }

  click(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) * devicePixelRatio, y = (e.clientY - r.top) * devicePixelRatio;
    for (let i = 1; i < 12; i++) {
      const [px, py] = this.pos(i, this.R);
      if (Math.hypot(px - x, py - y) < this.R * 0.2) {
        if (state.allowed.has(i)) state.allowed.delete(i); else state.allowed.add(i);
        state.raga = 'Custom';
        if (this.onCustom) this.onCustom();
        settingsChanged();
        return;
      }
    }
  }

  draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
    this.cx = W / 2; this.cy = H / 2;
    const R = this.R = Math.min(W, H) * 0.36;

    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = dpr;
    ctx.beginPath(); ctx.arc(this.cx, this.cy, R, 0, 7); ctx.stroke();

    const srcs = this.showSong ? ['song', 'you'] : ['you'];
    for (const src of srcs) {
      const mv = this.moves[src];
      let mmax = 0.5; for (const v of mv) mmax = Math.max(mmax, v);
      for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) {
        const v = mv[a * 12 + b];
        if (v < 0.3) continue;
        const [x1, y1] = this.pos(a, R * 0.92), [x2, y2] = this.pos(b, R * 0.92);
        ctx.strokeStyle = src === 'you' ? `rgba(255,170,100,${0.15 + 0.6 * v / mmax})` : `rgba(110,180,255,${0.15 + 0.5 * v / mmax})`;
        ctx.lineWidth = (1 + 4 * v / mmax) * dpr;
        ctx.beginPath(); ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(this.cx + (x1 + x2 - 2 * this.cx) * 0.15, this.cy + (y1 + y2 - 2 * this.cy) * 0.15, x2, y2);
        ctx.stroke();
      }
    }

    const dw = this.dwell.you, ds = this.dwell.song;
    let dmax = 0.5; for (let i = 0; i < 12; i++) dmax = Math.max(dmax, dw[i], this.showSong ? ds[i] : 0);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < 12; i++) {
      const [x, y] = this.pos(i, R);
      const inside = state.allowed.has(i);
      const g = dw[i] / dmax;
      if (this.showSong && ds[i] > 0) {
        ctx.fillStyle = `rgba(110,180,255,${0.15 + 0.5 * ds[i] / dmax})`;
        ctx.beginPath(); ctx.arc(x, y, R * (0.1 + 0.14 * ds[i] / dmax), 0, 7); ctx.fill();
      }
      ctx.fillStyle = inside ? `rgba(71,209,195,${0.12 + 0.75 * g})` : `rgba(255,70,90,${0.06 + 0.7 * g})`;
      ctx.beginPath(); ctx.arc(x, y, R * (0.09 + 0.1 * g), 0, 7); ctx.fill();
      ctx.strokeStyle = inside ? 'rgba(71,209,195,0.8)' : 'rgba(255,90,100,0.35)';
      ctx.lineWidth = (this.last.you === i ? 3 : 1) * dpr;
      ctx.stroke();
      ctx.fillStyle = inside ? '#e8fffb' : 'rgba(255,160,170,0.6)';
      ctx.font = `${(i === 0 ? 14 : 12) * dpr}px system-ui`;
      ctx.fillText(label(i), x, y);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#778'; ctx.font = `${10 * dpr}px system-ui`;
    ctx.fillText('glow = where you dwell · arcs = how you move · click a swara to move your boundary', 8 * dpr, H - 8 * dpr);
  }
}
