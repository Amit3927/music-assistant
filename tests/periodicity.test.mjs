// Run with: node tests/periodicity.test.mjs
import assert from 'node:assert/strict';
import { analysePeriods } from '../web/js/periodicity.js';

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const jit = () => (rand() - 0.5) * 0.02;
const close = (a, b, tol = 0.03) => Math.abs(a - b) <= tol;

// 7-pulse accent cycle (3+2+2), every pulse struck
{
  const acc = [1, 0, 0, 1, 0, 1, 0], on = [];
  for (let i = 0; i < 70; i++) on.push({ t: i * 0.42 + jit(), strength: acc[i % 7] ? 1 : 0.4 });
  const r = analysePeriods(on, 70 * 0.42);
  assert.ok(close(r.pulse, 0.42), `pulse ${r.pulse}`);
  assert.equal(Math.round(r.cycle / r.pulse), 7);
  assert.equal(r.layers.length, 0, JSON.stringify(r.layers));
}
// a 7-grouping running across a 16-pulse cycle
{
  const on = [];
  for (let i = 0; i < 150; i++) on.push({ t: i * 0.2 + jit(), strength: Math.min(1, (i % 16 === 0) * 0.6 + (i % 7 === 0) * 0.6 + 0.15) });
  const r = analysePeriods(on, 30);
  assert.ok(close(r.pulse, 0.2), `pulse ${r.pulse}`);
  const ks = [Math.round(r.cycle / r.pulse), ...r.layers.map(l => Math.round(l.period / r.pulse))];
  assert.ok(ks.includes(7) && ks.includes(16), `found ${ks}`);
}
// teentaal-like: 16 matras with a quiet khali and two rests
{
  const pat = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1], on = [];
  for (let c = 0; c < 4; c++) pat.forEach((p, m) => p && on.push({ t: c * 8 + m * 0.5 + jit(), strength: m === 0 ? 1 : m === 8 ? 0.3 : 0.6 }));
  const r = analysePeriods(on, 32);
  assert.ok(close(r.pulse, 0.5));
  assert.equal(Math.round(r.cycle / r.pulse), 16);
}
// too little to say anything
assert.equal(analysePeriods([{ t: 1, strength: 1 }, { t: 2, strength: 1 }], 3), null);
console.log('periodicity: all passed');
