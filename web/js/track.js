// Your track: what you played, laid out by intervals.
//  ladder   - each note on its swara row, joined to the next by the step it took
//  chords   - the progression, with how far the root moved each time
//  counts   - how often each step and each root move happened
import { onNoteEvent } from './notes.js';
import { state, onSettings, label, SWARA, WESTERN, swaraCents } from './music.js';

const SHORT = ['unison', 'm2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7'];
export function stepName(semi) {
  const a = Math.abs(semi), r = a % 12, o = Math.floor(a / 12);
  const name = state.names === 'western' ? (r === 0 && o ? 'oct' : SHORT[r]) : (r === 0 && o ? label(0, 1) : SWARA[r]);
  return name + (o && r ? `+${o}oct` : '');
}
const sign = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(n);
const rootHue = root => ((root * 7) % 12) * 30;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class TrackView {
  constructor({ ladder, chords, counts }) {
    this.ladder = ladder; this.chordsEl = chords; this.counts = counts;
    this.notes = [];      // {idx, octave, inRaga, t, dur, semi}
    this.chords = [];     // {name, root, pcs, long, t, n}
    this.t0 = null;
    onNoteEvent(ev => { if (ev.type === 'note' && ev.src === 'you' && ev.dur >= 0.12) this.addNote(ev); });
    onSettings(() => { this.drawAll(); });
    for (const c of [ladder, counts]) new ResizeObserver(() => this.drawAll()).observe(c);
    ladder.addEventListener('wheel', e => { e.preventDefault(); this.back = Math.max(0, Math.min(this.notes.length - 4, (this.back || 0) + Math.sign(e.deltaY || e.deltaX) * 3)); this.drawLadder(); }, { passive: false });
    ladder.addEventListener('dblclick', () => { this.back = 0; this.drawLadder(); });
    this.back = 0;   // notes scrolled back from the newest
    this.drawAll();
  }

  now() { const t = performance.now() / 1000; if (this.t0 == null) this.t0 = t; return t - this.t0; }

  addNote(ev) {
    const semi = Math.round((ev.octave * 1200 + swaraCents(ev.idx)) / 100);
    this.notes.push({ idx: ev.idx, octave: ev.octave, inRaga: ev.inRaga, t: this.now(), dur: ev.dur, semi });
    if (this.notes.length > 3000) this.notes.shift();
    this.drawLadder(); this.drawCounts();
  }

  addChord(c) {
    if (!c) return;
    const name = c.name + (c.slash ? '/' + c.slash : '');
    const last = this.chords[this.chords.length - 1];
    const t = this.now();
    if (last && last.name === name) { last.n++; last.t1 = t; }
    else this.chords.push({ name, root: c.root, pcs: c.pcs, long: c.long, t, t1: t, n: 1 });
    if (this.chords.length > 400) this.chords.shift();
    this.drawChords(); this.drawCounts();
  }

  clear() { this.notes = []; this.chords = []; this.t0 = null; this.back = 0; this.drawAll(); }
  drawAll() { this.drawLadder(); this.drawChords(); this.drawCounts(); }

  fit(c) {
    const r = c.getBoundingClientRect();
    const W = Math.max(10, Math.round(r.width * devicePixelRatio)), H = Math.max(10, Math.round(r.height * devicePixelRatio));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    return [W, H, c.getContext('2d')];
  }

  // ---- note ladder ----
  drawLadder() {
    const [W, H, ctx] = this.fit(this.ladder);
    const dpr = devicePixelRatio;
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
    const COL = 46 * dpr, LEFT = 46 * dpr;
    const fitN = Math.max(4, Math.floor((W - LEFT - 10 * dpr) / COL));
    const end = this.notes.length - this.back;
    const shown = this.notes.slice(Math.max(0, end - fitN), end);
    if (!shown.length) {
      ctx.fillStyle = '#778'; ctx.font = `${13 * dpr}px system-ui`;
      ctx.fillText('Play single notes and each one lands here on its swara row, joined to the next by the step you took.', LEFT, H / 2);
      return;
    }
    let lo = Math.min(...shown.map(n => n.semi)) - 1, hi = Math.max(...shown.map(n => n.semi)) + 1;
    if (hi - lo < 12) { const m = Math.round((hi + lo) / 2); lo = m - 6; hi = m + 6; }
    const top = 18 * dpr, bot = H - 22 * dpr;
    const rowH = (bot - top) / (hi - lo + 1);
    const yOf = s => bot - (s - lo + 0.5) * rowH;
    // rows: one per semitone, crisp bands for the raga's notes
    ctx.font = `${Math.min(13, rowH / dpr * 0.8) * dpr}px system-ui`;
    for (let s = lo; s <= hi; s++) {
      const i = ((s % 12) + 12) % 12, oct = Math.floor(s / 12);
      const inside = state.allowed.has(i);
      const y = yOf(s);
      ctx.fillStyle = i === 0 ? 'rgba(255,255,255,0.10)' : inside ? 'rgba(71,209,195,0.10)' : 'rgba(255,60,80,0.05)';
      ctx.fillRect(LEFT, y - rowH / 2 + 1, W - LEFT, rowH - 2);
      if (rowH > 9 * dpr || i === 0) {
        ctx.fillStyle = i === 0 ? '#fff' : inside ? '#7fe3d8' : 'rgba(255,120,130,0.55)';
        ctx.fillText(label(i, oct), 6 * dpr, y + 4 * dpr);
      }
    }
    // notes and the steps between them
    const xOf = k => LEFT + (k + 0.5) * COL;
    for (let k = 0; k < shown.length; k++) {
      const n = shown[k], prev = shown[k - 1];
      const x = xOf(k), y = yOf(n.semi);
      if (prev) {
        const gap = n.t - (prev.t + prev.dur);
        if (gap > 1.5) {   // a pause: new phrase
          ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - COL / 2, top, 1.5 * dpr, bot - top);
        } else {
          const d = n.semi - prev.semi, a = Math.abs(d);
          const col = a === 0 ? '#888' : a <= 2 ? '#e8e8f0' : a <= 5 ? '#ffd166' : '#ff9a52';
          const px = xOf(k - 1), py = yOf(prev.semi);
          ctx.strokeStyle = col; ctx.lineWidth = (a <= 2 ? 1.5 : 2.5) * dpr;
          ctx.beginPath(); ctx.moveTo(px + 12 * dpr, py); ctx.lineTo(x - 12 * dpr, y); ctx.stroke();
          ctx.fillStyle = col; ctx.font = `600 ${11 * dpr}px system-ui`; ctx.textAlign = 'center';
          const mx = (px + x) / 2, my = (py + y) / 2 - 6 * dpr;
          ctx.fillText(sign(d), mx, my);
          ctx.font = `${9 * dpr}px system-ui`; ctx.fillStyle = 'rgba(220,220,235,0.6)';
          ctx.fillText(a ? stepName(d) : '', mx, my + 11 * dpr);
          ctx.textAlign = 'left';
        }
      }
      const bh = Math.max(14 * dpr, Math.min(rowH, 24 * dpr));
      ctx.fillStyle = n.idx === 0 ? '#e8e8f0' : n.inRaga ? '#2a9a8c' : '#c23b52';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - 13 * dpr, y - bh / 2, 26 * dpr, bh, 5 * dpr) : ctx.rect(x - 13 * dpr, y - bh / 2, 26 * dpr, bh); ctx.fill();
      ctx.fillStyle = n.idx === 0 ? '#111' : '#fff'; ctx.font = `600 ${11 * dpr}px system-ui`; ctx.textAlign = 'center';
      ctx.fillText(label(n.idx, n.octave), x, y + 4 * dpr);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = '#778'; ctx.font = `${10 * dpr}px system-ui`;
    const first = shown[0], last = shown[shown.length - 1];
    ctx.fillText(`${clock(first.t)} – ${clock(last.t)} · ${this.notes.length} notes · steps: white = 1-2 semitones, gold = 3-5, orange = 6+ · wheel = scroll back, double-click = newest`, LEFT, H - 6 * dpr);
  }

  // ---- chord progression ----
  drawChords() {
    const el = this.chordsEl;
    if (!this.chords.length) { el.innerHTML = '<div class="muted">Strum chords (with "chords" ticked on the wheel) and the progression builds here, with how far the root moved each time.</div>'; return; }
    const follow = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;
    const rel = pc => label(((pc - state.saPc) % 12 + 12) % 12);
    let html = '';
    this.chords.forEach((c, k) => {
      if (k) {
        let d = ((c.root - this.chords[k - 1].root) % 12 + 12) % 12;
        if (d > 6) d -= 12;
        html += `<div class="pg-move" title="root moved ${sign(d)} semitones">${d === 0 ? '=' : (d > 0 ? '↑' : '↓') + Math.abs(d)}<small>${d ? stepName(d) : ''}</small></div>`;
      }
      html += `<div class="pg-card" style="--h:${rootHue(c.root)}" title="${c.long} · ${c.pcs.map(p => WESTERN[p]).join(' ')}">
        <b>${c.name}</b><span>on ${rel(c.root)}</span><small>${c.pcs.map(rel).join(' ')}</small><i>${clock(c.t)}${c.n > 1 ? ' ×' + c.n : ''}</i></div>`;
    });
    el.innerHTML = html;
    if (follow) el.scrollTop = el.scrollHeight;
  }

  // ---- how often each step happened ----
  drawCounts() {
    const [W, H, ctx] = this.fit(this.counts);
    const dpr = devicePixelRatio;
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, W, H);
    const steps = new Array(25).fill(0);   // −12..+12
    for (let k = 1; k < this.notes.length; k++) {
      const a = this.notes[k - 1], b = this.notes[k];
      if (b.t - (a.t + a.dur) > 1.5) continue;
      const d = Math.max(-12, Math.min(12, b.semi - a.semi));
      steps[d + 12]++;
    }
    const moves = new Array(12).fill(0);
    for (let k = 1; k < this.chords.length; k++) moves[((this.chords[k].root - this.chords[k - 1].root) % 12 + 12) % 12]++;
    const half = H / 2;
    const bars = (vals, y0, h, labels, title, colorOf) => {
      const max = Math.max(1, ...vals);
      const bw = (W - 16 * dpr) / vals.length;
      ctx.fillStyle = '#c8c8dc'; ctx.font = `600 ${11 * dpr}px system-ui`; ctx.fillText(title, 8 * dpr, y0 + 13 * dpr);
      const base = y0 + h - 16 * dpr, top = y0 + 22 * dpr;
      vals.forEach((v, i) => {
        const x = 8 * dpr + i * bw;
        const bh = (base - top) * v / max;
        ctx.fillStyle = colorOf(i); ctx.fillRect(x + 1, base - bh, bw - 2, bh);
        if (v) { ctx.fillStyle = '#ddd'; ctx.font = `${9 * dpr}px system-ui`; ctx.textAlign = 'center'; ctx.fillText(v, x + bw / 2, base - bh - 2 * dpr); }
        ctx.fillStyle = '#889'; ctx.font = `${9 * dpr}px system-ui`; ctx.textAlign = 'center';
        if (labels[i]) ctx.fillText(labels[i], x + bw / 2, base + 11 * dpr);
        ctx.textAlign = 'left';
      });
    };
    bars(steps, 0, half, steps.map((_, i) => (i - 12) % 2 === 0 || Math.abs(i - 12) <= 2 ? sign(i - 12).replace('±', '') : ''), 'Note steps (semitones, down ← → up)',
      i => { const a = Math.abs(i - 12); return a === 0 ? '#666' : a <= 2 ? '#d8d8e8' : a <= 5 ? '#ffd166' : '#ff9a52'; });
    bars(moves, half, half, moves.map((_, i) => (i ? '+' + i : '=')), 'Chord root moves (semitones up)', i => `hsl(${(i * 7 % 12) * 30},60%,55%)`);
  }
}
