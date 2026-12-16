// Run with: node tests/kmap.test.mjs
// Knowledge map parts that run without a browser: physics, values and formulas, word suggestions.
import assert from 'node:assert/strict';
import { Physics, collide } from '../web/js/map/physics.js';
import { BUILTIN_DIMS, STARTER_DIMS, compileFormula, createValues, makeDims } from '../web/js/map/values.js';
import { suggestFor, lev } from '../web/js/map/glossary.js';

const v = (x, y, z) => ({ x, y, z });
// physics: two nodes wanting the same place end up touching, not overlapping, and then rest
{
  const ns = [0, 1, 2].map((i) => ({ _id: i, r: 2, pos: v(i * .01, 0, 0), vel: v(0, 0, 0), target: v(0, 0, 0), pinned: false }));
  const ph = new Physics();
  let steps = 0; while (ph.step(ns) && steps < 5000) steps++;
  assert.ok(ph.settled, 'settles');
  for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
    const d = Math.hypot(ns[a].pos.x - ns[b].pos.x, ns[a].pos.y - ns[b].pos.y, ns[a].pos.z - ns[b].pos.z);
    assert.ok(d > 3.9, `nodes ${a},${b} apart (${d.toFixed(2)})`);
  }
  assert.equal(ph.step(ns), false, 'a resting map does no work');
}
// a pinned node never moves; a free node is pushed off it
{
  const p = { _id: 0, r: 2, pos: v(0, 0, 0), vel: v(0, 0, 0), target: v(0, 0, 0), pinned: true };
  const f = { _id: 1, r: 2, pos: v(1, 0, 0), vel: v(0, 0, 0), target: v(1, 0, 0), pinned: false };
  const ph = new Physics(); for (let i = 0; i < 400; i++) ph.step([p, f]);
  assert.deepEqual(p.pos, v(0, 0, 0));
  assert.ok(f.pos.x > 3.5);
}
// many nodes: the grid keeps collisions cheap
{
  const ns = Array.from({ length: 2000 }, (_, i) => ({ _id: i, r: 1, pos: v(Math.random() * 120, Math.random() * 80, Math.random() * 80), vel: v(0, 0, 0) }));
  const t = performance.now(); for (let i = 0; i < 10; i++) collide(ns); const ms = (performance.now() - t) / 10;
  assert.ok(ms < 30, `collide 2000 nodes in ${ms.toFixed(1)} ms`);
}
// formulas: only known dimension names and arithmetic
{
  const dims = makeDims([...STARTER_DIMS], []);
  assert.ok(compileFormula('(1 - raga) * intensity', dims));
  assert.equal(compileFormula('alert(1)', dims), null);
  assert.equal(compileFormula('raga.constructor', dims), null);
  assert.equal(compileFormula('nosuch * 2', dims), null);
  const { val } = createValues(dims, {});
  const n = { kind: 'moment', v: { raga: 0.25, intensity: 8, r: { karuna: 1, shanta: .4 } } };
  assert.equal(val(n, 'tension'), 6);
  assert.equal(val(n, 'rasa'), 2);                   // karuna is the third rasa
  assert.equal(val({ kind: 'note', v: {} }, 'tension'), undefined);   // missing values stay missing
}
// suggestions: misspelt free words still find a bhava; learned words come first
{
  assert.equal(lev('restless', 'restles'), 1);
  assert.ok(suggestFor('restles').length > 0);
  assert.equal(suggestFor('restles', { restles: 'autsukya' })[0], 'autsukya');
  assert.deepEqual(suggestFor('ab'), []);
}
assert.ok(BUILTIN_DIMS.some((d) => d.id === 'pitch'));
console.log('kmap tests passed');
