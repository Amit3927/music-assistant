import assert from 'node:assert/strict';
import {
  THAATS, thaatChords, chordNames, chordLabel, nextMoves, tension, rasaOf, relatives,
  compareThaats, PATHS, heardMatches, voicing, leans, colourOf,
} from '../web/js/chordflow-model.js';

const T = Object.fromEntries(THAATS.map(t => [t.name, t.notes]));
const names = (notes, saPc = 0) => thaatChords(notes).map(c => chordNames(c, saPc).western);
const romans = notes => thaatChords(notes).map(c => c.roman);

// colours from the gaps
assert.equal(colourOf(4, 7), 'bright');
assert.equal(colourOf(3, 7), 'dark');
assert.equal(colourOf(3, 6), 'tight');
assert.equal(colourOf(4, 8), 'wide');

// the seven chords of each Western-mode thaat, Sa = C
assert.deepEqual(names(T.Bilawal), ['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
assert.deepEqual(romans(T.Bilawal), ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°']);
assert.deepEqual(names(T.Kafi), ['Cm', 'Dm', 'Eb', 'F', 'Gm', 'Adim', 'Bb']);
assert.deepEqual(romans(T.Khamaj), ['I', 'ii', 'iii°', 'IV', 'v', 'vi', 'bVII']);
assert.deepEqual(romans(T.Bhairavi), ['i', 'bII', 'bIII', 'iv', 'v°', 'bVI', 'bvii']);
assert.deepEqual(names(T.Kalyan), ['C', 'D', 'Em', 'F#dim', 'G', 'Am', 'Bm']);
// Sa on D moves every name
assert.deepEqual(names(T.Bilawal, 2), ['D', 'Em', 'F#m', 'G', 'A', 'Bm', 'C#dim']);
assert.equal(chordLabel(thaatChords(T.Bilawal)[4], 0, 'swara'), 'Pa bright');
assert.equal(chordLabel(thaatChords(T.Bilawal)[4], 0, 'all'), 'Pa bright · G · V');

// modes are thaats with Sa moved
const rel = relatives(T.Bilawal).map(r => r.thaat);
assert.deepEqual(rel, ['Kafi', 'Bhairavi', 'Kalyan', 'Khamaj', 'Asavari']);
assert.equal(relatives(T.Todi).length, 0);

// the pull: Pa chord goes home first, because Ni leans up into Sa
const B = thaatChords(T.Bilawal);
const fromPa = nextMoves(B, 4);
assert.equal(fromPa[0].to, 0);
assert.match(fromPa[0].why, /Ni leans up into Sa/);
assert.deepEqual(leans(B[4], B[0]).map(l => [l.from, l.to]), [[11, 0]]);
// away goes home or to the pull
assert.ok([0, 4].includes(nextMoves(B, 3)[0].to));
// in Khamaj the komal ni chord is a strong way home (no shuddha Ni)
const K = thaatChords(T.Khamaj);
assert.ok(nextMoves(K, 6).slice(0, 2).some(m => m.to === 0));
// in Bhairavi the komal re chord falls into home
const Bh = thaatChords(T.Bhairavi);
assert.equal(nextMoves(Bh, 1)[0].to, 0);
assert.match(nextMoves(Bh, 1)[0].why, /re leans down into Sa/);

// tension: home is rest, the edge chord is the most restless
assert.equal(tension(B, 0), 0);
assert.ok(tension(B, 6) > tension(B, 4) && tension(B, 4) > tension(B, 5));

// feelings are rasas the map knows
const RASA_IDS = ['shringara', 'hasya', 'karuna', 'raudra', 'vira', 'bhayanaka', 'bibhatsa', 'adbhuta', 'shanta'];
for (const t of THAATS) { const ch = thaatChords(t.notes); for (let i = 0; i < 7; i++) assert.ok(RASA_IDS.includes(rasaOf(ch, i).rasa), `${t.name} ${i}`); }
assert.equal(rasaOf(B, 0).rasa, 'shanta');
assert.equal(rasaOf(thaatChords(T.Asavari), 0).rasa, 'karuna');

// switching thaat with the same Sa: Bilawal to Kafi changes Ga and Ni
const d = compareThaats(T.Bilawal, T.Kafi);
assert.deepEqual(d.notes.map(n => [n.from, n.to]), [[4, 3], [11, 10]]);
assert.ok(d.chords.some(c => c.i === 0 && c.to.colour === 'dark'));

// paths only use the seven places
for (const p of PATHS) { assert.ok(p.seq.every(i => i >= 0 && i < 7)); assert.ok(T[p.home], p.home); }

// the mic: a heard G major (pcs in C) is the Pa chord when Sa = C, but not when Sa = D
assert.ok(heardMatches([7, 11, 2], 7, B[4], 0));
assert.ok(!heardMatches([7, 10, 2], 7, B[4], 0));     // G minor is not it
assert.ok(heardMatches([7, 2], 7, B[4], 0));          // a power chord counts
assert.ok(!heardMatches([7, 11, 2], 7, B[4], 2));

// voicing: bass root an octave down, then the three notes rising
const v = voicing(B[3], 48);
assert.equal(v[0], 48 - 12 + 5);
assert.deepEqual(v.slice(1, 4), [53, 57, 60]);
for (let k = 2; k < v.length; k++) assert.ok(v[k] > v[k - 1]);

console.log('chordflow ok');
// spelling follows the letters from Sa: Sa = E gives D#dim, not Ebdim
{
  const { THAATS: TT, thaatChords: tc, chordNames: cn } = await import('../web/js/chordflow-model.js');
  const bil = TT.find(t => t.name === 'Bilawal').notes;
  assert.deepEqual(tc(bil).map(c => cn(c, 4).western), ['E', 'F#m', 'G#m', 'A', 'B', 'C#m', 'D#dim']);
  assert.deepEqual(tc(bil).map(c => cn(c, 3).western), ['Eb', 'Fm', 'Gm', 'Ab', 'Bb', 'Cm', 'Ddim']);
  console.log('spelling ok');
}
// shapes on the neck: the open C and G shapes are found; moves are small
{
  const m = await import('../web/js/chordflow-model.js');
  const E = [40, 45, 50, 55, 59, 64];
  const C = m.guitarShapes([0, 4, 7], 0, E);
  assert.ok(C.some(s => s.frets.join(',') === ',3,2,0,1,0'), 'open C');
  const G = m.guitarShapes([7, 11, 2], 7, E);
  assert.ok(G.some(s => s.frets.join(',') === '3,2,0,0,0,3') || G.some(s => s.frets.join(',') === '3,2,0,0,3,3'), 'open G');
  for (const s of C) { const on = s.frets.filter(f => f != null).length; assert.ok(on >= 3 && s.hi - s.lo <= 3 && s.fingers <= 4); }
  const c0 = m.shapeNear(C, 0);
  assert.ok(c0.at <= 3);
  const F = m.guitarShapes([5, 9, 0], 5, E);
  const f1 = m.shapeLinked(F, c0);
  assert.ok(m.shapeMove(c0, f1) < 12, 'C to F stays near');
  const mv = m.stringMoves(c0, f1, E);
  assert.equal(mv.length, 6);
  // keyboard: C (Sa=C, 48) to F, the nearest voicing keeps C and moves the others up a step or two
  const ch = m.thaatChords([0, 2, 4, 5, 7, 9, 11]);
  const k0 = m.keyStart(ch[0], 48);
  assert.deepEqual(k0, [48, 52, 55]);
  const k1 = m.keyLinked(k0, ch[3].tones, 48);
  assert.deepEqual(k1, [48, 53, 57]);
  assert.deepEqual(m.keyMoves(k0, k1).map(x => x.d), [0, 1, 2]);
  console.log('shapes ok');
}
