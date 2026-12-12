// Run with: node tests/pattern.test.mjs
import assert from 'node:assert/strict';
import { scaleBeats, beatPos, beatTime, makeGrid, applyFixes, cycleSummaries, sections, groupsFor, withSteps } from '../web/js/pattern-model.js';

const beats = Array.from({ length: 70 }, (_, i) => 1 + i * 0.5);
// positions and times round-trip, and extend past both ends
for (const t of [0.2, 1, 7.3, 40, 60]) assert.ok(Math.abs(beatTime(beats, beatPos(beats, t)) - t) < 1e-9);
assert.equal(scaleBeats(beats, 2).length, 139);
assert.equal(scaleBeats(beats, 0.5).length, 35);

// 7-beat cycles with sam on beat 2
const g = makeGrid(beats, 7, 2, 4, 36, 0);
assert.equal(g.cycles.find(c => c.n === 1).t0, beats[2]);
const w = g.where(beats[2 + 7 + 3] + 0.125);
assert.equal(g.cycles[w.c].n, 2);
assert.ok(Math.abs(w.m - 3.25) < 1e-9);
assert.ok(Math.abs(g.timeAt(w.c, w.m) - (beats[12] + 0.125)) < 1e-9);

// fixes: move, remove, add
const hits = [[2, 'snare', 0.8, 0.1, 200], [2.5, 'kick', 0.9, 0.2, 60], [3, 'hihat', 0.4, 0.05, 0]];
const fixed = applyFixes(hits, [{ t: 2, from: 'snare', to: 'tom_hi' }, { t: 3, from: 'hihat', to: null }, { t: 3.5, from: '', to: 'bell', s: 0.6 }]);
assert.deepEqual(fixed.map(h => h.lane), ['tom_hi', 'kick', 'bell']);

// sections: the same groove gets the same letter, a new one the next letter
const lanes = ['kick', 'snare'];
const hh = [];
for (let c = 0; c < 6; c++) for (let m = 0; m < 7; m++) {
  const t = beatTime(beats, 2 + c * 7 + m);
  if (c < 3 ? m === 0 || m === 3 : m === 1 || m === 5) hh.push({ t, lane: c < 3 ? 'kick' : 'snare', s: 1 });
}
const sums = cycleSummaries(g, hh, {}, {}, lanes, [], beats);
const sec = sections(sums, []).map(s => s.letter);
const one = g.cycles.findIndex(c => c.n === 1);
assert.deepEqual(sec.slice(one, one + 6), ['A', 'A', 'A', 'B', 'B', 'B']);

assert.deepEqual(groupsFor(7, null).groups, [4, 3]);
assert.deepEqual(groupsFor(10, { matras: 10, groups: [2, 3, 2, 3], marks: ['X', '2', '0', '3'] }).groups, [2, 3, 2, 3]);
assert.deepEqual(withSteps([[0, 0.5, 50, -20], [0.6, 0.5, 57, -20], [5, 0.5, 55, -20]]).map(n => n.step), [null, 7, null]);
console.log('pattern ok');
