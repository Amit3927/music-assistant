// Practice without the guitar in your hands: the rules behind each question,
// kept apart from the drawing so they can be tested on their own.
// Everything is counted from Sa, so a "note" here is a MIDI number and its
// swara is (midi - Sa) mod 12.
import { SWARA, WESTERN } from './music.js';

export const MODES = {
  explore: { name: 'explore', hint: 'click anything to hear it and see its name and every other place it lives' },
  find: { name: 'find it', hint: 'a swara is named; click a place where it lives' },
  name: { name: 'name it', hint: 'a place lights up and sounds; pick its name' },
  ear: { name: 'by ear', hint: 'Sa sounds, then a mystery note; click where it is' },
  steps: { name: 'steps', hint: 'the first note is shown and sounds, then a second one; click where it went' },
  walk: { name: 'raga walk', hint: 'click the raga going up from Sa to Sa above, then back down' },
  chords: { name: 'chord flow', hint: 'the seven chords of a thaat: home, away, pull, where each likes to go, and loops you build and play' },
};

export const swaraOf = (mi, saMidi) => (((mi - saMidi) % 12) + 12) % 12;
export const octaveOf = (mi, saMidi) => Math.floor((mi - saMidi) / 12);
export const westernOf = mi => WESTERN[((mi % 12) + 12) % 12] + (Math.floor(mi / 12) - 1);

// Swara with Bhatkhande octave dots: below for mandra, above for taar.
export function swaraLabel(idx, oct = 0) {
  const base = SWARA[idx];
  if (!oct) return base;
  const mark = oct === -1 ? '̣' : oct === 1 ? '̇' : oct < -1 ? '̤' : '̈';
  return base.slice(0, 1) + mark + base.slice(1);
}

// names: 'swara' | 'western' | 'both'
export function nameOf(mi, saMidi, names) {
  const s = swaraLabel(swaraOf(mi, saMidi), octaveOf(mi, saMidi));
  if (names === 'western') return westernOf(mi);
  if (names === 'both') return `${s} · ${westernOf(mi)}`;
  return s;
}

// The step between two notes in plain words: up 4, down 1, same note.
export function stepWords(a, b) {
  const d = b - a;
  if (d === 0) return 'same note';
  const o = Math.floor(Math.abs(d) / 12), r = Math.abs(d) % 12;
  const parts = [];
  if (o) parts.push(o === 1 ? 'an octave' : `${o} octaves`);
  if (r || !o) parts.push(String(r));
  return `${d > 0 ? 'up' : 'down'} ${parts.join(' and ')}`;
}

// The raga going up from Sa to the Sa above, then back down.
export function ragaWalk(allowed, saMidi) {
  const up = [...allowed].sort((a, b) => a - b).map(i => saMidi + i);
  up.push(saMidi + 12);
  return [...up, ...up.slice(0, -1).reverse()];
}

// Is the clicked note the answer? anyOctave: the swara is enough.
export function matches(clicked, target, saMidi, anyOctave) {
  return anyOctave ? swaraOf(clicked, saMidi) === swaraOf(target, saMidi) : clicked === target;
}

const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];

// Make one question. pool: swara indices to ask about (the raga, or all 12).
// range: [lowest, highest] MIDI the shown instrument can play.
// avoid: the previous question's note, so the same one doesn't come twice.
export function makeQuestion(mode, { pool, saMidi, range, avoid = null, rnd = Math.random }) {
  const [lo, hi] = range;
  // Sa is always marked as home, so asking to find or name it gives nothing away
  if ((mode === 'find' || mode === 'name') && pool.length > 2) pool = pool.filter(i => i !== 0);
  // notes of the pool inside the instrument, middle octave first
  const inRange = [];
  for (let mi = lo; mi <= hi; mi++) if (pool.includes(swaraOf(mi, saMidi))) inRange.push(mi);
  const middle = inRange.filter(mi => mi >= saMidi && mi < saMidi + 12);
  const base = middle.length >= 2 ? middle : inRange;
  const choices = base.length > 1 ? base.filter(mi => mi !== avoid) : base;
  if (mode === 'find' || mode === 'name' || mode === 'ear') {
    return { mode, target: pick(choices, rnd) };
  }
  if (mode === 'steps') {
    const start = pick(choices, rnd);
    const near = inRange.filter(mi => mi !== start && mi !== avoid && Math.abs(mi - start) <= 12);
    return { mode, start, target: pick(near.length ? near : choices, rnd) };
  }
  if (mode === 'walk') {
    return { mode, seq: ragaWalk(pool, saMidi), at: 0 };
  }
  return { mode };
}

// A running tally for one sitting: right on the first try, out of how many.
export class Tally {
  constructor() { this.reset(); }
  reset() { this.asked = 0; this.first = 0; this.streak = 0; this.best = 0; }
  // call once per question, with whether the first answer was right
  add(rightFirst) {
    this.asked++;
    if (rightFirst) { this.first++; this.streak++; this.best = Math.max(this.best, this.streak); }
    else this.streak = 0;
  }
  text() {
    if (!this.asked) return '';
    return `${this.first} of ${this.asked} first try · run ${this.streak}${this.best > this.streak ? ` (best ${this.best})` : ''}`;
  }
}

// Computer keys as a keyboard, from Sa: the home row is the white-key row.
export const KEYMAP = ['a', 'w', 's', 'e', 'd', 'f', 't', 'g', 'y', 'h', 'u', 'j', 'k', 'o', 'l', 'p', ';'];
