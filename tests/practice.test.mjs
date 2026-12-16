import assert from 'node:assert/strict';
import { swaraOf, octaveOf, nameOf, stepWords, ragaWalk, matches, makeQuestion, Tally, westernOf, KEYMAP } from '../web/js/practice-model.js';

const sa = 50; // D3
assert.equal(swaraOf(50, sa), 0);
assert.equal(swaraOf(54, sa), 4);       // F#3 = Ga
assert.equal(swaraOf(45, sa), 7);       // A2 = mandra Pa
assert.equal(octaveOf(45, sa), -1);
assert.equal(octaveOf(62, sa), 1);
assert.equal(westernOf(40), 'E2');
assert.equal(nameOf(54, sa, 'swara'), 'Ga');
assert.equal(nameOf(54, sa, 'western'), 'F#3');
assert.equal(nameOf(54, sa, 'both'), 'Ga · F#3');
assert.equal(nameOf(62, sa, 'swara'), 'Ṡa');
assert.equal(stepWords(50, 54), 'up 4');
assert.equal(stepWords(57, 56), 'down 1');
assert.equal(stepWords(50, 62), 'up an octave');
assert.equal(stepWords(50, 65), 'up an octave and 3');
assert.equal(stepWords(50, 50), 'same note');

const yaman = [0, 2, 4, 6, 7, 9, 11];
const walk = ragaWalk(new Set(yaman), sa);
assert.deepEqual(walk, [50, 52, 54, 56, 57, 59, 61, 62, 61, 59, 57, 56, 54, 52, 50]);

assert.ok(matches(66, 54, sa, true), 'Ga an octave up counts with any octave');
assert.ok(!matches(66, 54, sa, false));
assert.ok(matches(54, 54, sa, false));

// questions stay in the pool, in range, and don't repeat the last one
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (const mode of ['find', 'name', 'ear', 'steps']) {
  let prev = null;
  for (let i = 0; i < 300; i++) {
    const q = makeQuestion(mode, { pool: yaman, saMidi: sa, range: [40, 76], avoid: prev, rnd });
    assert.ok(yaman.includes(swaraOf(q.target, sa)), `${mode}: in the raga`);
    assert.ok(q.target >= 40 && q.target <= 76);
    assert.notEqual(q.target, prev, `${mode}: no repeat`);
    if (mode === 'steps') { assert.ok(yaman.includes(swaraOf(q.start, sa))); assert.ok(Math.abs(q.target - q.start) <= 12 && q.target !== q.start); }
    prev = q.target;
  }
}
// a pentatonic raga with a narrow range still makes questions
const q = makeQuestion('find', { pool: [0, 3, 5, 8, 10], saMidi: sa, range: [50, 55], rnd });
assert.ok([50, 53, 55].includes(q.target));

const t = new Tally();
t.add(true); t.add(true); t.add(false); t.add(true);
assert.equal(t.text(), '3 of 4 first try · run 1 (best 2)');
assert.equal(KEYMAP[0], 'a'); assert.equal(KEYMAP[7], 'g'); assert.equal(KEYMAP[12], 'k');
console.log('practice: all passed');
for (let i = 0; i < 100; i++) for (const mode of ['find', 'name']) assert.notEqual(swaraOf(makeQuestion(mode, { pool: yaman, saMidi: sa, range: [40, 76], rnd }).target, sa), 0, 'Sa is never asked');
console.log('practice: Sa check passed');
