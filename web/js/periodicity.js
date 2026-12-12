// Finds the periodicities in a list of strikes: the pulse, the cycle, and
// other layers running across them. Pure function, no DOM, so it can be tested.
const RATE = 100;   // Hz

export function analysePeriods(onsets, now, windowS = 30, maxCycle = 12) {
  const recent = onsets.filter(o => o.t > now - windowS && o.t <= now);
  if (recent.length < 6) return null;
  const n = Math.round(windowS * RATE);
  const sig = new Float32Array(n);
  for (const o of recent) {
    const i = Math.floor((o.t - (now - windowS)) * RATE);
    for (let d = -3; d <= 3; d++) {
      const j = i + d;
      if (j >= 0 && j < n) sig[j] += (0.3 + o.strength) * Math.exp(-(d * d) / 4);
    }
  }
  // only the span that actually has playing in it counts
  const first = Math.max(0, Math.floor((recent[0].t - (now - windowS)) * RATE) - 5);
  const span = n - first;
  let e0 = 0; for (let i = first; i < n; i++) e0 += sig[i] * sig[i];
  if (e0 <= 0) return null;
  const maxLag = Math.min(maxCycle * RATE, Math.floor(span * 0.6));
  if (maxLag < 40) return null;
  const ac = new Float32Array(maxLag + 2);
  for (let lag = 15; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = first; i + lag < n; i++) s += sig[i] * sig[i + lag];
    ac[lag] = (s / e0) * (span / (span - lag));
  }
  const peaks = [];
  for (let lag = 16; lag <= maxLag; lag++) {
    if (ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1] && ac[lag] > 0.1) {
      // parabolic refinement
      const a = ac[lag - 1], b = ac[lag], c = ac[lag + 1];
      const den = a - 2 * b + c;
      const shift = Math.abs(den) > 1e-9 ? 0.5 * (a - c) / den : 0;
      peaks.push({ period: (lag + Math.max(-1, Math.min(1, shift))) / RATE, v: b });
    }
  }
  if (!peaks.length) return null;
  const vmax = Math.max(...peaks.map(p => p.v));

  // pulse: the shortest period that is nearly as strong as the strongest short one
  const short = peaks.filter(p => p.period >= 0.18 && p.period <= 1.2);
  let pulse = 0;
  if (short.length) {
    const sm = Math.max(...short.map(p => p.v));
    pulse = short.find(p => p.v >= 0.8 * sm).period;
  }

  // cycle: look at the accents on the pulse grid. Every multiple of the pulse
  // is equally periodic, so the cycle shows up in *which* strikes are strong
  // and which slots are empty, not in the strike train itself.
  let cycle = 0;
  const layers = [];
  if (pulse) {
    let sx = 0, sy = 0;
    for (const o of recent) { const a = 2 * Math.PI * o.t / pulse; sx += Math.cos(a); sy += Math.sin(a); }
    const phase = Math.atan2(sy, sx) / (2 * Math.PI) * pulse;
    const t0 = recent[0].t;
    const slots = [];
    for (const o of recent) {
      const i = Math.round((o.t - phase) / pulse) - Math.round((t0 - phase) / pulse);
      if (Math.abs((o.t - phase) / pulse - Math.round((o.t - phase) / pulse)) > 0.3) continue; // off the grid
      slots[i] = (slots[i] || 0) + 0.3 + o.strength;
    }
    const N = slots.length;
    const x = Array.from({ length: N }, (_, i) => slots[i] || 0);
    const mean = x.reduce((a, b) => a + b, 0) / N;
    const xm = x.map(v => v - mean);
    const e = xm.reduce((a, b) => a + b * b, 0);
    const kMax = Math.min(32, Math.floor(N / 2));
    const acc = [];
    if (e > 1e-6) {
      for (let k = 2; k <= kMax; k++) {
        let s = 0; for (let i = 0; i + k < N; i++) s += xm[i] * xm[i + k];
        acc[k] = (s / e) * (N / (N - k));
      }
      let best = 0;
      for (let k = 2; k <= kMax; k++) if (acc[k] > 0.15 && (!best || acc[k] > acc[best] * 1.03)) best = k;
      if (best) {
        cycle = best * pulse;
        const amax = acc[best];
        // a pattern that repeats every `best` slots correlates with itself at
        // k the same way it does at k mod best; anything well above that is a
        // second layer running across the cycle
        const expected = k => { const r = k % best; return r === 0 ? amax : (acc[r] ?? acc[best + r] ?? 0); };
        const ks = [];
        for (let k = 2; k <= kMax; k++) {
          if (k === best || !(acc[k] > 0.12)) continue;
          if (!(acc[k] >= (acc[k - 1] ?? -1) && acc[k] >= (acc[k + 1] ?? -1))) continue;
          if (acc[k] - expected(k) < 0.2 * amax) continue;
          ks.push(k);
        }
        ks.sort((a, b) => acc[b] - acc[a]);
        for (const k of ks) {
          if (ks.some(j => j < k && k % j === 0 && acc[j] >= 0.8 * acc[k])) continue;  // its shorter self is there
          if (layers.length >= 2) break;
          if (best % k === 0 || k % best === 0) continue;   // just a division or a repeat of the cycle
          if (layers.some(l => l.k % k === 0 || k % l.k === 0)) continue;
          layers.push({ k, period: k * pulse, presence: Math.min(1, (acc[k] - expected(k)) / amax + 0.3) });
        }
      }
    }
  }
  // off-grid layers: strong strike periods that don't sit on the pulse grid (true cross-rhythm)
  for (const p of peaks.slice().sort((a, b) => b.v - a.v)) {
    if (layers.length >= 3 || p.v < 0.5 * vmax) break;
    if (!pulse || p.period < 0.25 || p.period > pulse * 4) continue;
    const r = p.period / pulse;
    if (Math.abs(r - Math.round(r)) < 0.15) continue;
    if (layers.some(l => { const q = Math.max(l.period, p.period) / Math.min(l.period, p.period); return Math.abs(q - Math.round(q)) < 0.08; })) continue;
    layers.push({ period: p.period, presence: Math.min(1, p.v / vmax), offGrid: true });
  }
  return { pulse, cycle, layers, peaks };
}
