// Chord recognition, off by default. Matches the live pitch-class energy
// against a bank of chord shapes on all 12 roots and shows the notes and
// swaras that make up the best match.
import { subscribe } from './bus.js';
import { state, WESTERN, label } from './music.js';

// suffix, long name, intervals in semitones from the root
export const QUALITIES = [
  ['5', 'power chord', [0, 7]],
  ['', 'major', [0, 4, 7]],
  ['m', 'minor', [0, 3, 7]],
  ['dim', 'diminished', [0, 3, 6]],
  ['aug', 'augmented', [0, 4, 8]],
  ['sus2', 'suspended 2nd', [0, 2, 7]],
  ['sus4', 'suspended 4th', [0, 5, 7]],
  ['6', 'major 6th', [0, 4, 7, 9]],
  ['m6', 'minor 6th', [0, 3, 7, 9]],
  ['7', 'dominant 7th', [0, 4, 7, 10]],
  ['maj7', 'major 7th', [0, 4, 7, 11]],
  ['m7', 'minor 7th', [0, 3, 7, 10]],
  ['mMaj7', 'minor major 7th', [0, 3, 7, 11]],
  ['dim7', 'diminished 7th', [0, 3, 6, 9]],
  ['m7b5', 'half diminished', [0, 3, 6, 10]],
  ['aug7', 'augmented 7th', [0, 4, 8, 10]],
  ['7sus4', 'dominant 7th sus4', [0, 5, 7, 10]],
  ['7sus2', 'dominant 7th sus2', [0, 2, 7, 10]],
  ['add9', 'add 9', [0, 2, 4, 7]],
  ['madd9', 'minor add 9', [0, 2, 3, 7]],
  ['add11', 'add 11', [0, 4, 5, 7]],
  ['6/9', 'six nine', [0, 2, 4, 7, 9]],
  ['m6/9', 'minor six nine', [0, 2, 3, 7, 9]],
  ['9', 'dominant 9th', [0, 2, 4, 7, 10]],
  ['maj9', 'major 9th', [0, 2, 4, 7, 11]],
  ['m9', 'minor 9th', [0, 2, 3, 7, 10]],
  ['7b9', 'dominant 7th flat 9', [0, 1, 4, 7, 10]],
  ['7#9', 'dominant 7th sharp 9', [0, 3, 4, 7, 10]],
  ['7#11', 'dominant 7th sharp 11', [0, 4, 6, 7, 10]],
  ['maj7#11', 'major 7th sharp 11', [0, 4, 6, 7, 11]],
  ['7b5', 'dominant 7th flat 5', [0, 4, 6, 10]],
  ['11', 'dominant 11th', [0, 2, 4, 5, 7, 10]],
  ['m11', 'minor 11th', [0, 2, 3, 5, 7, 10]],
  ['13', 'dominant 13th', [0, 2, 4, 7, 9, 10]],
  ['maj13', 'major 13th', [0, 2, 4, 7, 9, 11]],
  ['m13', 'minor 13th', [0, 2, 3, 7, 9, 10]],
  ['sus2sus4', 'sus2 sus4', [0, 2, 5, 7]],
  ['quartal', 'stacked 4ths', [0, 5, 10]],
];

const BANK = [];
for (let root = 0; root < 12; root++) {
  for (const [suffix, long, iv] of QUALITIES) {
    const pcs = iv.map(i => (root + i) % 12);
    BANK.push({ root, suffix, long, pcs, name: WESTERN[root] + suffix });
  }
}
export const BANK_SIZE = BANK.length;

// Score every chord against a 12-bin chroma (0 = C). Pure function.
export function matchChord(chroma, bass = null, n = 4) {
  const x = chroma.map(v => (v < 0.12 ? 0 : v));
  const xn = Math.hypot(...x);
  if (xn === 0) return [];
  const out = [];
  for (const c of BANK) {
    const set = new Set(c.pcs);
    let dot = 0;
    for (const p of c.pcs) dot += x[p] * (p === c.root ? 1.15 : 1);
    const tn = Math.sqrt(c.pcs.length - 1 + 1.15 * 1.15);
    let score = dot / (xn * tn);
    // a missing chord tone counts against it; so does a strong note it doesn't have
    for (const p of c.pcs) if (x[p] < 0.15) score -= 0.08;
    for (let p = 0; p < 12; p++) if (!set.has(p) && x[p] > 0.45) score -= 0.04;
    score -= 0.012 * c.pcs.length;
    if (bass != null) {
      if (bass === c.root) score += 0.06;
      else if (!set.has(bass)) score -= 0.03;
    }
    out.push({ ...c, score });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, n).map(c => ({
    ...c,
    slash: bass != null && bass !== c.root && c.pcs.includes(bass) ? WESTERN[bass] : null,
  }));
}

export class ChordView {
  constructor(el, onChord = () => {}) {
    this.el = el;
    this.onChord = onChord;
    this.mode = 'live';          // 'live' clears on silence, 'hold' keeps the last chord
    this.enabled = false;
    this.focus = 'you';
    this.avg = new Array(12).fill(0);
    this.bassVotes = [];
    this.candidate = null;
    this.shown = null;
    this.silent = 0;
    this.songActive = false;
    el.addEventListener('click', () => {
      if (!this.songActive) return;
      this.focus = this.focus === 'you' ? 'song' : 'you';
      this.shown = null; this.candidate = null; this.avg.fill(0);
      this.render(null);
    });
    subscribe(f => this.push(f));
  }

  setSongActive(on) {
    this.songActive = on;
    if (!on) this.focus = 'you';
    if (this.enabled && !this.shown) this.render(null);
  }

  who() {
    return this.songActive ? `<div class="chord-notes muted small">hearing: ${this.focus} (click to switch)</div>` : '';
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) { this.shown = null; this.el.innerHTML = '<div class="chord-notes muted">Tick "chords" above to name the chord you strum.</div>'; this.onChord(null); }
    else this.render(null);
  }

  push(f) {
    if (!this.enabled || f.src !== this.focus) return;
    if (!f.chroma) {
      if (++this.silent > 25 && this.shown && this.mode === 'live') { this.shown = null; this.render(null); this.onChord(null); }
      return;
    }
    this.silent = 0;
    for (let i = 0; i < 12; i++) this.avg[i] = this.avg[i] * 0.7 + f.chroma[i] * 0.3;
    this.bassVotes.push(f.bass);
    if (this.bassVotes.length > 8) this.bassVotes.shift();
    const bass = mode(this.bassVotes.filter(b => b != null));
    const m = matchChord(this.avg, bass);
    if (!m.length || m[0].score < 0.6) return;
    const key = m[0].name + (m[0].slash || '');
    if (this.candidate && this.candidate.key === key) this.candidate.n++;
    else this.candidate = { key, n: 1 };
    if (this.candidate.n >= 4 && (!this.shown || this.shown.key !== key)) { this.shown = { key }; this.render(m); this.onChord({ ...m[0], src: this.focus }); }
    else if (this.shown && this.shown.key === key) this.lastMatch = m;
  }

  render(m) {
    if (!m) { this.el.innerHTML = `<div class="chord-name muted">–</div><div class="chord-notes muted">strum a chord · ${BANK_SIZE} shapes in the bank</div>${this.who()}`; return; }
    const best = m[0];
    const notes = best.pcs.map(p => WESTERN[p]).join(' ');
    const swaras = best.pcs.map(p => label(((p - state.saPc) % 12 + 12) % 12)).join(' ');
    const also = m.slice(1).filter(c => c.score > best.score - 0.06).map(c => c.name + (c.slash ? '/' + c.slash : ''));
    this.el.innerHTML = `
      <div class="chord-name" title="${best.long}">${best.name}${best.slash ? '<span class="slash">/' + best.slash + '</span>' : ''}</div>
      <div class="chord-notes">${notes} <span class="muted">·</span> ${swaras}</div>
      <div class="chord-notes muted">${best.long}${also.length ? ' · also fits ' + also.join(', ') : ''}</div>${this.who()}`;
  }
}

function mode(arr) {
  if (!arr.length) return null;
  const c = new Map();
  for (const a of arr) c.set(a, (c.get(a) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0][0];
}
