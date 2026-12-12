import assert from 'node:assert/strict';
import { stepName } from '../web/js/track.js';
import { state, label } from '../web/js/music.js';
assert.equal(stepName(7), 'Pa'); assert.equal(stepName(-5), 'Ma'); assert.equal(stepName(12), label(0, 1)); assert.equal(stepName(14), 'Re+1oct');
state.names = 'western';
assert.equal(stepName(7), 'P5'); assert.equal(stepName(3), 'm3'); assert.equal(stepName(-12), 'oct');
console.log('track: all passed');
