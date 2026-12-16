// Dimensions and the value of a node on each one. No DOM, no three.js:
// tested in tests/kmap.test.mjs.
import { RASAS, RASA, KINDS, swaraName } from './glossary.js';

const DAY = 86400000;
const fmtDay = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export const BUILTIN_DIMS = [
  { id: 'time', name: 'time', kind: 'measured', auto: true, tick: fmtDay },
  { id: 'pitch', name: 'pitch centre', min: -5, max: 17, kind: 'measured', tick: (v) => swaraName(Math.round(v)) },
  { id: 'rasa', name: 'strongest rasa', min: 0, max: 8, kind: 'rasa', tick: (v) => RASAS[Math.round(v)]?.id ?? '' },
  { id: 'raga', name: 'raga closeness', min: 0, max: 1, kind: 'measured' },
  { id: 'cycle', name: 'cycle length', min: 3, max: 16, unit: 'matras', kind: 'measured' },
  { id: 'layers', name: 'layering', min: 1, max: 4, kind: 'measured' },
  { id: 'bright', name: 'brightness', min: 0, max: 1, kind: 'measured' },
  { id: 'loud', name: 'loudness', min: 0, max: 1, kind: 'measured' },
  { id: 'intensity', name: 'intensity', min: 1, max: 10, kind: 'set', builtin: true },
  { id: 'prahar', name: 'time of day', min: 1, max: 8, unit: 'prahar', kind: 'measured' },
  ...RASAS.map((r) => ({ id: 'r_' + r.id, name: r.id, min: 0, max: 1, kind: 'rasaw', rasa: r.id })),
  { id: 'kind', name: 'kind', kind: 'cat', min: 0, max: 9 },
];
export const STARTER_DIMS = [{ id: 'tension', name: 'tension', kind: 'formula', formula: '(1 - raga) * intensity', min: 0, max: 10 }];

// Builds the dimension list: built-in ones, then yours. Time stretches to fit your nodes.
export function makeDims(user, nodes) {
  const times = nodes.map((n) => n.v?.time).filter((t) => Number.isFinite(t));
  const t0 = times.length ? Math.min(...times) : Date.now() - 7 * DAY, t1 = times.length ? Math.max(...times) : Date.now();
  const pad = Math.max(DAY / 2, (t1 - t0) * .04);
  const dims = BUILTIN_DIMS.map((d) => (d.auto ? { ...d, min: t0 - pad, max: t1 + pad } : { ...d }));
  const at = dims.findIndex((d) => d.kind === 'rasaw');
  dims.splice(at, 0, ...user.map((d) => ({ ...d })));
  return dims;
}

const SAFE = /^[\w\s.+\-*/()]*$/;
export function compileFormula(src, dims) {
  const ids = dims.filter((d) => d.kind !== 'formula' && d.kind !== 'cat').map((d) => d.id);
  if (!SAFE.test(src || '')) return null;
  const words = (src.match(/[A-Za-z_]\w*/g) || []);
  if (!words.length || words.some((w) => !ids.includes(w))) return null;
  try {
    const f = new Function(...ids, '"use strict"; return (' + src + ');');
    const t = f(...ids.map(() => 1));
    if (typeof t !== 'number') return null;
    return { f, ids, uses: [...new Set(words)] };
  } catch { return null; }
}

const MEAS = ['pitch', 'raga', 'cycle', 'layers', 'bright', 'loud', 'intensity', 'prahar'];

export function createValues(dims, byId) {
  const D = Object.fromEntries(dims.map((d) => [d.id, d]));
  const cache = new Map();
  function val(n, id) {
    const d = D[id];
    if (!d || !n) return undefined;
    if (id === 'rasa') {
      let best = -1, bv = 0;
      for (const [k, w] of Object.entries(n.v?.r || {})) if (w > bv && RASA[k]) { bv = w; best = RASA[k].i; }
      return best < 0 ? undefined : best;
    }
    if (id === 'kind') return Object.keys(KINDS).indexOf(n.kind);
    if (d.kind === 'rasaw') return Object.keys(n.v?.r || {}).length ? (n.v.r[d.rasa] || 0) : undefined;
    if (d.kind === 'formula') {
      let c = cache.get(d.id);
      if (!c || c.src !== d.formula) { c = { src: d.formula, c: compileFormula(d.formula, dims) }; cache.set(d.id, c); }
      if (!c.c) return undefined;
      const args = c.c.ids.map((k) => (c.c.uses.includes(k) ? val(n, k) : 0));
      if (c.c.uses.some((u) => args[c.c.ids.indexOf(u)] === undefined)) return undefined;
      const r = c.c.f(...args);
      return Number.isFinite(r) ? r : undefined;
    }
    if (d.kind === 'axis') return poleVal(n, d);
    const x = n.v?.[id];
    return Number.isFinite(x) ? x : undefined;
  }
  function norm(n, id) {
    const v = val(n, id), d = D[id];
    if (v === undefined || !d) return undefined;
    return Math.max(0, Math.min(1, (v - d.min) / ((d.max - d.min) || 1)));
  }
  function vec(n) { return [...MEAS.map((k) => norm(n, k) ?? .5), ...RASAS.map((r) => n.v?.r?.[r.id] || 0)]; }
  function poleVal(n, d) {
    const a = byId[d.a], b = byId[d.b];
    if (!a || !b) return undefined;
    const v = vec(n), va = vec(a), vb = vec(b);
    const da = Math.hypot(...v.map((x, i) => x - va[i])), db = Math.hypot(...v.map((x, i) => x - vb[i]));
    return da + db === 0 ? .5 : db / (da + db);
  }
  // the dimensions on which these nodes differ most ("what pulls them apart")
  function spreadFor(ids) {
    const out = [];
    for (const d of dims) {
      if (d.kind === 'cat') continue;
      const vs = ids.map((id) => norm(byId[id], d.id)).filter((x) => x !== undefined);
      if (vs.length < 2) continue;
      out.push([d, Math.max(...vs) - Math.min(...vs)]);
    }
    return out.sort((a, b) => b[1] - a[1]).slice(0, 4).filter((x) => x[1] > .15);
  }
  return { D, val, norm, spreadFor };
}
