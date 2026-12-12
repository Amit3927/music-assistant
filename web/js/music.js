// Swaras, ragas, taals. Plain pitch positions, no chord theory.

// Komal in lower case, tivra Ma as Ma'. Octaves Bhatkhande style:
// mandra (lower) with a dot below the first letter, taar (upper) with a dot above.
export const SWARA = ['Sa', 're', 'Re', 'ga', 'Ga', 'Ma', "Ma'", 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
export const SWARA_LONG = ['Sa', 'komal Re', 'Re', 'komal Ga', 'Ga', 'Ma', 'tivra Ma', 'Pa', 'komal Dha', 'Dha', 'komal Ni', 'Ni'];
export const WESTERN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// "Pure" positions: simple whole-number ratios to Sa, the way the ear tunes
// against a drone. A fretted guitar sits on the equal grid instead.
export const JUST_RATIO = [1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8];
export const JUST_CENTS = JUST_RATIO.map(r => 1200 * Math.log2(r));
export const EQUAL_CENTS = SWARA.map((_, i) => i * 100);

export const RAGAS = {
  'Free (all 12)': [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  'Bilawal': [0, 2, 4, 5, 7, 9, 11],
  'Yaman': [0, 2, 4, 6, 7, 9, 11],
  'Khamaj': [0, 2, 4, 5, 7, 9, 10, 11],
  'Desh': [0, 2, 4, 5, 7, 9, 10, 11],
  'Kafi': [0, 2, 3, 5, 7, 9, 10],
  'Bhimpalasi': [0, 2, 3, 5, 7, 9, 10],
  'Bageshree': [0, 2, 3, 5, 7, 9, 10],
  'Asavari': [0, 2, 3, 5, 7, 8, 10],
  'Darbari': [0, 2, 3, 5, 7, 8, 10],
  'Bhairavi': [0, 1, 3, 5, 7, 8, 10],
  'Bhairav': [0, 1, 4, 5, 7, 8, 11],
  'Ahir Bhairav': [0, 1, 4, 5, 7, 9, 10],
  'Todi': [0, 1, 3, 6, 7, 8, 11],
  'Purvi': [0, 1, 4, 6, 7, 8, 11],
  'Marwa': [0, 1, 4, 6, 9, 11],
  'Bhupali': [0, 2, 4, 7, 9],
  'Durga': [0, 2, 5, 7, 9],
  'Malkauns': [0, 3, 5, 8, 10],
  'Hamsadhwani': [0, 2, 4, 7, 11],
  'Shivranjani': [0, 2, 3, 7, 9],
  'Jog': [0, 3, 4, 5, 7, 10],
  'Charukeshi': [0, 2, 4, 5, 7, 8, 10],
  'Kirwani': [0, 2, 3, 5, 7, 8, 11],
};

// Taal: matras and vibhag groups, with the clap marks (X = sam, 0 = khali).
export const TAALS = {
  'Discover (from your playing)': null,
  'Teentaal 16': { matras: 16, groups: [4, 4, 4, 4], marks: ['X', '2', '0', '3'] },
  'Jhaptaal 10': { matras: 10, groups: [2, 3, 2, 3], marks: ['X', '2', '0', '3'] },
  'Rupak 7': { matras: 7, groups: [3, 2, 2], marks: ['0', '1', '2'] },
  'Ektaal 12': { matras: 12, groups: [2, 2, 2, 2, 2, 2], marks: ['X', '0', '2', '0', '3', '4'] },
  'Dadra 6': { matras: 6, groups: [3, 3], marks: ['X', '0'] },
  'Keherwa 8': { matras: 8, groups: [4, 4], marks: ['X', '0'] },
  'Pancham Sawari 15': { matras: 15, groups: [3, 4, 4, 4], marks: ['X', '2', '0', '3'] },
  'Odd 5': { matras: 5, groups: [5], marks: ['X'] },
  'Odd 7 (4+3)': { matras: 7, groups: [4, 3], marks: ['X', '2'] },
  'Odd 9 (2+2+2+3)': { matras: 9, groups: [2, 2, 2, 3], marks: ['X', '2', '3', '4'] },
  'Odd 11': { matras: 11, groups: [3, 3, 3, 2], marks: ['X', '2', '3', '4'] },
  'Odd 13': { matras: 13, groups: [4, 4, 5], marks: ['X', '2', '3'] },
};

export const VOICES = [
  { name: 'low', hint: 'thump, dha, ge', color: '#ff8a3d' },
  { name: 'ring', hint: 'strum, na, tin', color: '#47d1c3' },
  { name: 'click', hint: 'knock, ka, te', color: '#c58cff' },
];

export function hzOf(pc, octave = 3) {
  // pc: 0 = C. Octave 3 puts Sa in the middle of the acoustic guitar.
  return 440 * Math.pow(2, (pc + 12 * (octave + 1) - 69) / 12);
}

// Settings shared by every view.
export const state = {
  saPc: 2,            // D
  saOctave: 3,
  raga: 'Yaman',
  allowed: new Set(RAGAS['Yaman']),
  names: 'swara',     // or 'western'
  reference: 'pure',  // or 'equal'
  tolerance: 25,      // cents around a swara that count as "on it"
  listeners: new Set(),
};

export function saHz() { return hzOf(state.saPc, state.saOctave); }

export function onSettings(fn) { state.listeners.add(fn); }
export function settingsChanged() { state.listeners.forEach(fn => fn(state)); }

export function setRaga(name) {
  state.raga = name;
  state.allowed = new Set(RAGAS[name] || RAGAS['Free (all 12)']);
  settingsChanged();
}

export function swaraCents(i) {
  return state.reference === 'pure' ? JUST_CENTS[i] : EQUAL_CENTS[i];
}

// Cents above Sa (any octave span) for a frequency.
export function centsFromSa(f) { return 1200 * Math.log2(f / saHz()); }

// Nearest swara to a pitch: index, octave offset, and the bend in cents
// from that swara's position (pure or equal, per settings).
export function nearest(cents) {
  const oct = Math.floor(cents / 1200);
  const within = cents - oct * 1200;
  let best = 0, bestD = Infinity;
  for (let i = 0; i < 13; i++) {
    const pos = i === 12 ? 1200 : swaraCents(i);
    const d = within - pos;
    if (Math.abs(d) < Math.abs(bestD)) { best = i; bestD = d; }
  }
  let o = oct;
  if (best === 12) { best = 0; o += 1; }
  return { idx: best, octave: o, bend: bestD, inRaga: state.allowed.has(best) };
}

export function label(idx, octave = 0) {
  if (state.names === 'western') {
    const pc = (state.saPc + idx) % 12;
    const oct = state.saOctave + octave + Math.floor((state.saPc + idx) / 12);
    return WESTERN[pc] + oct;
  }
  const base = SWARA[idx];
  if (octave === 0) return base;
  const mark = octave === -1 ? '\u0323' : octave === 1 ? '\u0307' : octave < -1 ? '\u0324' : '\u0308';
  return base.slice(0, 1) + mark + base.slice(1) + (Math.abs(octave) > 2 ? String(octave) : '');
}

// What a harmonic k of a note lands on, as a swara step above that note.
export function cents(v) {
  const r = Math.round(v);
  return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r) + '¢';
}

export function harmonicInterval(k) {
  const c = 1200 * Math.log2(k);
  const within = ((c % 1200) + 1200) % 1200;
  const semi = Math.round(within / 100) % 12;
  return { semi, off: within - semi * 100, octaves: Math.floor(c / 1200 + 1e-6) };
}

// Match a 12-bin pitch profile (relative to Sa) to ragas. Observational only.
export function closestRagas(profile, n = 3) {
  const total = profile.reduce((a, b) => a + b, 0) || 1;
  const p = profile.map(v => v / total);
  const groups = new Map();   // ragas sharing the same notes are listed together
  for (const [name, set] of Object.entries(RAGAS)) {
    if (set.length === 12) continue;
    const key = set.join(',');
    if (!groups.has(key)) groups.set(key, { names: [], set });
    groups.get(key).names.push(name);
  }
  const scores = [];
  for (const { names, set } of groups.values()) {
    const name = names.join(' / ');
    const s = new Set(set);
    let inside = 0, outside = 0, missing = 0;
    for (let i = 0; i < 12; i++) {
      if (s.has(i)) { inside += p[i]; if (p[i] < 0.01) missing += 1; }
      else outside += p[i];
    }
    scores.push({ name, score: inside - 2 * outside - 0.04 * missing });
  }
  scores.sort((a, b) => b.score - a.score);
  return scores.slice(0, n);
}
