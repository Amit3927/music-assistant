import { TUNINGS, midiOf, hzOf, centsTo, nearestString } from '../web/js/tuner.js';
import assert from 'node:assert/strict';
const std = TUNINGS['Standard (E A D G B E)'];
assert.equal(Math.round(hzOf(midiOf('E2')) * 100) / 100, 82.41);
assert.equal(Math.round(hzOf(midiOf('A2'))), 110);
assert.equal(Math.round(hzOf(midiOf('E4')) * 10) / 10, 329.6);
assert.equal(nearestString(108, std), 1);
assert.equal(nearestString(196, std), 3);
assert.equal(nearestString(250, std), 4);
assert.ok(Math.abs(centsTo(110 * Math.pow(2, 10 / 1200), 110) - 10) < 1e-9);
assert.ok(Math.abs(centsTo(220, 110)) < 1e-9, 'octave slip folds to 0');
assert.ok(Math.abs(hzOf(69, 432) - 432) < 1e-9);
for (const s of Object.values(TUNINGS)) { assert.equal(s.length, 6); s.forEach(midiOf); }
console.log('tuner: all passed');
