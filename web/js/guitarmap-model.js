// Guitar map helpers with no DOM, so node can test them.
// A note is a step from Sa: 0 = Sa, 7 = Pa, 12 = upper Sa, -5 = lower Pa.
import { SWARA, WESTERN } from './music.js';

export const ROLE_COLORS = {
  home: '#3fd0c0', rest: '#6ea8ff', step: '#8fd6a8', colour: '#c18bff',
  lean: '#ff6b95', pull: '#f2a65a', edge: '#ff8a3d',
};
export const JOB_COLORS = { home: '#3fd0c0', 'near home': '#6ea8ff', away: '#c18bff', pull: '#f2a65a' };
export const JOB_WORDS = {
  home: 'where everything rests',
  'near home': 'shares two notes with home, so it floats close to it',
  away: 'leaves home; the song opens out',
  pull: 'holds a note a half step from Sa, so it leans back home',
};
export const STANDARD = [40, 45, 50, 55, 59, 64];
const STRINGS = ['low E', 'A', 'D', 'G', 'B', 'high E'];

const mod12 = n => ((n % 12) + 12) % 12;

// Sa, Ṡa (upper), Ṣa (lower): the same marks as the rest of the app
export function swaraName(s) {
  const base = SWARA[mod12(s)];
  const oct = Math.floor(s / 12);
  if (oct === 0) return base;
  const mark = oct === -1 ? '\u0323' : oct === 1 ? '\u0307' : oct < -1 ? '\u0324' : '\u0308';
  return base.slice(0, 1) + mark + base.slice(1);
}
export function westernName(s, saMidi) {
  const m = saMidi + s;
  return WESTERN[mod12(m)] + (Math.floor(m / 12) - 1);
}
export function noteName(s, saMidi, mode) {
  if (mode === 'western') return westernName(s, saMidi);
  if (mode === 'both') return `${swaraName(s)} · ${westernName(s, saMidi)}`;
  return swaraName(s);
}
export function chordName(root, q, saPc, mode) {
  const ind = `${SWARA[mod12(root)]} chord`;
  const west = WESTERN[mod12(saPc + root)] + q;
  return mode === 'western' ? west : mode === 'both' ? `${SWARA[mod12(root)]} · ${west}` : ind;
}
export function chordShort(root, q, saPc, mode) {
  return mode === 'western' ? WESTERN[mod12(saPc + root)] + q : SWARA[mod12(root)];
}

// Where to play a note in standard tuning: the lowest fret, keeping to the first 12.
export function fretFor(midi, tuning = STANDARD) {
  let best = null;
  tuning.forEach((open, i) => {
    const f = midi - open;
    if (f < 0 || f > 12) return;
    if (!best || f < best.fret) best = { string: i, fret: f };
  });
  if (!best) return midi < tuning[0] ? 'below the guitar' : 'above fret 12';
  return best.fret === 0 ? `${STRINGS[best.string]} string open` : `${STRINGS[best.string]} string, fret ${best.fret}`;
}

// Arcs between one phrase's plays, in seconds: [[from, to], ...]
export function arcsFor(occurrences, pid) {
  const mids = occurrences.filter(o => o.p === pid).map(o => o.t + o.d / 2);
  const out = [];
  for (let i = 1; i < mids.length; i++) out.push([mids[i - 1], mids[i]]);
  return out;
}

// The rows of the note roll: every step from the lowest note to the highest,
// always including Sa, so the roll keeps a fixed, readable frame.
export function rollRange(notes) {
  if (!notes.length) return [0, 12];
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { lo = Math.min(lo, n.s); hi = Math.max(hi, n.s); }
  return [Math.min(lo, 0), Math.max(hi, 12)];
}

// tension at time t, from the curve sampled every `step` seconds
export function tensionAt(curve, step, t) {
  const i = Math.round(t / step);
  return curve[i] ?? null;
}

// the step between two notes of a phrase, in plain words
export function stepWords(d) {
  const a = Math.abs(d), dir = d > 0 ? '↑' : '↓';
  if (a === 0) return 'same';
  if (a <= 2) return `${dir} step`;
  if (a <= 4) return `${dir} skip`;
  if (a === 5) return `${dir} a fourth`;
  if (a === 7) return `${dir} a fifth`;
  if (a === 12) return `${dir} octave`;
  return `${dir} leap`;
}

// what a chord change does, from the job of the chord before to the job of the next
export function moveWords(from, to) {
  if (to === 'home') return from === 'pull' ? '✓ resolves home' : '→ home';
  return `→ ${to}`;
}

// the visible window [start, width] kept inside the song, never narrower than `min` seconds
export function clampWindow(start, width, duration, min = 6) {
  const w = Math.max(min, Math.min(duration, width));
  return [Math.max(0, Math.min(duration - w, start)), w];
}
