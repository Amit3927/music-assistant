// Practice: a guitar neck and a keyboard you play with the mouse (or the
// computer keys), with questions that test what you know without picking up
// the guitar. Find a swara on the neck, name a lit place, find a note by ear
// against Sa, follow a step, walk the raga. Uses the app's Sa, raga and
// tuning. Nothing is saved; the tally is for this sitting only.
import { animate } from './bus.js';
import { state, onSettings, SWARA } from './music.js';
import { TUNINGS } from './fretboard.js';
import { ChordFlow } from './chordflow.js';
import { MODES, swaraOf, octaveOf, swaraLabel, nameOf, stepWords, makeQuestion, matches, Tally, KEYMAP, westernOf } from './practice-model.js';

const $ = (sel, root) => root.querySelector(sel);
const FRET_SETS = { '0-5': 5, '0-12': 12, '0-15': 15 };
const isBlack = mi => [1, 3, 6, 8, 10].includes(((mi % 12) + 12) % 12);
const hz = mi => 440 * Math.pow(2, (mi - 69) / 12);

// ---------- sound: a plucked string, a soft key, a tanpura ----------
class Voice {
  constructor() { this.cache = new Map(); }
  ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createDynamicsCompressor();
      this.vol = this.ctx.createGain(); this.vol.gain.value = 0.8;
      this.out.connect(this.vol); this.vol.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  // Karplus-Strong string. The loop's period is a whole number of samples,
  // so the playback rate trims it to the exact pitch.
  pluckBuffer(mi, secs = 2.6, keep = 0.996) {
    const key = `p${mi}:${secs}:${keep}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const ctx = this.ctx, sr = ctx.sampleRate, f = hz(mi);
    const N = Math.max(2, Math.round(sr / f - 0.5));
    const buf = ctx.createBuffer(1, Math.round(sr * secs), sr), y = buf.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < N; i++) { const r = Math.random() * 2 - 1; prev = 0.6 * r + 0.4 * prev; y[i] = prev; }
    // brighter strings keep their energy a little longer per period
    const k = Math.pow(keep, 220 / f);
    for (let i = N; i < y.length; i++) y[i] = k * 0.5 * (y[i - N] + y[i - N - 1 < 0 ? 0 : i - N - 1]);
    for (let i = 0; i < 64; i++) y[i] *= i / 64;
    const rate = f / (sr / (N + 0.5));
    const v = { buf, rate };
    this.cache.set(key, v);
    return v;
  }
  keyBuffer(mi) {
    const key = `k${mi}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const ctx = this.ctx, sr = ctx.sampleRate, f = hz(mi), secs = 1.8;
    const buf = ctx.createBuffer(1, Math.round(sr * secs), sr), y = buf.getChannelData(0);
    for (let h = 1; h <= 8; h++) {
      if (f * h > sr / 2.2) break;
      const a = 0.5 / Math.pow(h, 1.4), d = 1.6 + h * 0.9, w = 2 * Math.PI * f * h * (1 + 0.0004 * h * h) / sr;
      for (let i = 0; i < y.length; i++) y[i] += a * Math.sin(w * i) * Math.exp(-d * i / sr);
    }
    for (let i = 0; i < 200; i++) y[i] *= i / 200;
    const v = { buf, rate: 1 };
    this.cache.set(key, v);
    return v;
  }
  play(mi, kind = 'guitar', when = 0, gain = 0.5, dest = null) {
    const ctx = this.ensure();
    const { buf, rate } = kind === 'keys' ? this.keyBuffer(mi) : kind === 'tanpura' ? this.pluckBuffer(mi, 4.5, 0.9993) : this.pluckBuffer(mi);
    const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(dest || this.out);
    src.start(ctx.currentTime + when);
    return src;
  }
  // tanpura: Pa (or Ma / Ni when the raga has no Pa), Sa, Sa, low Sa, round and round
  drone(on, saMidi, allowed) {
    clearInterval(this.droneTimer); this.droneTimer = null;
    if (this.droneBus) { this.droneBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3); this.droneBus = null; }
    if (!on) return;
    const ctx = this.ensure();
    const bus = ctx.createGain(); bus.gain.value = 0.35; bus.connect(this.out); this.droneBus = bus;
    const first = allowed.has(7) ? saMidi - 5 : allowed.has(5) ? saMidi - 7 : saMidi - 1;
    const strings = [first, saMidi, saMidi, saMidi - 12];
    let n = 0;
    const tick = () => { this.play(strings[n % 4], 'tanpura', 0, n % 4 === 3 ? 0.6 : 0.45, bus); n++; };
    tick();
    this.droneTimer = setInterval(tick, 950);
  }
}

// ---------- the practice screen ----------
export class Practice {
  constructor(root) {
    this.root = root;
    this.voice = new Voice();
    this.mode = localStorage.getItem('practice.mode') || 'explore';
    if (!MODES[this.mode]) this.mode = 'explore';
    this.inst = localStorage.getItem('practice.inst') || 'both';
    this.names = localStorage.getItem('practice.names') || (state.names === 'western' ? 'western' : 'swara');
    this.frets = localStorage.getItem('practice.frets') || '0-12';
    this.ragaOnly = localStorage.getItem('practice.ragaOnly') !== '0';
    this.anyOctave = localStorage.getItem('practice.anyOctave') !== '0';
    this.showRaga = localStorage.getItem('practice.showRaga') !== '0';
    this.tally = new Tally();
    this.q = null;            // the question
    this.flashes = [];        // {mi, s, n, inst, color, t0}
    this.reveal = null;       // midi notes to ring after an answer
    this.picked = null;       // what explore last played
    this.history = [];        // last answers: {text, ok}
    this.build();
    onSettings(() => { this.dirty = true; if (this.q && this.mode !== 'explore') this.next(); if (this.droneOn) this.voice.drone(true, this.saMidi(), state.allowed); });
    animate(() => this.draw());
    window.addEventListener('keydown', e => this.onKey(e), true);
  }

  saMidi() { return 12 * (state.saOctave + 1) + state.saPc; }
  tuning() { const t = localStorage.getItem('fret.tuning'); return TUNINGS[t] ? t : 'standard E A D G B E'; }
  isOpen() { return !this.root.classList.contains('hidden'); }
  open(on = true) {
    this.root.classList.toggle('hidden', !on);
    document.body.classList.toggle('has-max', on);
    if (on) { this.dirty = true; this.syncControls(); if (!this.q) this.setMode(this.mode); }
    else { this.flow.stop(); if (this.droneOn) { this.droneOn = false; this.voice.drone(false); this.syncControls(); } }
    if (on && this.mode === 'chords') this.flow.refresh();
  }

  build() {
    const modeBtns = Object.entries(MODES).map(([k, m]) => `<button data-v="${k}" title="${m.hint}">${m.name}</button>`).join('');
    this.root.innerHTML = `
      <div class="panel-head">
        <span>Practice</span>
        <div class="seg pr-mode">${modeBtns}</div>
        <div class="seg pr-inst" title="which instrument to show"><button data-v="guitar">guitar</button><button data-v="keys">keyboard</button><button data-v="both">both</button></div>
        <div class="seg pr-names" title="how notes are named"><button data-v="swara">Sa Re Ga</button><button data-v="western">C D E</button><button data-v="both">both</button></div>
        <button class="btn small pr-drone" title="a tanpura on Sa and Pa, to hear every note against Sa">tanpura</button>
        <button class="btn small pr-close">close (Esc)</button>
      </div>
      <div class="pr-opts">
        <label title="ask only about the notes of the raga chosen at the top"><input type="checkbox" class="pr-ragaonly"> only the raga's notes</label>
        <label title="any octave of the right swara counts"><input type="checkbox" class="pr-anyoct"> any octave counts</label>
        <label title="green = in the raga, ✕ = outside it (explore only)"><input type="checkbox" class="pr-showraga"> show the raga on the neck</label>
        <label>frets <select class="pr-frets">${Object.keys(FRET_SETS).map(k => `<option>${k}</option>`).join('')}</select></label>
        <span class="muted pr-where"></span>
      </div>
      <div class="pr-flow hidden"></div>
      <div class="pr-ask">
        <div class="pr-q"></div>
        <div class="pr-btns">
          <button class="btn small pr-again" title="hear it again (R)">hear again</button>
          <button class="btn small pr-show" title="show the answer (counts as a miss)">show me</button>
          <button class="btn small primary pr-next" title="next question (N or Space)">next</button>
        </div>
        <div class="pr-tally muted"></div>
      </div>
      <div class="pr-answers"></div>
      <canvas class="pr-guitar"></canvas>
      <canvas class="pr-keys"></canvas>
      <div class="pr-hist"></div>`;
    this.g = $('.pr-guitar', this.root); this.k = $('.pr-keys', this.root);
    this.flow = new ChordFlow($('.pr-flow', this.root), this);
    this.g.addEventListener('pointerdown', e => this.clickGuitar(e));
    this.k.addEventListener('pointerdown', e => this.clickKeys(e));
    for (const c of [this.g, this.k]) new ResizeObserver(() => (this.dirty = true)).observe(c);
    $('.pr-mode', this.root).onclick = e => e.target.dataset.v && this.setMode(e.target.dataset.v);
    $('.pr-inst', this.root).onclick = e => { if (!e.target.dataset.v) return; this.inst = e.target.dataset.v; localStorage.setItem('practice.inst', this.inst); this.syncControls(); if (this.mode !== 'explore' && this.mode !== 'walk') this.next(); };
    $('.pr-names', this.root).onclick = e => { if (!e.target.dataset.v) return; this.names = e.target.dataset.v; localStorage.setItem('practice.names', this.names); this.syncControls(); this.renderAsk(); };
    $('.pr-drone', this.root).onclick = () => { this.droneOn = !this.droneOn; this.voice.drone(this.droneOn, this.saMidi(), state.allowed); this.syncControls(); };
    $('.pr-close', this.root).onclick = () => this.open(false);
    const box = (cls, key, prop) => { const el = $(cls, this.root); el.onchange = () => { this[prop] = el.checked; localStorage.setItem(key, el.checked ? '1' : '0'); this.dirty = true; if (prop !== 'showRaga' && this.mode !== 'explore') this.next(); }; };
    box('.pr-ragaonly', 'practice.ragaOnly', 'ragaOnly');
    box('.pr-anyoct', 'practice.anyOctave', 'anyOctave');
    box('.pr-showraga', 'practice.showRaga', 'showRaga');
    $('.pr-frets', this.root).onchange = e => { this.frets = e.target.value; localStorage.setItem('practice.frets', this.frets); this.dirty = true; if (this.mode !== 'explore') this.next(); };
    $('.pr-again', this.root).onclick = () => this.sound();
    $('.pr-show', this.root).onclick = () => this.giveUp();
    $('.pr-next', this.root).onclick = () => this.next();
  }

  syncControls() {
    const on = (sel, v) => this.root.querySelectorAll(`${sel} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
    on('.pr-mode', this.mode); on('.pr-inst', this.inst); on('.pr-names', this.names);
    $('.pr-drone', this.root).classList.toggle('on', !!this.droneOn);
    $('.pr-ragaonly', this.root).checked = this.ragaOnly;
    $('.pr-anyoct', this.root).checked = this.anyOctave;
    $('.pr-showraga', this.root).checked = this.showRaga;
    $('.pr-frets', this.root).value = this.frets;
    const flow = this.mode === 'chords';
    for (const sel of ['.pr-ask', '.pr-answers', '.pr-hist']) $(sel, this.root).classList.toggle('pr-off', flow);
    for (const sel of ['.pr-ragaonly', '.pr-anyoct']) $(sel, this.root).closest('label').classList.toggle('hidden', flow);
    $('.pr-flow', this.root).classList.toggle('hidden', !flow);
    this.root.classList.toggle('pr-chords', flow);
    this.g.classList.toggle('hidden', this.inst === 'keys');
    this.k.classList.toggle('hidden', this.inst === 'guitar');
    $('.pr-where', this.root).textContent = `Sa = ${westernOf(this.saMidi())} · ${state.raga} · ${this.tuning()} · keys: A W S E D F T G Y H U J K from Sa`;
    this.dirty = true;
  }

  setMode(m) {
    if (this.mode === 'chords' && m !== 'chords') { this.flow.stop(); this.lightChord(null); }
    this.mode = m; localStorage.setItem('practice.mode', m);
    this.tally.reset(); this.history = [];
    this.syncControls();
    this.next();
    if (m === 'chords') this.flow.refresh();
  }

  pool() { return this.ragaOnly && state.allowed.size >= 2 ? [...state.allowed].sort((a, b) => a - b) : [...Array(12).keys()]; }
  // notes the shown instrument(s) can play
  range() {
    const sa = this.saMidi();
    const keys = [sa - 12, sa + 24];
    const open = TUNINGS[this.tuning()];
    const guitar = [Math.min(...open), Math.max(...open) + FRET_SETS[this.frets]];
    if (this.inst === 'keys') return keys;
    if (this.inst === 'guitar') return guitar;
    return [Math.max(keys[0], guitar[0]), Math.min(keys[1], guitar[1])];
  }
  sound() {
    const q = this.q; if (!q) return;
    const kind = this.inst === 'keys' ? 'keys' : 'guitar';
    if (q.mode === 'name' || q.mode === 'find') { if (q.mode === 'name') this.voice.play(q.target, kind); }
    else if (q.mode === 'ear') { this.voice.play(this.saMidi(), kind, 0, 0.4); this.voice.play(q.target, kind, 0.9); }
    else if (q.mode === 'steps') { this.voice.play(q.start, kind); this.voice.play(q.target, kind, 0.8); }
  }

  next() {
    this.reveal = null; this.flashes = []; this.picked = null;
    if (this.q && this.q.mode !== 'explore' && this.q.mode !== 'walk' && !this.q.done && this.q.tries) this.tally.add(false);
    const prev = this.q && this.q.target;
    // chord flow uses the instruments the way explore does
    this.q = this.mode === 'chords' ? { mode: 'explore' } : makeQuestion(this.mode, { pool: this.pool(), saMidi: this.saMidi(), range: this.range(), avoid: prev });
    this.q.tries = 0;
    if (this.mode === 'name') {
      // light one place on the instrument that's showing
      const places = this.inst === 'keys' ? [] : this.guitarPlaces(this.q.target);
      if (places.length && (this.inst === 'guitar' || Math.random() < 0.6)) this.q.place = { inst: 'g', ...places[Math.floor(Math.random() * places.length)] };
      else this.q.place = { inst: 'k', mi: this.q.target };
    }
    this.renderAsk();
    if (this.mode !== 'explore') setTimeout(() => this.sound(), 150);
    this.dirty = true;
  }

  renderAsk() {
    const q = this.q, sa = this.saMidi();
    const nm = mi => nameOf(mi, sa, this.names);
    const sw = mi => this.names === 'western' ? westernOf(mi).replace(/-?\d+$/, '') : this.names === 'both' ? `${SWARA[swaraOf(mi, sa)]} · ${westernOf(mi).replace(/-?\d+$/, '')}` : SWARA[swaraOf(mi, sa)];
    let text = '';
    if (!q || q.mode === 'explore') {
      text = this.picked ? `<b>${nm(this.picked.mi)}</b> <span class="muted">${this.picked.where}</span>` : `<span class="muted">${MODES.explore.hint}.</span>`;
    } else if (q.mode === 'find') {
      text = `Find <b>${this.anyOctave ? sw(q.target) : nm(q.target)}</b>${this.anyOctave ? ' <span class="muted">(any octave)</span>' : ''}`;
    } else if (q.mode === 'name') {
      text = `What is the lit note?`;
    } else if (q.mode === 'ear') {
      text = `Sa, then a note. Where is it?${this.anyOctave ? ' <span class="muted">(any octave)</span>' : ''}`;
    } else if (q.mode === 'steps') {
      text = `From <b>${nm(q.start)}</b> it moves. Where to?`;
    } else if (q.mode === 'walk') {
      const up = q.seq.length >> 1;
      text = q.at >= q.seq.length ? `<b>Done.</b> <span class="muted">press next to walk it again</span>` : `Walk ${state.raga} ${q.at < up ? 'up' : 'down'}: <b>${q.seq.slice(0, q.at).map(nm).join(' ')}</b> <span class="muted">${'· '.repeat(q.seq.length - q.at).trim()}</span>`;
    }
    if (q && q.result) text += ` <span class="${q.result.ok ? 'pr-ok' : 'pr-bad'}">${q.result.text}</span>`;
    $('.pr-q', this.root).innerHTML = text;
    const quiz = q && q.mode !== 'explore';
    $('.pr-btns', this.root).classList.toggle('hidden', !quiz);
    $('.pr-again', this.root).classList.toggle('hidden', !quiz || q.mode === 'find' || q.mode === 'walk');
    $('.pr-show', this.root).classList.toggle('hidden', !quiz || q.mode === 'walk');
    $('.pr-tally', this.root).textContent = quiz && q.mode !== 'walk' ? this.tally.text() : '';
    // name it: the names to choose from
    const ans = $('.pr-answers', this.root);
    if (q && q.mode === 'name') {
      ans.innerHTML = this.pool().map(i => `<button class="btn" data-i="${i}">${this.names === 'western' ? westernOf(sa + i).replace(/-?\d+$/, '') : this.names === 'both' ? `${SWARA[i]} · ${westernOf(sa + i).replace(/-?\d+$/, '')}` : SWARA[i]}</button>`).join('');
      ans.onclick = e => { const b = e.target.closest('button'); if (b) this.answerName(+b.dataset.i, b); };
    } else ans.innerHTML = '';
    ans.classList.toggle('hidden', !(q && q.mode === 'name'));
    $('.pr-hist', this.root).innerHTML = this.history.slice(-14).map(h => `<span class="${h.ok ? 'pr-ok' : 'pr-bad'}">${h.text}</span>`).join('');
  }

  // where a note lives on the neck (within the frets shown)
  guitarPlaces(mi) {
    const open = TUNINGS[this.tuning()], out = [];
    for (let s = 0; s < 6; s++) { const n = mi - open[s]; if (n >= 0 && n <= FRET_SETS[this.frets]) out.push({ s, n }); }
    return out;
  }

  // ---------- answers ----------
  played(mi, from) {
    const sa = this.saMidi(), q = this.q;
    const kind = from.inst === 'k' ? 'keys' : 'guitar';
    if (!q || q.mode === 'explore' || q.mode === 'name' || q.done) {
      this.voice.play(mi, kind);
      if (!q || q.mode === 'explore' || q.done) {
        const places = this.guitarPlaces(mi);
        const where = from.inst === 'g' ? `string ${6 - from.s}, fret ${from.n}` : 'keyboard';
        const also = places.filter(p => !(from.inst === 'g' && p.s === from.s && p.n === from.n)).map(p => `${6 - p.s}/${p.n}`);
        this.picked = { mi, where: `${where} · ${swaraOf(mi, sa) === 0 ? 'Sa' : stepWords(sa, mi) + ' from Sa'}${also.length ? ` · also on string/fret ${also.join(', ')}` : ''}` };
        if (q && q.mode === 'explore') this.reveal = { notes: [mi], exact: true };
        this.flash(mi, from, '#ffe7a0');
        if (!q || q.mode === 'explore') this.renderAsk();
      }
      return;
    }
    this.voice.play(mi, kind);
    if (q.mode === 'walk') {
      const want = q.seq[q.at];
      if (this.anyOctave ? swaraOf(mi, sa) === swaraOf(want, sa) : mi === want) {
        this.flash(mi, from, '#47d1c3'); q.at++; q.result = null;
        (q.walked = q.walked || new Set()).add(mi);
        if (q.at >= q.seq.length) { this.history.push({ text: `${state.raga} walked`, ok: true }); q.done = true; }
      } else {
        this.flash(mi, from, '#ff4d63');
        q.result = { ok: false, text: `${nameOf(mi, sa, this.names)} isn't next` };
      }
      this.renderAsk(); return;
    }
    q.tries++;
    const ok = matches(mi, q.target, sa, this.anyOctave);
    if (ok) this.finish(true, from, mi);
    else {
      this.flash(mi, from, '#ff4d63');
      q.result = { ok: false, text: `that was ${nameOf(mi, sa, this.names)}${q.mode === 'steps' ? ` (${stepWords(q.start, mi)})` : ''}, try again` };
      this.renderAsk();
    }
  }

  answerName(idx, btn) {
    const q = this.q; if (!q || q.mode !== 'name' || q.done) return;
    q.tries++;
    const sa = this.saMidi();
    if (idx === swaraOf(q.target, sa)) { btn.classList.add('on'); this.finish(true, q.place, q.target); }
    else {
      btn.classList.add('pr-wrong');
      this.voice.play(sa + idx, this.inst === 'keys' ? 'keys' : 'guitar', 0, 0.3);
      q.result = { ok: false, text: `not ${SWARA[idx]}, try again` };
      $('.pr-q', this.root).innerHTML = `What is the lit note? <span class="pr-bad">${q.result.text}</span>`;
    }
  }

  finish(ok, from, mi) {
    const q = this.q, sa = this.saMidi();
    q.done = true;
    if (ok) this.tally.add(q.tries === 1);
    else this.tally.add(false);
    const name = nameOf(q.target, sa, this.names);
    const step = q.mode === 'steps' ? ` · ${nameOf(q.start, sa, this.names)} → ${name}, ${stepWords(q.start, q.target)}` : q.mode === 'ear' ? ` · ${stepWords(sa, q.target)} from Sa` : '';
    q.result = { ok, text: ok ? `yes, ${name}${step}${q.tries > 1 ? ` (try ${q.tries})` : ''}` : `it was ${name}${step}` };
    this.history.push({ text: name, ok: ok && q.tries === 1 });
    if (this.history.length > 40) this.history.shift();
    // ring every place it lives
    this.reveal = { notes: [q.target], exact: !this.anyOctave, swara: swaraOf(q.target, sa) };
    if (from && mi != null) this.flash(mi, from, ok ? '#47d1c3' : '#ffe7a0');
    this.renderAsk();
    this.dirty = true;
    // a right answer moves on by itself; a shown one waits for "next"
    if (ok) { clearTimeout(this.autoNext); const here = q; this.autoNext = setTimeout(() => { if (this.q === here && this.isOpen()) this.next(); }, 1600); }
  }

  giveUp() {
    const q = this.q; if (!q || q.done || q.mode === 'walk' || q.mode === 'explore') return;
    q.tries = Math.max(1, q.tries);
    this.voice.play(q.target, this.inst === 'keys' ? 'keys' : 'guitar');
    this.finish(false, null, null);
  }

  flash(mi, from, color) {
    this.flashes.push({ mi, ...from, color, t0: performance.now() });
    if (this.flashes.length > 20) this.flashes.shift();
    this.dirty = true;
  }

  onKey(e) {
    if (!this.isOpen()) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'Escape' && this.flow.key(e)) { e.stopPropagation(); e.preventDefault(); return; }
    const k = e.key.toLowerCase();
    let used = true;
    if (k === 'escape') this.open(false);
    else if (k === 'n' || k === ' ' || k === 'enter') this.next();
    else if (k === 'r') this.sound();
    else if (KEYMAP.includes(k) && this.q && this.q.mode === 'name') this.answerName(KEYMAP.indexOf(k) % 12, document.createElement('b'));
    else if (KEYMAP.includes(k)) { if (!e.repeat) this.played(this.saMidi() + KEYMAP.indexOf(k), { inst: 'k', mi: this.saMidi() + KEYMAP.indexOf(k) }); }
    else used = false;
    // the practice screen owns the keys while it's open
    e.stopPropagation();
    if (used) e.preventDefault();
  }

  // ---------- drawing ----------
  sizeCanvas(c) {
    if (!c.getClientRects().length) return null;
    const r = c.getBoundingClientRect();
    const W = Math.max(10, Math.round(r.width * devicePixelRatio)), H = Math.max(10, Math.round(r.height * devicePixelRatio));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    return { ctx, w: r.width, h: r.height };
  }

  // what a place shows: its label, its colour, whether it is hidden (quiz)
  look(mi) {
    const sa = this.saMidi(), idx = swaraOf(mi, sa), q = this.q;
    const quiz = q && q.mode !== 'explore' && !(q.done && q.mode !== 'walk');
    // chord flow shows the thaat's notes instead of the raga's
    const inRaga = this.mode === 'chords' ? this.flow.thaat().notes.includes(idx) : state.allowed.has(idx);
    const r = this.reveal;
    const revealed = (r && (r.exact ? r.notes.includes(mi) : idx === r.swara)) || !!(q && q.walked && q.walked.has(mi));
    const lit = this.chordLit && this.mode === 'chords' && !this.shape;
    return { idx, oct: octaveOf(mi, sa), inRaga, quiz, revealed: revealed || !!(lit && this.chordLit.tones.includes(idx)), chordTone: !!(lit && this.chordLit.tones.includes(idx)), chordRoot: !!(lit && this.chordLit.root === idx), isSa: idx === 0 };
  }

  // chord flow: light every place the chord's notes live, its root in blue
  lightChord(ch) { this.chordLit = ch ? { tones: ch.tones, root: ch.root } : null; this.dirty = true; }
  // chord flow: one playable shape (filled) and the next chord's shape (rings), with each finger's move
  showShape(info) { this.shape = info && info.g ? info : info && info.k ? { ...info, g: null } : null; this.dirty = true; }

  label(mi) {
    const sa = this.saMidi();
    if (this.names === 'western') return westernOf(mi);
    const s = swaraLabel(swaraOf(mi, sa), octaveOf(mi, sa));
    return this.names === 'both' ? `${s}\n${westernOf(mi)}` : s;
  }

  draw() {
    if (!this.isOpen()) return;
    const now = performance.now();
    this.flashes = this.flashes.filter(f => now - f.t0 < 1400);
    if (!this.dirty && !this.flashes.length && !this.hadFlash) return;
    this.hadFlash = this.flashes.length > 0;
    this.dirty = false;
    if (this.inst !== 'keys') this.drawGuitar(now);
    if (this.inst !== 'guitar') this.drawKeys(now);
  }

  guitarGeom(w, h) {
    const frets = FRET_SETS[this.frets];
    const nx0 = 70, nx1 = w - 16, ny0 = 22, ny1 = h - 30;
    const fx = n => nx0 + (1 - Math.pow(2, -n / 12)) / (1 - Math.pow(2, -frets / 12)) * (nx1 - nx0);
    const sy = s => ny0 + (5 - s) / 5 * (ny1 - ny0);
    const cx = n => (n === 0 ? fx(0) - 22 : (fx(n - 1) + fx(n)) / 2);
    return { frets, nx0, nx1, ny0, ny1, fx, sy, cx };
  }

  drawGuitar(now) {
    const s0 = this.sizeCanvas(this.g); if (!s0) return;
    const { ctx, w, h } = s0;
    const G = this.guitarGeom(w, h), { frets, nx1, ny0, ny1, fx, sy, cx } = G;
    const open = TUNINGS[this.tuning()];
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#15121c'; ctx.fillRect(fx(0), ny0 - 12, nx1 - fx(0), ny1 - ny0 + 24);
    for (const n of [3, 5, 7, 9, 15]) if (n <= frets) { ctx.fillStyle = '#2a2436'; ctx.beginPath(); ctx.arc((fx(n - 1) + fx(n)) / 2, (ny0 + ny1) / 2, 5, 0, 7); ctx.fill(); }
    if (frets >= 12) for (const yy of [ny0 + (ny1 - ny0) * 0.3, ny0 + (ny1 - ny0) * 0.7]) { ctx.fillStyle = '#2a2436'; ctx.beginPath(); ctx.arc((fx(11) + fx(12)) / 2, yy, 5, 0, 7); ctx.fill(); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    for (let n = 0; n <= frets; n++) {
      ctx.fillStyle = n === 0 ? '#d8d0bf' : '#5a5466';
      ctx.fillRect(fx(n) - (n === 0 ? 2 : 0.75), ny0 - 12, n === 0 ? 4 : 1.5, ny1 - ny0 + 24);
      ctx.fillStyle = '#6a6a84'; ctx.font = '10px system-ui';
      if (n) ctx.fillText(String(n), cx(n), ny1 + 26);
    }
    for (let s = 0; s < 6; s++) {
      ctx.fillStyle = '#8a8496'; ctx.fillRect(fx(0), sy(s) - (0.5 + (5 - s) * 0.2), nx1 - fx(0), 1 + (5 - s) * 0.4);
      ctx.fillStyle = '#9a9ab4'; ctx.font = '11px system-ui'; ctx.textAlign = 'right';
      ctx.fillText(`${6 - s} ${westernOf(open[s]).replace(/-?\d+$/, '')}`, 30, sy(s) + 4);
    }
    const rad = Math.max(7, Math.min(15, (ny1 - ny0) / 11, (fx(frets) - fx(frets - 1)) / 2.4));
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const q = this.q;
    for (let s = 0; s < 6; s++) for (let n = 0; n <= frets; n++) {
      const mi = open[s] + n, x = cx(n), y = sy(s);
      const L = this.look(mi);
      const lit = q && q.mode === 'name' && q.place && q.place.inst === 'g' && q.place.s === s && q.place.n === n;
      const start = (q && q.mode === 'steps' && mi === q.start) || L.chordRoot;
      this.drawDot(ctx, x, y, rad, mi, L, lit, start);
    }
    if (this.mode === 'chords' && this.shape && this.shape.g) this.drawGuitarShape(ctx, G, rad, open);
    for (const f of this.flashes) if (f.inst === 'g') this.drawFlash(ctx, cx(f.n), sy(f.s), rad, f, now);
  }

  // the chord's shape filled, the next one as rings, and a line along each string for the finger's move
  drawGuitarShape(ctx, G, rad, open) {
    const S = this.shape, { cx, sy, fx, frets } = G, sa = this.saMidi();
    const X = n => cx(Math.min(n, frets));
    ctx.save();
    ctx.fillStyle = 'rgba(7,7,13,0.55)'; ctx.fillRect(0, 0, G.nx1 + 20, G.ny1 + 30);   // quiet the other places
    // moves along each string
    if (S.gMoves) for (const m of S.gMoves) {
      if (!m || m.from == null || m.to == null) continue;
      const y = sy(m.s);
      if (m.kind === 'stays') continue;
      const x1 = X(m.from), x2 = X(m.to);
      ctx.strokeStyle = m.kind === 'steps' ? 'rgba(255,231,160,0.85)' : 'rgba(255,138,152,0.85)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(x1, y); ctx.quadraticCurveTo((x1 + x2) / 2, y - rad * 1.6, x2, y); ctx.stroke();
      const dir = Math.sign(x2 - x1) || 1;
      ctx.beginPath(); ctx.moveTo(x2 - dir * rad - dir * 2, y - 2); ctx.lineTo(x2 - dir * rad - dir * 9, y - 7); ctx.lineTo(x2 - dir * rad - dir * 9, y + 3); ctx.fill();
      ctx.fillStyle = '#ffe7a0'; ctx.font = '600 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${m.d > 0 ? '+' : ''}${m.d}`, (x1 + x2) / 2, y - rad * 0.9);
    }
    // barre
    const g = S.g;
    if (g.barre) {
      const ss = g.frets.map((f, s) => (f === g.barre ? s : -1)).filter(s => s >= 0);
      ctx.fillStyle = S.fill + '88';
      const x = X(g.barre), y0 = sy(Math.max(...ss)), y1 = sy(Math.min(...ss));
      ctx.beginPath(); ctx.roundRect(x - rad * 0.55, y0 - rad * 0.55, rad * 1.1, y1 - y0 + rad * 1.1, rad * 0.55); ctx.fill();
    }
    // the next shape: rings
    if (S.gNext) S.gNext.frets.forEach((f, s) => {
      if (f == null) return;
      ctx.strokeStyle = S.fillNext; ctx.lineWidth = 2.5; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(X(f), sy(s), rad + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    });
    // this shape: filled, root in blue, silent strings crossed at the nut
    g.frets.forEach((f, s) => {
      const y = sy(s);
      if (f == null) {
        ctx.strokeStyle = '#ff8a98'; ctx.lineWidth = 2; const x = G.cx(0), k = 6;
        ctx.beginPath(); ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); ctx.stroke();
        return;
      }
      const mi = open[s] + f, idx = swaraOf(mi, sa), x = X(f);
      const stays = S.gMoves && S.gMoves[s] && S.gMoves[s].kind === 'stays';
      ctx.fillStyle = idx === S.cur.root ? '#6fb6ff' : S.fill;
      ctx.beginPath(); ctx.arc(x, y, rad + 1, 0, 7); ctx.fill();
      if (stays) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rad + 4, 0, 7); ctx.stroke(); }
      ctx.fillStyle = '#0a0a12'; ctx.font = `700 ${Math.max(9, rad * 0.8)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(this.names === 'western' ? westernOf(mi).replace(/-?\d+$/, '') : SWARA[idx], x, y + 0.5);
    });
    ctx.restore();
  }

  drawDot(ctx, x, y, rad, mi, L, lit, start) {
    const explore = !this.q || this.q.mode === 'explore';
    const showName = (explore || L.revealed || (this.q && this.q.done && this.q.mode !== 'walk') || start) && !lit;
    if (lit) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.6);
      g.addColorStop(0, 'rgba(255,220,120,0.9)'); g.addColorStop(1, 'rgba(255,200,120,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rad * 2.6, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffe7a0'; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = `700 ${rad}px system-ui`; ctx.fillText('?', x, y + 1);
      return;
    }
    if (L.revealed || start) {
      ctx.fillStyle = start ? '#6fb6ff' : L.chordTone ? '#ffcf7a' : '#47d1c3';
      ctx.beginPath(); ctx.arc(x, y, rad + 1, 0, 7); ctx.fill();
    } else if (explore && this.showRaga && !L.inRaga) {
      ctx.strokeStyle = '#ff465a66'; ctx.lineWidth = 1.2; const k = rad * 0.35;
      ctx.beginPath(); ctx.moveTo(x - k, y - k); ctx.lineTo(x + k, y + k); ctx.moveTo(x + k, y - k); ctx.lineTo(x - k, y + k); ctx.stroke();
      return;
    } else if (explore) {
      ctx.fillStyle = L.isSa ? '#f4f4ff' : this.showRaga ? '#1f6b63' : '#24243a';
      ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill();
    } else {
      // a test: places are blank, only Sa keeps its ring so you know where home is
      ctx.fillStyle = '#1b1b2a'; ctx.beginPath(); ctx.arc(x, y, rad * 0.75, 0, 7); ctx.fill();
      if (L.isSa) { ctx.strokeStyle = '#47d1c3'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rad * 0.9, 0, 7); ctx.stroke(); }
      return;
    }
    if (L.isSa && !L.revealed) { ctx.strokeStyle = '#47d1c3'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.stroke(); }
    if (!showName) return;
    const dark = (L.isSa && explore && !L.revealed) || L.revealed || start;
    ctx.fillStyle = dark ? '#0a0a12' : '#dffaf6';
    const t = this.label(mi).split('\n');
    const fs = Math.max(8, rad * (t.length > 1 ? 0.62 : 0.85));
    ctx.font = `600 ${fs}px system-ui`;
    if (t.length > 1) { ctx.fillText(t[0], x, y - fs * 0.5); ctx.font = `${fs * 0.85}px system-ui`; ctx.fillText(t[1], x, y + fs * 0.55); }
    else ctx.fillText(t[0], x, y + 0.5);
  }

  drawFlash(ctx, x, y, rad, f, now) {
    const a = 1 - (now - f.t0) / 1400;
    ctx.strokeStyle = f.color; ctx.globalAlpha = Math.max(0, a); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, rad + 3 + (1 - a) * 10, 0, 7); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  keysGeom(w, h) {
    const sa = this.saMidi(), lo = sa - 12, hi = sa + 24;
    const whites = []; for (let mi = lo; mi <= hi; mi++) if (!isBlack(mi)) whites.push(mi);
    const x0 = 12, x1 = w - 12, top = 8, bot = h - 22;
    const ww = (x1 - x0) / whites.length;
    const pos = new Map();
    whites.forEach((mi, i) => pos.set(mi, { x: x0 + i * ww, w: ww, black: false }));
    for (let mi = lo; mi <= hi; mi++) if (isBlack(mi)) { const left = pos.get(mi - 1); if (left) pos.set(mi, { x: left.x + ww * 0.68, w: ww * 0.64, black: true }); }
    return { lo, hi, pos, top, bot, bh: (bot - top) * 0.6 };
  }

  drawKeys(now) {
    const s0 = this.sizeCanvas(this.k); if (!s0) return;
    const { ctx, w, h } = s0;
    const K = this.keysGeom(w, h), q = this.q, sa = this.saMidi();
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, w, h);
    const explore = !q || q.mode === 'explore';
    const drawKey = (mi, p) => {
      const L = this.look(mi);
      const lit = q && q.mode === 'name' && q.place && q.place.inst === 'k' && q.place.mi === mi;
      const start = (q && q.mode === 'steps' && mi === q.start) || L.chordRoot;
      const y1 = p.black ? K.top + K.bh : K.bot;
      let fill = p.black ? '#191922' : '#d9d6cc';
      if (explore && this.showRaga && L.inRaga) fill = p.black ? '#1f5d56' : '#bfe8e2';
      if (explore && this.showRaga && !L.inRaga) fill = p.black ? '#121218' : '#8f8c86';
      if (L.revealed) fill = L.chordTone ? '#ffcf7a' : '#47d1c3';
      if (start) fill = '#6fb6ff';
      if (lit) fill = '#ffd166';
      ctx.fillStyle = fill; ctx.fillRect(p.x + 1, K.top, p.w - 2, y1 - K.top);
      if (L.isSa) { ctx.fillStyle = '#47d1c3'; ctx.fillRect(p.x + 1, y1 - 5, p.w - 2, 5); }
      const showName = explore || L.revealed || start || (q && q.done && q.mode !== 'walk');
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      if (lit) { ctx.fillStyle = '#111'; ctx.font = '700 14px system-ui'; ctx.fillText('?', p.x + p.w / 2, y1 - 12); }
      else if (showName) {
        const t = this.label(mi).split('\n');
        ctx.fillStyle = p.black && !L.revealed && !start ? '#dffaf6' : '#111';
        ctx.font = `600 ${Math.min(12, p.w * 0.42)}px system-ui`;
        ctx.fillText(t[0], p.x + p.w / 2, y1 - (t.length > 1 ? 22 : 10));
        if (t.length > 1) { ctx.font = `${Math.min(10, p.w * 0.36)}px system-ui`; ctx.fillText(t[1], p.x + p.w / 2, y1 - 10); }
      }
    };
    for (const [mi, p] of K.pos) if (!p.black) drawKey(mi, p);
    for (const [mi, p] of K.pos) if (p.black) drawKey(mi, p);
    // the three saptaks under the keys
    ctx.fillStyle = '#6a6a84'; ctx.font = '10px system-ui'; ctx.textAlign = 'left';
    [['mandra (low)', sa - 12], ['madhya (middle)', sa], ['taar (high)', sa + 12]].forEach(([t, mi]) => { const p = K.pos.get(mi); if (p) ctx.fillText(t, p.x + 3, h - 7); });
    if (this.mode === 'chords' && this.shape && this.shape.k) this.drawKeyShape(ctx, K);
    for (const f of this.flashes) if (f.inst === 'k') {
      const p = K.pos.get(f.mi); if (!p) continue;
      const a = Math.max(0, 1 - (now - f.t0) / 1400);
      ctx.globalAlpha = a; ctx.strokeStyle = f.color; ctx.lineWidth = 3;
      ctx.strokeRect(p.x + 2, K.top + 1, p.w - 4, (p.black ? K.bh : K.bot - K.top) - 2);
      ctx.globalAlpha = 1;
    }
  }

  // keys: this chord's notes filled, the next chord's outlined, an arc from each note to where it goes
  drawKeyShape(ctx, K) {
    const S = this.shape, sa = this.saMidi();
    const box = mi => { const p = K.pos.get(mi); if (!p) return null; const y1 = p.black ? K.top + K.bh : K.bot; return { ...p, y1 }; };
    ctx.save();
    if (S.kNext) for (const mi of S.kNext) {
      const b = box(mi); if (!b) continue;
      ctx.strokeStyle = S.fillNext; ctx.lineWidth = 3; ctx.setLineDash([5, 3]);
      ctx.strokeRect(b.x + 3, K.top + 3, b.w - 6, b.y1 - K.top - 6); ctx.setLineDash([]);
    }
    for (const mi of S.k) {
      const b = box(mi); if (!b) continue;
      ctx.fillStyle = swaraOf(mi, sa) === S.cur.root ? '#6fb6ffcc' : S.fill + 'cc';
      ctx.fillRect(b.x + 2, K.top + 26, b.w - 4, Math.max(8, b.y1 - K.top - 62));
    }
    if (S.kMoves) for (const m of S.kMoves) {
      const a = box(m.from), b = box(m.to); if (!a || !b) continue;
      const xa = a.x + a.w / 2, xb = b.x + b.w / 2, y = K.top + 4;
      if (m.d === 0) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(xa, y + 6, 4, 0, 7); ctx.fill(); continue; }
      ctx.strokeStyle = Math.abs(m.d) <= 2 ? 'rgba(255,231,160,0.9)' : 'rgba(255,138,152,0.9)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(xa, y + 6); ctx.quadraticCurveTo((xa + xb) / 2, y - 4 + 22, xb, y + 6); ctx.stroke();
      ctx.fillStyle = '#ffe7a0'; ctx.font = '600 10px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(`${m.d > 0 ? '+' : ''}${m.d}`, (xa + xb) / 2, y + 16);
    }
    ctx.restore();
  }

  clickGuitar(e) {
    const r = this.g.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const G = this.guitarGeom(r.width, r.height), open = TUNINGS[this.tuning()];
    let best = null, bd = Infinity;
    for (let s = 0; s < 6; s++) for (let n = 0; n <= G.frets; n++) {
      const d = Math.hypot((x - G.cx(n)) / 1.6, y - G.sy(s));
      if (d < bd) { bd = d; best = { s, n }; }
    }
    if (!best || bd > (G.ny1 - G.ny0) / 5) return;
    this.played(open[best.s] + best.n, { inst: 'g', s: best.s, n: best.n });
  }

  clickKeys(e) {
    const r = this.k.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const K = this.keysGeom(r.width, r.height);
    let hit = null;
    if (y >= K.top && y <= K.top + K.bh) for (const [mi, p] of K.pos) if (p.black && x >= p.x && x <= p.x + p.w) hit = mi;
    if (hit == null && y >= K.top && y <= K.bot) for (const [mi, p] of K.pos) if (!p.black && x >= p.x && x <= p.x + p.w) hit = mi;
    if (hit != null) this.played(hit, { inst: 'k', mi: hit });
  }
}
