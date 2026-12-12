import assert from 'node:assert/strict';
import { segmentNotes, beatGrid, chordTrack } from '../web/js/shape3d.js';
import { state, saHz } from '../web/js/music.js';

// two held notes: Sa then Pa, 0.5 s each at 43 frames/s
const fps = 43, frames = [];
for (let i = 0; i < fps; i++) frames.push({ t: i / fps, f0: i < fps / 2 ? saHz() : saHz() * 1.5, conf: 0.95, rms: -20 });
const notes = segmentNotes(frames);
assert.equal(notes.length, 2);
assert.equal(notes[0].idx, 0); assert.equal(notes[1].idx, 7);

// strikes every 0.5 s with every 4th one strong: pulse 0.5, sam every 2 s
const onsets = [];
for (let i = 0; i < 40; i++) onsets.push({ t: 1 + i * 0.5, strength: i % 4 === 0 ? 1 : 0.3 });
const beats = beatGrid(onsets, 0, 21, 20);
assert.ok(beats.length > 20, 'beats found');
const gaps = beats.slice(1).map((b, i) => b.t - beats[i].t).filter(g => g < 1);
assert.ok(gaps.every(g => Math.abs(g - 0.5) < 0.05), 'pulse 0.5 s');
const sams = beats.filter(b => b.sam).map(b => b.t);
assert.ok(sams.length >= 3, 'sam marked');
assert.ok(sams.slice(1).every((t, i) => Math.abs(t - sams[i] - 2) < 0.1), 'sam every 2 s');

// a held D major chord (D F# A) for 2 s
const rows = [];
for (let i = 0; i < 2 * fps; i++) { const c = new Array(12).fill(0); c[2] = 1; c[6] = 0.8; c[9] = 0.9; rows.push({ c, bass: 2 }); }
const ch = chordTrack(rows, fps);
assert.equal(ch.length, 1); assert.equal(ch[0].name, 'D');
console.log('shape: all passed');
