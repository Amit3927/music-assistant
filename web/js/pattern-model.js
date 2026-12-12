// Pattern analyser, the pure part: beat grid, cycles, hits after your fixes,
// sections and per-cycle summaries. No DOM, so it can be tested with node.

export const LANE_COLORS = {
  crash: '#ffd166', china: '#ff9f43', ride: '#e9c46a', hihat: '#c58cff', bell: '#7bdff2', pad: '#9b8cff',
  snare: '#ff5d73', tom_hi: '#5ee0d0', tom_lo: '#3ab5a6', floor: '#2a8c80', kick: '#ff8a3d', gong: '#c792a8',
};
export const LAYER_COLORS = {
  vocals: '#ff7eb6', guitar: '#47d1c3', piano: '#6fb6ff', bass: '#ff9a52', other: '#b8b8d0', you: '#47d1c3', mix: '#dcdcea', drums: '#ff8a3d',
};

// Beats after the tempo choice: x2 puts a beat between each pair, x0.5 keeps every other one.
export function scaleBeats(beats, mul) {
  if (!beats || beats.length < 2 || mul === 1) return beats ? beats.slice() : [];
  if (mul === 2) {
    const out = [];
    for (let i = 0; i < beats.length; i++) { out.push(beats[i]); if (i + 1 < beats.length) out.push((beats[i] + beats[i + 1]) / 2); }
    return out;
  }
  if (mul === 0.5) return beats.filter((_, i) => i % 2 === 0);
  return beats.slice();
}

// Time of beat i for any integer or fractional i, extending steadily past both ends.
export function beatTime(beats, i) {
  const n = beats.length;
  if (n === 0) return i * 0.5;
  if (n === 1) return beats[0] + i * 0.5;
  if (i <= 0) return beats[0] + i * (beats[1] - beats[0]);
  if (i >= n - 1) return beats[n - 1] + (i - (n - 1)) * (beats[n - 1] - beats[n - 2]);
  const k = Math.floor(i);
  return beats[k] + (i - k) * (beats[k + 1] - beats[k]);
}

// Fractional beat position of time t.
export function beatPos(beats, t) {
  const n = beats.length;
  if (n < 2) return n ? (t - beats[0]) / 0.5 : t / 0.5;
  if (t <= beats[0]) return (t - beats[0]) / (beats[1] - beats[0]);
  if (t >= beats[n - 1]) return n - 1 + (t - beats[n - 1]) / (beats[n - 1] - beats[n - 2]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (beats[m] <= t) lo = m; else hi = m; }
  return lo + (t - beats[lo]) / (beats[hi] - beats[lo]);
}

// The grid: cycles of L beats, sam on beat `sam` (mod L), each beat split into `sub` steps.
export function makeGrid(beats, L, sam, sub, duration, start = 0) {
  L = Math.max(1, L | 0);
  const s0 = ((sam % L) + L) % L;
  const first = Math.floor((beatPos(beats, start) - s0) / L);
  const last = Math.floor((beatPos(beats, duration) - s0) / L);
  const cycles = [];
  for (let k = first; k <= last; k++) {
    const b0 = s0 + k * L;
    cycles.push({ n: 0, b0, t0: beatTime(beats, b0), t1: beatTime(beats, b0 + L) });
  }
  // the first cycle that starts with the music is 1; a pickup before it is 0
  const one = Math.max(0, cycles.findIndex(c => c.t0 >= start - 0.05));
  cycles.forEach((c, i) => { c.n = i - one + 1; });
  const g = { beats, L, sam: s0, sub, cycles, first };
  // where a time sits: cycle index (into cycles) and matra position inside it (0..L)
  g.where = t => {
    const p = beatPos(beats, t) - s0;
    const k = Math.floor(p / L);
    return { c: k - first, m: p - k * L };
  };
  g.timeAt = (c, m) => beatTime(beats, s0 + (c + first) * L + m);
  return g;
}

// Your corrections: move a hit to another lane, remove it, or add one.
export function applyFixes(hits, fixes) {
  const out = hits.map(h => ({ t: h[0], lane: h[1], s: h[2], dec: h[3], pitch: h[4] }));
  for (const f of fixes || []) {
    if (!f.from) { if (f.to) out.push({ t: f.t, lane: f.to, s: f.s ?? 0.7, dec: 0, pitch: 0, added: true }); continue; }
    const i = out.findIndex(h => h.lane === f.from && Math.abs(h.t - f.t) < 0.02 && !h.gone);
    if (i < 0) continue;
    if (f.to) { out[i].lane = f.to; out[i].fixed = true; } else out[i].gone = true;
  }
  return out.filter(h => !h.gone).sort((a, b) => a.t - b.t);
}

// Per cycle: lane strengths per step, note pitch classes per layer, and layer presence.
export function cycleSummaries(grid, hits, notes, texture, lanes, layers, origBeats) {
  const { L, sub, cycles } = grid;
  const steps = L * sub;
  const sums = cycles.map(() => ({ lane: {}, vec: new Float32Array(lanes.length * steps), pcs: {}, on: {} }));
  const li = Object.fromEntries(lanes.map((l, i) => [l, i]));
  for (const h of hits) {
    const w = grid.where(h.t);
    const c = sums[w.c];
    if (!c) continue;
    c.lane[h.lane] = (c.lane[h.lane] || 0) + h.s;
    const st = Math.min(steps - 1, Math.round(w.m * sub));
    if (li[h.lane] != null) c.vec[li[h.lane] * steps + st] += h.s;
  }
  for (const name of layers) {
    for (const nt of notes[name] || []) {
      const w = grid.where(nt[0]);
      const c = sums[w.c];
      if (!c) continue;
      const pcs = c.pcs[name] || (c.pcs[name] = new Float32Array(12));
      pcs[((Math.round(nt[2]) % 12) + 12) % 12] += nt[1];
    }
    const tx = texture[name];
    if (!tx || !origBeats) continue;
    // texture is per beat of the analysis grid; place each by its time
    const acc = cycles.map(() => [0, 0]);
    for (let b = 0; b < tx.on.length && b < origBeats.length; b++) {
      const a = acc[grid.where(origBeats[b] + 1e-4).c];
      if (a) { a[0] += tx.on[b]; a[1]++; }
    }
    acc.forEach((a, ci) => { sums[ci].on[name] = a[1] ? a[0] / a[1] : 0; });
  }
  return sums;
}

const cos = (a, b) => {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : (aa === bb ? 1 : 0);
};

// Sections: cycles that sound alike get the same letter; a near match gets a dash (A').
export function sections(sums, layers) {
  const reps = [];
  const out = [];
  for (const c of sums) {
    const v = [...c.vec];
    for (const name of layers) {
      const p = c.pcs[name];
      for (let k = 0; k < 12; k++) v.push(p ? p[k] * 0.5 : 0);
      v.push((c.on[name] || 0) * 2);
    }
    const quiet = v.every(x => x === 0);
    if (quiet) { out.push({ letter: '·', sim: 0 }); continue; }
    let best = -1, bestS = 0;
    reps.forEach((r, i) => { const s = cos(v, r); if (s > bestS) { bestS = s; best = i; } });
    if (best >= 0 && bestS >= 0.82) out.push({ letter: String.fromCharCode(65 + best), sim: bestS });
    else if (best >= 0 && bestS >= 0.65) out.push({ letter: String.fromCharCode(65 + best) + '′', sim: bestS });
    else if (reps.length < 26) { reps.push(v); out.push({ letter: String.fromCharCode(64 + reps.length), sim: 1 }); }
    else out.push({ letter: '?', sim: bestS });
  }
  return out;
}

// Vibhag groups for a cycle length: the chosen taal's, else a plain split.
export function groupsFor(L, taal) {
  if (taal && taal.matras === L) return { groups: taal.groups, marks: taal.marks };
  if (L % 4 === 0) return { groups: Array(L / 4).fill(4), marks: null };
  if (L % 3 === 0) return { groups: Array(L / 3).fill(3), marks: null };
  if (L === 5) return { groups: [3, 2], marks: null };
  if (L === 7) return { groups: [4, 3], marks: null };
  return { groups: [L], marks: null };
}

// Notes with the step from the previous note of the same layer (semitones).
export function withSteps(list) {
  let prev = null;
  return list.map(n => {
    const midi = Math.round(n[2]);
    const o = { t: n[0], dur: n[1], midi: n[2], loud: n[3], step: prev == null || n[0] - prev.t1 > 1.5 ? null : midi - prev.midi };
    prev = { midi, t1: n[0] + n[1] };
    return o;
  });
}
