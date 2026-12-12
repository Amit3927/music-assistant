// Overtone ladder: the strength of each harmonic of the note you're holding,
// which swara it lands on, and how far the string pulls it from k × f0.
import { subscribe } from './bus.js';
import { state, centsFromSa, nearest, label, harmonicInterval } from './music.js';

const N = 16;

export class Overtones {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.data = {
      you: { amp: new Float32Array(N).fill(-100), cents: new Float32Array(N), f0: 0, age: 999 },
      song: { amp: new Float32Array(N).fill(-100), cents: new Float32Array(N), f0: 0, age: 999 },
    };
    this.frozen = false;
    this.showSong = false;
    subscribe(f => this.push(f));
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
    const d = this.data[f.src];
    if (!d) return;
    if (f.f0 > 0 && f.ot && f.ot.length) {
      const ref = f.ot[0][1];
      const seen = new Set();
      for (const [k, db, c] of f.ot) {
        seen.add(k);
        const rel = db - ref;
        d.amp[k - 1] += (rel - d.amp[k - 1]) * 0.35;
        d.cents[k - 1] += (c - d.cents[k - 1]) * 0.35;
      }
      for (let k = 1; k <= N; k++) if (!seen.has(k)) d.amp[k - 1] += (-100 - d.amp[k - 1]) * 0.2;
      d.f0 += (f.f0 - d.f0) * (Math.abs(f.f0 - d.f0) > d.f0 * 0.03 ? 1 : 0.3);
      d.age = 0;
    } else {
      d.age += 1;
    }
  }

  draw() {
    const { ctx, canvas } = this;
    const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
    const top = 22 * dpr, bottom = H - 46 * dpr;
    const colW = W / N;
    const yOf = db => top + (bottom - top) * Math.min(1, Math.max(0, -db / 60));  // 0 dB (= fundamental) .. -60 dB
    ctx.font = `${10 * dpr}px system-ui`;
    ctx.textAlign = 'center';

    // dB guide lines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let db = 0; db >= -60; db -= 12) { const y = yOf(db); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    const srcs = this.showSong ? ['you', 'song'] : ['you'];
    const main = this.data.you.age < 40 || !this.showSong ? this.data.you : this.data.song;
    const baseNote = main.f0 > 0 ? nearest(centsFromSa(main.f0)) : null;

    for (let k = 1; k <= N; k++) {
      const x0 = (k - 1) * colW;
      srcs.forEach((src, si) => {
        const d = this.data[src];
        const fade = Math.max(0, 1 - d.age / 90);
        if (fade <= 0) return;
        const bw = colW * (srcs.length === 1 ? 0.6 : 0.36);
        const bx = x0 + colW * 0.2 + si * colW * 0.38;
        const y = yOf(d.amp[k - 1]);
        ctx.globalAlpha = fade;
        ctx.fillStyle = src === 'you' ? '#ff9a52' : '#6fb6ff';
        ctx.fillRect(bx, y, bw, bottom - y);
        // pull of the string: dot above (sharp) or below (flat) the bar top
        const c = d.cents[k - 1];
        if (Math.abs(c) > 2 && d.amp[k - 1] > -55) {
          ctx.fillStyle = c > 0 ? '#ffe28a' : '#9ad0ff';
          ctx.beginPath(); ctx.arc(bx + bw / 2, y - 6 * dpr - Math.min(20, Math.abs(c)) * dpr * (c > 0 ? 0.5 : -0.2), 2.5 * dpr, 0, 7); ctx.fill();
        }
        ctx.globalAlpha = 1;
      });
      // what this harmonic is, musically
      const hi = harmonicInterval(k);
      ctx.fillStyle = '#9aa';
      ctx.fillText(String(k), x0 + colW / 2, bottom + 13 * dpr);
      if (baseNote) {
        const idx = (baseNote.idx + hi.semi) % 12;
        ctx.fillStyle = state.allowed.has(idx) ? '#7fe3d8' : '#ff7d8a';
        ctx.fillText(label(idx), x0 + colW / 2, bottom + 27 * dpr);
        if (Math.abs(hi.off) >= 2) {
          ctx.fillStyle = '#667';
          ctx.fillText(`${hi.off > 0 ? '+' : ''}${hi.off.toFixed(0)}¢`, x0 + colW / 2, bottom + 40 * dpr);
        }
      }
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#889';
    ctx.fillText(baseNote ? `harmonics of ${label(baseNote.idx, baseNote.octave)} (${main.f0.toFixed(1)} Hz) · height = strength vs fundamental · dot = string pulls sharp/flat` : 'hold a note to see its overtones', 8 * dpr, 14 * dpr);
  }
}
