// Run with: node tests/chords.test.mjs
import assert from 'node:assert/strict';
import { matchChord } from '../web/js/chords.js';

const N = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const chroma = obj => N.map(n => obj[n] || 0);
const best = (c, bass) => { const m = matchChord(c, bass == null ? null : N.indexOf(bass)); return m[0].name + (m[0].slash ? '/' + m[0].slash : ''); };

// chroma measured by the engine on synthetic open-position guitar chords
assert.equal(best(chroma({ C: 0.46, E: 1, A: 0.92 }), 'A'), 'Am');
assert.equal(best(chroma({ C: 0.91, E: 1, G: 0.6 }), 'C'), 'C');
assert.equal(best(chroma({ C: 0.48, D: 0.43, F: 0.56, G: 1, B: 0.72 }), 'G'), 'G7');
assert.equal(best(chroma({ E: 1, B: 0.73 }), 'E'), 'E5');
// clean shapes
assert.equal(best(chroma({ A: 1, C: 0.8, E: 0.9, G: 0.7 }), 'A'), 'Am7');
assert.equal(best(chroma({ D: 1, 'F#': 0.8, A: 0.9, 'C#': 0.7 }), 'D'), 'Dmaj7');
assert.equal(best(chroma({ E: 1, 'G#': 0.8, B: 0.9, D: 0.7, F: 0.5 }), 'E'), 'E7b9');
assert.equal(best(chroma({ D: 1, G: 0.8, A: 0.9 }), 'D'), 'Dsus4');
// an inversion keeps its name and shows the bass
assert.equal(best(chroma({ C: 0.9, E: 1, G: 0.7 }), 'E'), 'C/E');
assert.deepEqual(matchChord(new Array(12).fill(0)), []);
console.log('chords: all passed');
