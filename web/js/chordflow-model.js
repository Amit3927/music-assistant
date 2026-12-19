// Chord flow: the seven chords that live inside a thaat, what each one does
// (home, away, pull), where it likes to go next and why, the feeling it tends
// to carry, and how the thaats are the Western modes with Sa moved.
// Pure functions, no drawing, so they can be tested on their own.
// Everything is counted from Sa: a note here is a swara index 0..11.
import { SWARA } from './music.js';
import { THAATS } from './ragas.js';
export { THAATS };

// Thaat and Western mode: the same seven notes, read from a different Sa.
export const MODE_OF = {
  Kalyan: 'Lydian', Bilawal: 'Ionian (major)', Khamaj: 'Mixolydian', Kafi: 'Dorian',
  Asavari: 'Aeolian (natural minor)', Bhairavi: 'Phrygian',
  Todi: null, Purvi: null, Marwa: null, Bhairav: 'double harmonic',
};

// How a chord sounds, from the gap between its root and its 3rd and 5th.
// bright = major, dark = minor, tight = diminished, wide = augmented.
export const COLOURS = {
  bright: { word: 'bright', western: 'major', suffix: '', roman: r => r.toUpperCase() },
  dark: { word: 'dark', western: 'minor', suffix: 'm', roman: r => r.toLowerCase() },
  tight: { word: 'tight', western: 'diminished', suffix: 'dim', roman: r => r.toLowerCase() + '°' },
  wide: { word: 'wide', western: 'augmented', suffix: 'aug', roman: r => r.toUpperCase() + '+' },
  bent: { word: 'bright, bent 5th', western: 'major flat 5', suffix: '(b5)', roman: r => r.toUpperCase() + '(b5)' },
  hollow: { word: 'hollow', western: 'suspended', suffix: 'sus', roman: r => r.toUpperCase() + 'sus' },
  odd: { word: 'unusual', western: 'unusual', suffix: '', roman: r => r + '*' },
};
export function colourOf(third, fifth) {
  if (third === 4 && fifth === 7) return 'bright';
  if (third === 3 && fifth === 7) return 'dark';
  if (third === 3 && fifth === 6) return 'tight';
  if (third === 4 && fifth === 8) return 'wide';
  if (third === 4 && fifth === 6) return 'bent';
  if ((third === 2 || third === 5) && fifth === 7) return 'hollow';
  return 'odd';
}

// The role of each place in the thaat (index 0..6 = the chord on its 1st..7th swara).
// family: which of the three pulls it belongs to.
export const ROLES = [
  { key: 'home', name: 'home', family: 'home', what: 'rest, arrival. Everything else is measured from here.' },
  { key: 'soft-away', name: 'soft away', family: 'away', what: 'a step out, often on the way to the pull.' },
  { key: 'half-home', name: 'half home', family: 'home', what: 'shares two notes with home, so it floats: neither home nor away.' },
  { key: 'away', name: 'away', family: 'away', what: 'leaves home gently (it still holds Sa). Open, longing.' },
  { key: 'pull', name: 'pull', family: 'pull', what: 'tension that wants to come home.' },
  { key: 'shadow-home', name: 'shadow home', family: 'home', what: 'shares two notes with home, so it can stand in for it, with a different light.' },
  { key: 'sharp-pull', name: 'edge', family: 'pull', what: 'the most restless place; leans into home or into the pull.' },
];
export const FAMILY_WORDS = { home: 'home', away: 'away', pull: 'pull' };

// Roman numerals counted against the plain major (Bilawal) positions.
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
// Spell by letter: the chord on the n-th place of the thaat takes the n-th
// letter from Sa's letter, so with Sa = E the Ni chord is D#, not Eb.
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SA_NAME = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export function spellPlace(pc, place, saPc) {
  const saL = LETTERS.indexOf(SA_NAME[saPc][0]);
  const L = (saL + place) % 7;
  let acc = ((pc - NATURAL[L]) % 12 + 12) % 12;
  if (acc > 6) acc -= 12;
  // double sharps and flats, Fb, Cb, E#, B# are correct but hard to read: use the plain name
  if (Math.abs(acc) > 1) return null;
  const n = LETTERS[L] + (acc > 0 ? '#' : acc < 0 ? 'b' : '');
  return ['Fb', 'Cb', 'E#', 'B#'].includes(n) ? null : n;
}
// spell a black key as a flat when the chord sits on a lowered place (bII, bVI),
// as a sharp when on a raised one (#IV), and by habit otherwise (F#, C#, Eb, Ab, Bb)
function spell(pc, roman) {
  if (roman.startsWith('b')) return FLATS[pc];
  if (roman.startsWith('#')) return SHARPS[pc];
  return [1, 6].includes(pc) ? SHARPS[pc] : FLATS[pc];
}

// The seven chords of a thaat: stack every other swara (1-3-5 of each place).
export function thaatChords(notes) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const root = notes[i], third = notes[(i + 2) % 7], fifth = notes[(i + 4) % 7];
    const t = (third - root + 12) % 12, f = (fifth - root + 12) % 12;
    const colour = colourOf(t, f);
    const shift = root - MAJOR[i];
    const acc = shift === -1 ? 'b' : shift === 1 ? '#' : shift === -2 ? 'bb' : shift === 2 ? '##' : '';
    out.push({ i, root, tones: [root, third, fifth], colour, roman: acc + COLOURS[colour].roman(ROMAN[i]), role: ROLES[i] });
  }
  return out;
}

export const swaraName = i => SWARA[((i % 12) + 12) % 12];
// A chord's name in each naming style. saPc: Sa's Western pitch class (0 = C).
export function chordNames(ch, saPc = 0) {
  const c = COLOURS[ch.colour];
  const t = (ch.tones[1] - ch.root + 12) % 12;
  let suffix = c.suffix;
  if (ch.colour === 'hollow') suffix = t === 2 ? 'sus2' : 'sus4';
  const name = (x, place) => spellPlace((saPc + x) % 12, place, saPc) || spell((saPc + x) % 12, ch.roman);
  const western = ch.colour === 'odd' ? ch.tones.map((x, k) => name(x, ch.i + 2 * k)).join('-') : name(ch.root, ch.i) + suffix;
  return {
    swara: `${swaraName(ch.root)} ${c.word}`,
    western,
    roman: ch.roman,
  };
}
// style: 'swara' | 'western' | 'roman' | 'all'
export function chordLabel(ch, saPc, style) {
  const n = chordNames(ch, saPc);
  if (style === 'western') return n.western;
  if (style === 'roman') return n.roman;
  if (style === 'all') return `${n.swara} · ${n.western} · ${n.roman}`;
  return n.swara;
}

// Notes of chord a that sit a half step from a note of chord b that a doesn't
// have: the voice "leans" across. That is where most of the pull comes from.
export function leans(a, b) {
  const out = [];
  for (const x of a.tones) {
    if (b.tones.includes(x)) continue;
    for (const y of b.tones) {
      if (a.tones.includes(y)) continue;
      const d = ((y - x) % 12 + 12) % 12;
      if (d === 1) out.push({ from: x, to: y, dir: 'up' });
      else if (d === 11) out.push({ from: x, to: y, dir: 'down' });
    }
  }
  return out;
}
export const shared = (a, b) => a.tones.filter(t => b.tones.includes(t));

// How usual each move is in the common practice of songs, counted by place in
// the thaat (from → to). The numbers are only a starting weight; the leans of
// the actual notes in the chosen thaat are added on top (see nextMoves).
const BASE = [
  //  1    2    3    4    5    6    7
  [0.0, 1.0, 0.4, 2.2, 2.0, 1.6, 0.6], // from home
  [0.6, 0.0, 0.2, 0.6, 2.2, 0.3, 0.8], // soft away
  [0.6, 0.3, 0.0, 1.2, 0.4, 1.6, 0.2], // half home
  [1.8, 0.8, 0.3, 0.0, 2.0, 0.5, 0.6], // away
  [2.4, 0.3, 0.3, 0.7, 0.0, 1.3, 0.3], // pull
  [0.5, 1.4, 0.4, 1.8, 1.0, 0.0, 0.4], // shadow home
  [1.8, 0.2, 1.0, 0.3, 0.6, 0.7, 0.0], // edge
];

// Where chord `from` likes to go next in this thaat, best first.
// Each move says why: a half-step lean, notes held in common, or plain habit.
export function nextMoves(chords, from) {
  const a = chords[from], out = [];
  for (const b of chords) {
    if (b.i === from) continue;
    const ln = leans(a, b), sh = shared(a, b);
    let w = BASE[from][b.i] + 0.9 * ln.length + (b.i === 0 ? 0.6 * ln.length : 0);
    if (a.colour === 'tight' || a.colour === 'odd') w += b.i === 0 ? 0.4 : 0;
    const why = [];
    for (const l of ln) why.push(`${swaraName(l.from)} leans ${l.dir} into ${swaraName(l.to)}`);
    if (sh.length) why.push(`keeps ${sh.map(swaraName).join(' and ')}`);
    if (!why.length) why.push(b.i === 0 ? 'back home' : 'a common move');
    out.push({ to: b.i, w: +w.toFixed(2), why: why.join(', '), leans: ln, shared: sh });
  }
  return out.sort((x, y) => y.w - x.w);
}

// How far from rest a chord is, 0 (home) to about 1: notes it doesn't share
// with home, and notes a half step from a home note.
export function tension(chords, i) {
  const home = chords[0], c = chords[i];
  if (i === 0) return 0;
  const away = c.tones.filter(t => !home.tones.includes(t)).length;
  const ln = leans(c, home).length;
  let t = 0.18 * away + 0.17 * ln;
  if (c.colour === 'tight' || c.colour === 'odd' || c.colour === 'bent') t += 0.2;
  if (c.colour === 'wide') t += 0.15;
  return Math.min(1, +t.toFixed(2));
}

// Feelings: the Natyashastra rasa each chord tends to carry, with a bhava
// word. Tendencies from how songs use them, not rules; you can re-tag any.
export function rasaOf(chords, i) {
  const c = chords[i], fam = c.role.family, col = c.colour;
  if (col === 'tight') return { rasa: 'bhayanaka', bhava: 'shanka', word: 'apprehension' };
  if (col === 'wide') return { rasa: 'adbhuta', bhava: 'vismaya', word: 'astonishment' };
  if (col === 'bent' || col === 'odd') return { rasa: 'adbhuta', bhava: 'moha', word: 'bewilderment' };
  // the chord a half step above Sa (komal re): heavy, dark pull down into Sa
  if (c.root === 1) return { rasa: 'bhayanaka', bhava: 'bhaya', word: 'dread' };
  if (i === 0) return col === 'dark' ? { rasa: 'karuna', bhava: 'vishada', word: 'weight, gravity' } : { rasa: 'shanta', bhava: 'dhriti', word: 'steadiness' };
  if (fam === 'home') return col === 'dark' ? { rasa: 'karuna', bhava: 'shoka', word: 'tender sorrow' } : { rasa: 'shringara', bhava: 'rati', word: 'warmth' };
  if (fam === 'away') return col === 'dark' ? { rasa: 'karuna', bhava: 'smriti', word: 'remembering' } : { rasa: 'shringara', bhava: 'autsukya', word: 'eager longing' };
  // pull
  if (c.root === 10) return { rasa: 'vira', bhava: 'garva', word: 'pride, swagger' };
  if (c.root === 6) return { rasa: 'adbhuta', bhava: 'vibodha', word: 'lift, awakening' };
  return col === 'dark' ? { rasa: 'adbhuta', bhava: 'vitarka', word: 'pondering, unresolved' } : { rasa: 'vira', bhava: 'utsaha', word: 'drive' };
}

// Same notes, Sa moved: which thaats are this one read from another swara.
export function relatives(notes) {
  const key = n => [...n].sort((a, b) => a - b).join(',');
  const out = [];
  for (let k = 1; k < 7; k++) {
    const sa = notes[k];
    const moved = notes.map(n => (n - sa + 12) % 12);
    const t = THAATS.find(x => key(x.notes) === key(moved));
    if (t) out.push({ thaat: t.name, saAt: sa });
  }
  return out;
}

// Same Sa, another thaat: which swaras differ, and which chords change colour.
export function compareThaats(aNotes, bNotes) {
  const notes = [];
  for (let i = 0; i < 7; i++) if (aNotes[i] !== bNotes[i]) notes.push({ place: i, from: aNotes[i], to: bNotes[i] });
  const A = thaatChords(aNotes), B = thaatChords(bNotes);
  const chords = [];
  for (let i = 0; i < 7; i++) if (A[i].colour !== B[i].colour || A[i].root !== B[i].root) chords.push({ i, from: A[i], to: B[i] });
  return { notes, chords };
}

// Familiar progressions, by place in the thaat. `home` is the thaat where the
// path sounds most like itself; any path can be played in any thaat.
export const PATHS = [
  { id: 'classic', name: 'Home, away, pull, home', seq: [0, 3, 4, 0], home: 'Bilawal', feel: 'the plain story: leave, build tension, return. Countless folk songs, hymns and rock songs.' },
  { id: 'four', name: 'The four-chord loop', seq: [0, 4, 5, 3], home: 'Bilawal', feel: 'home, pull, shadow home, away. Hopeful with an ache in the middle.' },
  { id: 'shadow', name: 'Shadow loop', seq: [0, 5, 3, 4], home: 'Bilawal', feel: 'home slides into its shadow, then away and pull. Nostalgic.' },
  { id: 'longway', name: 'The long way home', seq: [1, 4, 0], home: 'Bilawal', feel: 'soft away, pull, home. Each chord leans into the next.' },
  { id: 'circle', name: 'Round the circle', seq: [0, 3, 6, 2, 5, 1, 4, 0], home: 'Bilawal', feel: 'every chord falls a Pa-to-Sa step into the next, all the way home.' },
  { id: 'komalni', name: 'Komal ni loop', seq: [0, 6, 3, 0], home: 'Khamaj', feel: 'home, the komal ni chord, away, home. Open, swaggering, a lot of rock.' },
  { id: 'kafivamp', name: 'Kafi swing', seq: [0, 3], home: 'Kafi', feel: 'a dark home and a bright away. Earthy and playful; stay on it as long as you like.' },
  { id: 'descent', name: 'The descent', seq: [0, 6, 5, 4], home: 'Asavari', feel: 'stepping down from home to the pull. Serious, inevitable.' },
  { id: 'lift', name: 'Tivra lift', seq: [0, 1], home: 'Kalyan', feel: "home and the bright Re chord: tivra Ma' makes it float upward. Dreamlike." },
  { id: 'fall', name: 'Komal re fall', seq: [0, 1, 0], home: 'Bhairavi', feel: 'home and the chord a half step above. Dark, heavy, ancient.' },
  { id: 'minorpull', name: 'Dark home, its pull', seq: [0, 3, 6, 0], home: 'Asavari', feel: 'with no shuddha Ni, the pull comes from the komal ni chord instead.' },
];

// The thaat a raga belongs to, or null.
export function thaatOfRaga(info, raga) {
  return (info[raga] && info[raga].thaat) || null;
}

// Does a heard chord (Western pitch classes) match the chord we want?
// The root must match and the chord's 3rd must be there (or its 5th, for a power chord).
export function heardMatches(heardPcs, heardRoot, want, saPc) {
  const toSa = p => ((p - saPc) % 12 + 12) % 12;
  const h = new Set(heardPcs.map(toSa));
  if (toSa(heardRoot) !== want.root) return false;
  return h.has(want.tones[1]) || (h.size === 2 && h.has(want.tones[2]));
}

// Notes to sound for a chord. sa: Sa's MIDI note. A bass root, then the chord
// spread around the middle octave, low to high.
export function voicing(ch, sa) {
  const bass = sa - 12 + ch.root;
  const up = ch.tones.map(t => sa + t + (t < ch.root ? 12 : 0));
  const top = sa + ch.root + 12;
  return [bass, ...up.sort((a, b) => a - b), top];
}

// ---------- shapes: where to put the fingers, and how they move ----------
// A guitar shape: frets[s] for each string from the lowest (null = not played).
// pcs: the chord's notes as MIDI pitch classes, rootPc its root, open: the
// open strings' MIDI notes. Every playable shape within maxFret, best first.
export function guitarShapes(pcs, rootPc, open, maxFret = 15) {
  const out = [], seen = new Set();
  const ok = (s, f) => pcs.includes((open[s] + f) % 12);
  for (let base = 0; base <= maxFret - 3; base++) {
    // each string: one fret inside [base, base+3], or open when near the nut, or silent
    const opts = open.map((_, s) => {
      const o = [null];
      if (base <= 2 && ok(s, 0)) o.push(0);
      for (let f = Math.max(1, base); f <= Math.min(maxFret, base + 3); f++) if (ok(s, f)) o.push(f);
      return o;
    });
    const pick = new Array(open.length);
    const walk = s => {
      if (s === open.length) { consider(pick.slice()); return; }
      for (const f of opts[s]) { pick[s] = f; walk(s + 1); }
    };
    const consider = frets => {
      const on = frets.map((f, s) => (f == null ? -1 : s)).filter(s => s >= 0);
      if (on.length < 3) return;
      // silent strings only below the shape, never in its middle
      if (on[on.length - 1] - on[0] + 1 !== on.length) return;
      // the lowest sounding note is the root
      if ((open[on[0]] + frets[on[0]]) % 12 !== rootPc) return;
      const have = new Set(on.map(s => (open[s] + frets[s]) % 12));
      if (!pcs.every(p => have.has(p))) return;
      const fretted = on.map(s => frets[s]).filter(f => f > 0);
      const lo = fretted.length ? Math.min(...fretted) : 0, hi = fretted.length ? Math.max(...fretted) : 0;
      if (hi - lo > 3) return;
      // fingers: a barre at the lowest fret counts as one
      const atLo = fretted.filter(f => f === lo).length;
      const fingers = fretted.length - (atLo > 1 ? atLo - 1 : 0);
      if (fingers > 4) return;
      const key = frets.join(',');
      if (seen.has(key)) return;
      seen.add(key);
      const score = on.length * 2 - (hi - lo) - (fingers > 3 ? 1 : 0) + (lo === 0 && fretted.length ? 0.5 : 0) - (atLo > 1 ? 0.5 : 0);
      out.push({ frets, on: on.length, lo, hi, fingers, barre: atLo > 1 ? lo : null, score, at: fretted.length ? (lo + hi) / 2 : 0 });
    };
    walk(0);
  }
  return out.sort((a, b) => b.score - a.score);
}

// How far the hand moves from shape a to shape b: fret changes on strings
// both play, plus strings that start or stop, plus the jump of the whole hand.
export function shapeMove(a, b) {
  let d = 0;
  for (let s = 0; s < a.frets.length; s++) {
    const x = a.frets[s], y = b.frets[s];
    if (x == null && y == null) continue;
    if (x == null || y == null) d += 1.5;
    else d += Math.abs(x - y);
  }
  return d + 1.5 * Math.abs(a.at - b.at);
}

// The best shape near a place on the neck (0 = open position).
export function shapeNear(shapes, at) {
  let best = null, bs = -Infinity;
  for (const s of shapes) { const v = s.score - 0.8 * Math.abs(s.at - at); if (v > bs) { bs = v; best = s; } }
  return best;
}
// The shape for the next chord that keeps the hand closest to `from`.
export function shapeLinked(shapes, from) {
  let best = null, bs = Infinity;
  for (const s of shapes) { const v = shapeMove(from, s) - 0.6 * s.score; if (v < bs) { bs = v; best = s; } }
  return best;
}

// Per string, what each finger does going from shape a to shape b.
export function stringMoves(a, b, open) {
  return a.frets.map((x, s) => {
    const y = b.frets[s];
    if (x == null && y == null) return null;
    if (x == null) return { s, to: y, kind: 'starts' };
    if (y == null) return { s, from: x, kind: 'stops' };
    const d = (open[s] + y) - (open[s] + x);
    return { s, from: x, to: y, d, kind: d === 0 ? 'stays' : Math.abs(d) <= 2 ? 'steps' : 'jumps' };
  });
}

// Keyboard: a close voicing (three notes inside an octave) for chord tones
// (swara indices) around Sa, and the voicing of the next chord that moves
// the fingers least, with each note's move.
export function keyVoicings(tones, sa) {
  const out = [];
  for (let inv = 0; inv < 3; inv++) {
    const order = [...tones.slice(inv), ...tones.slice(0, inv)];
    for (let start = sa - 12; start < sa + 12; start++) {
      if (((start - sa) % 12 + 12) % 12 !== order[0]) continue;
      const v = [start];
      for (let k = 1; k < order.length; k++) { let n = v[k - 1] + 1; while (((n - sa) % 12 + 12) % 12 !== order[k]) n++; v.push(n); }
      if (v[v.length - 1] - v[0] < 12 && v[0] >= sa - 7 && v[v.length - 1] <= sa + 19) out.push(v);
    }
  }
  return out;
}
export function keyLinked(from, tones, sa) {
  let best = null, bd = Infinity;
  for (const v of keyVoicings(tones, sa)) {
    const d = v.reduce((t, n, k) => t + Math.abs(n - from[k]), 0);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
export function keyStart(ch, sa) {
  // root position with the root on or just above Sa
  return keyVoicings(ch.tones, sa).find(v => ((v[0] - sa) % 12 + 12) % 12 === ch.root && v[0] >= sa) || keyVoicings(ch.tones, sa)[0];
}
export const keyMoves = (a, b) => a.map((n, k) => ({ from: n, to: b[k], d: b[k] - n }));
