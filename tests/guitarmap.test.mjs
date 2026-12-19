import assert from 'node:assert/strict';
import { swaraName, westernName, noteName, chordName, fretFor, arcsFor, rollRange, tensionAt } from '../web/js/guitarmap-model.js';
// Sa = D3 (midi 50)
assert.equal(swaraName(0), 'Sa'); assert.equal(swaraName(7), 'Pa'); assert.equal(swaraName(3), 'ga');
assert.equal(swaraName(12), 'S\u0307a'); assert.equal(swaraName(-5), 'P\u0323a');
assert.equal(westernName(3, 50), 'F3'); assert.equal(westernName(12, 50), 'D4');
assert.equal(noteName(7, 50, 'both'), 'Pa · A3');
assert.equal(chordName(0, 'm', 2, 'western'), 'Dm'); assert.equal(chordName(3, '', 2, 'swara'), 'ga chord');
assert.equal(fretFor(50), 'D string open'); assert.equal(fretFor(53), 'D string, fret 3'); assert.equal(fretFor(65), 'high E string, fret 1');
assert.equal(fretFor(30), 'below the guitar');
assert.deepEqual(arcsFor([{ p: 1, t: 0, d: 2 }, { p: 2, t: 3, d: 1 }, { p: 1, t: 10, d: 2 }], 1), [[1, 11]]);
assert.deepEqual(rollRange([{ s: 3 }, { s: 15 }]), [0, 15]);
assert.deepEqual(rollRange([{ s: -5 }, { s: 7 }]), [-5, 12]);
assert.equal(tensionAt([0, 0.5, null], 0.5, 0.5), 0.5); assert.equal(tensionAt([0], 0.5, 9), null);
console.log('guitarmap: all passed');
