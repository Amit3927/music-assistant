import { animate, subscribe } from './bus.js';
// Swara wheel: where you dwell (glow) and how you move between swaras
// (arcs). Click a swara to move it inside or outside your boundary.
import { onNoteEvent } from './notes.js';
import { state, onSettings, settingsChanged, label, swaraCents, SWARA_LONG, WESTERN, centsFromSa, nearest } from './music.js';

export class Mandala {
  constructor(canvas, onCustom) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onCustom = onCustom;
    this.dwell = { you: new Float32Array(12), song: new Float32Array(12) };
    this.moves = { you: new Float32Array(144), song: new Float32Array(144) };
    this.last = { you: -1, song: -1 };
    this.showSong = false;
    this.chord = null;             // {pcs, root, name} shown as a shape on the wheel
    this.mode = 'live';
    this.glow = new Float32Array(12);   // what sounds right now (pitch-class energy)
    this.nowNote = null;
    this.nowAt = 0;
    onNoteEvent(ev => this.onNote(ev));
    subscribe(f => this.onFrame(f));
    onSettings(() => {});
    canvas.addEventListener('click', e => this.click(e));
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
    setInterval(() => this.decay(), 1000);
    animate(() => this.draw());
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

  idxOfPc(pc) { return ((pc - state.saPc) % 12 + 12) % 12; }

  onFrame(f) {
    if (f.src !== 'you') return;
    if (f.chroma) for (let pc = 0; pc < 12; pc++) { const i = this.idxOfPc(pc); this.glow[i] = Math.max(this.glow[i], f.chroma[pc]); }
    if (f.f0 > 0 && f.conf > 0.8) {
      const n = nearest(centsFromSa(f.f0));
      this.nowNote = n; this.nowAt = performance.now();
      if (n.idx >= 0) this.glow[n.idx] = Math.max(this.glow[n.idx], 0.9);
    }
  }

  setChord(c) { if (c || this.mode === 'live') this.chord = c; }
  setMode(m) { this.mode = m; }

  decay() {
    for (const s of ['you', 'song']) {
      for (let i = 0; i < 12; i++) this.dwell[s][i] *= 0.985;
      for (let i = 0; i < 144; i++) this.moves[s][i] *= 0.985;
    }
  }

  reset() {
    this.chord = null;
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
    const R = this.R = Math.min(W, H) * 0.4;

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

    // the chord: its notes joined into a shape, root ringed
    if (this.chord) {
      const idxs = [...new Set(this.chord.pcs.map(p => this.idxOfPc(p)))].sort((a, b) => swaraCents(a) - swaraCents(b));
      ctx.beginPath();
      idxs.forEach((i, k) => { const [x, y] = this.pos(i, R); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,209,102,0.13)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,209,102,0.85)'; ctx.lineWidth = 2.5 * dpr; ctx.stroke();
      const [rx, ry] = this.pos(this.idxOfPc(this.chord.root), R);
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3 * dpr;
      ctx.beginPath(); ctx.arc(rx, ry, R * 0.24, 0, 7); ctx.stroke();
    }
    // what sounds right now blinks
    for (let i = 0; i < 12; i++) {
      const g = this.glow[i];
      if (g < 0.05) continue;
      const [x, y] = this.pos(i, R);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, R * 0.3);
      grad.addColorStop(0, `rgba(255,240,200,${0.55 * g})`); grad.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(x, y, R * 0.3, 0, 7); ctx.fill();
      this.glow[i] *= 0.9;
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
    ctx.fillText('glow = sounding now · fill = where you dwell · arcs = how you move · gold = chord · click a swara to move your boundary', 8 * dpr, H - 8 * dpr);
    this.drawNow();
  }

  drawNow() {
    const el = this.nowEl;
    if (!el) return;
    const fresh = performance.now() - this.nowAt < 400;
    const n = this.nowNote;
    let html;
    if (!n || (!fresh && this.mode === 'live')) html = '<span>note</span><br><b>·</b>';
    else {
      const pc = (state.saPc + n.idx) % 12;
      html = `<span>${fresh ? 'note now' : 'last note'}</span><br><b style="color:${n.inRaga ? '#7fe3d8' : '#ff8a98'}">${label(n.idx, n.octave)}</b> <span>${SWARA_LONG[n.idx]} · ${WESTERN[pc]}</span>`;
    }
    if (html !== this._nowHtml) { el.innerHTML = html; this._nowHtml = html; }
  }
}

// A running record of the chords and notes you played, newest on the right.
export class Track {
  constructor(chordsEl, notesEl) {
    this.c = chordsEl; this.n = notesEl;
    this.t0 = null;
    this.lastNote = null;
    onNoteEvent(ev => { if (ev.type === 'note' && ev.src === 'you' && ev.dur >= 0.12) this.addNote(ev); });
  }
  stamp() {
    const now = performance.now();
    if (this.t0 == null) this.t0 = now;
    const s = Math.floor((now - this.t0) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  chip(box, cls, text, small, title) {
    const follow = box.scrollLeft + box.clientWidth >= box.scrollWidth - 20;
    const el = document.createElement('span');
    el.className = `chip ${cls} new`;
    el.textContent = text;
    if (small) { const s = document.createElement('small'); s.textContent = small; el.appendChild(s); }
    if (title) el.title = title;
    box.appendChild(el);
    while (box.children.length > 400) box.firstChild.remove();
    if (follow) box.scrollLeft = box.scrollWidth;
    return el;
  }
  addChord(c) {
    if (!c) return;
    const name = c.name + (c.slash ? '/' + c.slash : '');
    const swaras = c.pcs.map(p => label(((p - state.saPc) % 12 + 12) % 12)).join(' ');
    this.chip(this.c, 'chip-chord', name, this.stamp(), `${c.long} · ${c.pcs.map(p => WESTERN[p]).join(' ')} · ${swaras}`);
  }
  addNote(ev) {
    const key = ev.idx + ':' + ev.octave;
    if (this.lastNote && this.lastNote.key === key && this.lastNote.el.isConnected) {
      this.lastNote.n++;
      this.lastNote.el.firstChild.textContent = `${label(ev.idx, ev.octave)} ×${this.lastNote.n}`;
      return;
    }
    const el = this.chip(this.n, ev.inRaga ? 'in' : 'out', label(ev.idx, ev.octave), null, `${SWARA_LONG[ev.idx]} · held ${ev.dur.toFixed(2)} s at ${this.stamp()}`);
    this.lastNote = { key, n: 1, el };
  }
  clear() { this.c.innerHTML = ''; this.n.innerHTML = ''; this.t0 = null; this.lastNote = null; }
}
