// Turns the frame stream into held notes, glides and phrase endings.
import { subscribe, reportError } from './bus.js';
import { centsFromSa, nearest } from './music.js';

const subs = new Set();
export function onNoteEvent(fn) { subs.add(fn); }
const emitEv = ev => { for (const fn of subs) { try { fn(ev); } catch (e) { reportError(e); } } };

const MIN_NOTE = 0.09;      // s held on one swara to count as a note
const PHRASE_GAP = 0.5;     // s of silence that closes a phrase

class Segmenter {
  constructor(src) {
    this.src = src;
    this.cur = null;        // {idx, octave, start, last, bends:[]}
    this.lastVoiced = null;
    this.lastNote = null;
    this.phraseOpen = false;
    this.prevCents = null;
    this.prevT = null;
  }

  push(f) {
    const t = f.t;
    if (f.f0 > 0 && f.conf > 0.75) {
      const c = centsFromSa(f.f0);
      const n = nearest(c);
      // glide: steady movement of more than a semitone within ~150 ms
      if (this.prevCents != null && t - this.prevT < 0.06) {
        const d = c - this.prevCents;
        if (Math.abs(d) > 6 && Math.abs(d) < 60 && (!this.glide || Math.sign(d) === Math.sign(this.glide))) {
          if (!this.glide) this.glideFrom = this.prevCents;
          this.glide = (this.glide || 0) + d;
          this.glideFrames = (this.glideFrames || 0) + 1;
          if (Math.abs(this.glide) > 90 && this.glideFrames >= 3) {
            emitEv({ type: 'glide', src: this.src, t, from: this.glideFrom, to: c });
            this.glide = 0; this.glideFrames = 0;
          }
        } else if (Math.abs(d) > 6) { this.glide = 0; this.glideFrames = 0; }
      }
      this.prevCents = c; this.prevT = t;

      if (this.cur && this.cur.idx === n.idx && this.cur.octave === n.octave && Math.abs(n.bend) < 45) {
        this.cur.last = t; this.cur.bends.push(n.bend);
      } else {
        this.close();
        if (Math.abs(n.bend) < 45) this.cur = { idx: n.idx, octave: n.octave, inRaga: n.inRaga, start: t, last: t, bends: [n.bend] };
      }
      this.lastVoiced = t;
      this.phraseOpen = true;
    } else {
      this.prevCents = null;
      if (this.cur && t - this.cur.last > 0.08) this.close();
      if (this.phraseOpen && this.lastVoiced != null && t - this.lastVoiced > PHRASE_GAP) {
        this.phraseOpen = false;
        if (this.lastNote) emitEv({ type: 'phrase_end', src: this.src, t, note: this.lastNote });
      }
    }
  }

  close() {
    const c = this.cur;
    this.cur = null;
    if (!c) return;
    const dur = c.last - c.start;
    if (dur < MIN_NOTE) return;
    const b = c.bends.slice().sort((a, b) => a - b);
    const ev = { type: 'note', src: this.src, idx: c.idx, octave: c.octave, inRaga: c.inRaga, t: c.start, dur, bend: b[Math.floor(b.length / 2)], prev: this.lastNote };
    this.lastNote = { idx: c.idx, octave: c.octave };
    emitEv(ev);
  }
}

const segs = { you: new Segmenter('you'), song: new Segmenter('song') };
subscribe(f => segs[f.src] && segs[f.src].push(f));
