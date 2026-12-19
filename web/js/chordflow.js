// Chord flow, inside Practice: the seven chords of a thaat at fixed places
// (away on the left, home in the middle, pull on the right), the moves they
// like to make and why, the feeling each tends to carry, a loop you build by
// tapping, played by the app or led by you (tap, keys 1-7, or the mic), and
// the same loop seen through every other thaat.
import { animate } from './bus.js';
import { state, onSettings, SWARA, WESTERN } from './music.js';
import { RAGA_INFO } from './ragas.js';
import { RASAS, RASA } from './map/glossary.js';
import {
  THAATS, MODE_OF, COLOURS, thaatChords, chordNames, chordLabel, nextMoves, tension, rasaOf,
  relatives, compareThaats, PATHS, heardMatches, voicing, shared, leans, swaraName,
  guitarShapes, shapeNear, shapeLinked, stringMoves, keyStart, keyLinked, keyMoves,
} from './chordflow-model.js';
import { TUNINGS } from './fretboard.js';
const REGIONS = { open: 1.5, middle: 6, high: 10 };

const $ = (sel, root) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FILL = { bright: '#ffcf7a', dark: '#7d95ff', tight: '#ff6b7a', wide: '#c78bff', bent: '#e0a0ff', hollow: '#8fe0cf', odd: '#b8b8c8' };
// fixed places: x < 0 away, x > 0 pull, home in the middle with its shadows above and below
const PLACE = [[0, 0], [-0.6, 0.52], [0, -0.64], [-0.74, -0.1], [0.74, -0.1], [0, 0.64], [0.6, 0.52]];
const NAME_STYLES = { swara: 'Sa Re Ga', western: 'C Dm', roman: 'I ii V', all: 'all' };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* not kept */ } };

// A "mode" chooser for the top bar: every thaat by its Western mode name, or
// "from the raga". Kept in step with chord flow's own thaat box; choosing a
// new raga goes back to following the raga.
export function bindModePicker(sel, flow, ragaSel) {
  sel.innerHTML = '<option value="raga">from the raga</option>' + THAATS.map(t => `<option value="${t.name}">${MODE_OF[t.name] ? MODE_OF[t.name].split(' ')[0] + ' · ' : ''}${t.name}</option>`).join('');
  const set = flow.setThaat.bind(flow);
  flow.setThaat = (name, lens) => { set(name, lens); sel.value = name; };
  sel.value = flow.thaatPick;
  sel.onchange = () => flow.setThaat(sel.value, true);
  if (ragaSel) ragaSel.addEventListener('change', () => { if (flow.thaatPick !== 'raga') flow.setThaat('raga', true); });
}

export class ChordFlow {
  constructor(root, practice) {
    this.root = root; this.p = practice;
    this.thaatPick = localStorage.getItem('chordflow.thaat') || 'raga';
    this.style = localStorage.getItem('chordflow.names') || 'all';
    if (!NAME_STYLES[this.style]) this.style = 'all';
    this.sound = localStorage.getItem('chordflow.sound') || 'strum';
    this.pace = +(localStorage.getItem('chordflow.pace') || 2.5);
    this.tapAdds = localStorage.getItem('chordflow.tapAdds') !== '0';
    this.neck = localStorage.getItem('chordflow.neck') || 'shape';      // 'shape' | 'places'
    this.region = localStorage.getItem('chordflow.region') || 'open';
    if (!REGIONS[this.region]) this.region = 'open';
    this.selK = null;           // which step of the loop is selected, when a chip was tapped
    this.loop = load('chordflow.loop', [0, 3, 4, 0]);
    this.saved = load('chordflow.saved', []);
    this.rasaFix = load('chordflow.rasa', {});
    this.sel = null; this.hover = null;
    this.playing = false; this.leading = false; this.at = -1;
    this.lens = null;           // {from, to} after switching thaat with the loop kept
    this.heardText = '';
    this.anim = PLACE.map(() => ({ s: 1, v: 0, glow: 0 }));
    this.edgeA = new Map();     // edge key -> shown alpha
    this.km = null;
    this.build();
    onSettings(() => { this.refresh(); });
    let last = performance.now();
    animate(() => { const now = performance.now(); this.draw(Math.min(0.05, (now - last) / 1000)); last = now; });
  }

  // ---------- what is chosen ----------
  thaatName() {
    if (this.thaatPick !== 'raga') return this.thaatPick;
    const t = RAGA_INFO[state.raga] && RAGA_INFO[state.raga].thaat;
    if (t) return t;
    return THAATS.find(x => x.name === state.raga) ? state.raga : 'Bilawal';
  }
  thaat() { return THAATS.find(t => t.name === this.thaatName()) || THAATS[1]; }
  chords() { return thaatChords(this.thaat().notes); }
  label(ch, style = this.style) { return chordLabel(ch, state.saPc, style); }
  feeling(i) {
    const fix = this.rasaFix[`${this.thaatName()}:${i}`];
    const base = rasaOf(this.chords(), i);
    return fix ? { rasa: fix, word: RASA[fix].en, mine: true } : base;
  }
  focus() {
    if (this.at >= 0 && (this.playing || this.leading)) return this.loop[this.at];
    if (this.sel != null) return this.sel;
    return this.loop.length ? this.loop[this.loop.length - 1] : 0;
  }
  isOn() { return this.p.isOpen() && this.p.mode === 'chords'; }

  // ---------- markup ----------
  build() {
    const thaatOpts = `<option value="raga">from the raga</option>` + THAATS.map(t => `<option value="${t.name}">${t.name}${MODE_OF[t.name] ? ' · ' + MODE_OF[t.name] : ''}</option>`).join('');
    this.root.innerHTML = `
      <div class="cf-bar">
        <label title="the seven notes the chords are built from">thaat <select class="cf-thaat">${thaatOpts}</select></label>
        <div class="seg cf-names" title="how chords are named">${Object.entries(NAME_STYLES).map(([k, v]) => `<button data-v="${k}">${v}</button>`).join('')}</div>
        <div class="seg cf-sound" title="how the app sounds a chord"><button data-v="strum">strum</button><button data-v="keys">keys</button></div>
        <label title="tapping a chord also adds it to your loop"><input type="checkbox" class="cf-tapadds"> tap adds to loop</label>
        <div class="seg cf-neck" title="the neck and keyboard below: one playable shape and how it moves to the next chord, or every place the chord's notes live"><button data-v="shape">shapes and moves</button><button data-v="places">every place</button></div>
        <div class="seg cf-region" title="where on the neck the shapes sit"><button data-v="open">open</button><button data-v="middle">middle</button><button data-v="high">high</button></div>
        <span class="muted cf-where"></span>
      </div>
      <div class="cf-main">
        <canvas class="cf-ring"></canvas>
        <div class="cf-side"></div>
      </div>
      <div class="cf-loopbar">
        <span class="cf-lbl">Your loop</span>
        <div class="cf-chips"></div>
        <div class="cf-ctl">
          <button class="btn small primary cf-play" title="the app plays the loop over and over (Space)">▶ app plays</button>
          <button class="btn small cf-ear" title="the app plays home, then one chord of the thaat; tap where it lives (E)">by ear</button>
          <button class="btn small cf-lead" title="you play it: tap the chord, press its number, or strum it with listening on. It waits for you (L)">you lead</button>
          <label class="cf-pacebox" title="how long the app stays on each chord">each <input type="range" class="cf-pace" min="1" max="8" step="0.5"> <span class="cf-pacev"></span></label>
          <button class="btn small cf-undo" title="take the last chord off (Backspace)">⌫</button>
          <button class="btn small cf-clear" title="empty the loop">clear</button>
          <button class="btn small cf-save" title="keep this loop in your list">save</button>
          <span class="cf-namebox hidden"><input class="cf-name-in" maxlength="80" aria-label="name for this loop"><button class="btn small primary cf-name-ok">keep</button></span>
          <select class="cf-saved" title="your saved loops"></select>
          <button class="btn small map-capture-btn cf-map" title="put this loop on your knowledge map, linked to its thaat and feelings">◆ Map</button>
        </div>
      </div>
      <div class="cf-arc"></div>
      <div class="cf-hints"></div>
      <div class="cf-paths"></div>
      <div class="cf-lens"></div>
      <div class="cf-shapecap"></div>`;
    this.c = $('.cf-ring', this.root);
    new ResizeObserver(() => (this.dirty = true)).observe(this.c);
    this.c.addEventListener('pointerdown', e => { const i = this.hit(e); if (i != null) this.tap(i, 'tap'); });
    this.c.addEventListener('pointermove', e => { const i = this.hit(e); if (i !== this.hover) { this.hover = i; this.c.style.cursor = i == null ? 'default' : 'pointer'; this.renderSide(); this.dirty = true; } });
    this.c.addEventListener('pointerleave', () => { this.hover = null; this.renderSide(); this.dirty = true; });
    const sel = $('.cf-thaat', this.root);
    sel.onchange = () => this.setThaat(sel.value);
    $('.cf-names', this.root).onclick = e => { if (!e.target.dataset.v) return; this.style = e.target.dataset.v; localStorage.setItem('chordflow.names', this.style); this.refresh(); };
    $('.cf-sound', this.root).onclick = e => { if (!e.target.dataset.v) return; this.sound = e.target.dataset.v; localStorage.setItem('chordflow.sound', this.sound); this.syncControls(); };
    $('.cf-neck', this.root).onclick = e => { if (!e.target.dataset.v) return; this.neck = e.target.dataset.v; localStorage.setItem('chordflow.neck', this.neck); this.refresh(); };
    $('.cf-region', this.root).onclick = e => { if (!e.target.dataset.v) return; this.region = e.target.dataset.v; localStorage.setItem('chordflow.region', this.region); this.refresh(); };
    const ta = $('.cf-tapadds', this.root); ta.onchange = () => { this.tapAdds = ta.checked; localStorage.setItem('chordflow.tapAdds', ta.checked ? '1' : '0'); };
    const pace = $('.cf-pace', this.root); pace.oninput = () => { this.pace = +pace.value; localStorage.setItem('chordflow.pace', this.pace); this.syncControls(); };
    $('.cf-play', this.root).onclick = () => this.togglePlay();
    $('.cf-lead', this.root).onclick = () => this.toggleLead();
    $('.cf-ear', this.root).onclick = () => this.toggleEar();
    $('.cf-undo', this.root).onclick = () => this.undo();
    $('.cf-clear', this.root).onclick = () => { this.stop(); this.loop = []; this.changed(); };
    $('.cf-save', this.root).onclick = () => this.saveLoop();
    $('.cf-saved', this.root).onchange = e => { const s = this.saved[+e.target.value]; e.target.value = ''; if (s) { this.stop(); this.loop = [...s.seq]; if (s.thaat) this.setThaat(s.thaat, false); this.changed(); } };
    $('.cf-map', this.root).onclick = () => this.toMap();
    $('.cf-chips', this.root).onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; const k = +b.dataset.k; if (e.target.closest('.x')) { this.stop(); this.loop.splice(k, 1); this.changed(); } else { this.sel = this.loop[k]; this.selK = k; this.playChord(this.loop[k]); this.flash(this.loop[k]); this.refresh(); } };
    $('.cf-hints', this.root).onclick = e => { const b = e.target.closest('[data-i]'); if (b) this.add(+b.dataset.i, true); };
    $('.cf-paths', this.root).onclick = e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      const path = PATHS.find(x => x.id === b.dataset.p);
      this.stop(); this.loop = [...path.seq];
      if (e.target.closest('.cf-in')) this.setThaat(path.home, false);
      this.changed(); this.togglePlay(true);
    };
    $('.cf-lens', this.root).onclick = e => { const b = e.target.closest('[data-t]'); if (b) this.setThaat(b.dataset.t, true); };
    $('.cf-side', this.root).onchange = e => {
      const s = e.target.closest('.cf-rasa'); if (!s) return;
      const key = `${this.thaatName()}:${s.dataset.i}`;
      if (s.value === '') delete this.rasaFix[key]; else this.rasaFix[key] = s.value;
      save('chordflow.rasa', this.rasaFix); this.refresh();
    };
    this.syncControls();
  }

  setThaat(name, lens = true) {
    const before = this.thaat();
    this.thaatPick = name; localStorage.setItem('chordflow.thaat', name);
    const after = this.thaat();
    this.lens = lens && before.name !== after.name ? { from: before, to: after } : null;
    if (this.lens) for (const c of compareThaats(before.notes, after.notes).chords) this.anim[c.i].glow = 1;
    if (this.playing || this.leading) this.lightCurrent();
    this.refresh();
  }

  syncControls() {
    const on = (sel, v) => this.root.querySelectorAll(`${sel} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
    on('.cf-names', this.style); on('.cf-sound', this.sound); on('.cf-neck', this.neck); on('.cf-region', this.region);
    $('.cf-region', this.root).classList.toggle('hidden', this.neck !== 'shape');
    $('.cf-thaat', this.root).value = this.thaatPick;
    $('.cf-tapadds', this.root).checked = this.tapAdds;
    $('.cf-pace', this.root).value = this.pace;
    $('.cf-pacev', this.root).textContent = `${this.pace} s`;
    $('.cf-play', this.root).textContent = this.playing ? '■ stop' : '▶ app plays';
    $('.cf-play', this.root).classList.toggle('on', this.playing);
    $('.cf-lead', this.root).classList.toggle('on', this.leading);
    $('.cf-ear', this.root).classList.toggle('on', !!this.ear);
    $('.cf-ear', this.root).textContent = this.ear ? '■ stop ear' : 'by ear';
    $('.cf-lead', this.root).textContent = this.leading ? '■ stop leading' : 'you lead';
    $('.cf-saved', this.root).innerHTML = `<option value="">your loops (${this.saved.length})</option>` + this.saved.map((s, k) => `<option value="${k}">${esc(s.name)}</option>`).join('');
    const t = this.thaat();
    $('.cf-where', this.root).textContent = `Sa = ${WESTERN[state.saPc]} · ${t.name}${MODE_OF[t.name] ? ` (${MODE_OF[t.name]})` : ''}: ${t.notes.map(swaraName).join(' ')}`;
  }

  changed() { save('chordflow.loop', this.loop); this.refresh(); }
  refresh() {
    if (!this.c) return;
    this.p.dirty = true;
    this.syncControls(); this.renderChips(); this.renderSide(); this.renderArc(); this.renderHints(); this.renderPaths(); this.renderLens(); this.pushShape();
    this.dirty = true;
  }

  // ---------- hearing and adding ----------
  tap(i, how) {
    this.sel = i; this.selK = null;
    this.playChord(i);
    this.flash(i);
    if (this.ear) { this.earAnswer(i); return; }
    if (this.leading) { this.leadHit(i, how); return; }
    if (this.tapAdds && !this.playing) this.add(i, false);
    else this.refresh();
  }
  add(i, sound) {
    if (sound) { this.playChord(i); this.flash(i); }
    this.sel = i;
    this.loop.push(i);
    this.selK = this.loop.length - 1;
    if (this.loop.length > 32) this.loop.shift();
    this.changed();
  }
  undo() { this.stop(); this.loop.pop(); this.changed(); }
  flash(i) { const a = this.anim[i]; a.v += 6; a.glow = 1; this.dirty = true; }

  playChord(i) {
    const ch = this.chords()[i], sa = this.p.saMidi();
    const notes = voicing(ch, sa);
    const v = this.p.voice;
    if (this.sound === 'keys') notes.forEach(n => v.play(n, 'keys', 0, 0.2));
    else notes.forEach((n, k) => v.play(n, 'guitar', k * 0.028, k === 0 ? 0.32 : 0.24));
    this.p.lightChord(ch);
  }

  // the app plays the loop, round and round, one chord every `pace` seconds
  togglePlay(force) {
    if (this.playing && force !== true) { this.stop(); return; }
    if (!this.loop.length) return;
    this.leading = false;
    this.playing = true; this.at = -1;
    const step = () => {
      if (!this.playing) return;
      if (!this.isOn()) { this.stop(); return; }
      this.at = (this.at + 1) % this.loop.length;
      const i = this.loop[this.at];
      this.playChord(i); this.flash(i);
      this.renderChips(); this.renderSide(); this.pushShape();
      this.timer = setTimeout(step, this.pace * 1000);
    };
    clearTimeout(this.timer);
    step();
    this.syncControls();
  }
  // you play it: the app shows the chord it is waiting for and moves on when it hears or sees it
  toggleLead() {
    if (this.leading) { this.stop(); return; }
    if (!this.loop.length) return;
    this.stop();
    this.leading = true; this.at = 0; this.leadTries = 0; this.leadRight = 0;
    this.heardText = 'play the lit chord: tap it, press its number, or strum it (with listening and chords on)';
    this.lightCurrent();
    this.refresh();
  }
  lightCurrent() { if (this.at >= 0 && this.loop.length) this.p.lightChord(this.chords()[this.loop[this.at]]); this.pushShape(); }
  leadHit(i, how) {
    const want = this.loop[this.at];
    this.leadTries++;
    const ch = this.chords();
    if (i === want) {
      this.leadRight++;
      this.heardText = `${how === 'mic' ? 'heard' : 'yes'}: ${this.label(ch[i])}`;
      this.at = (this.at + 1) % this.loop.length;
      if (this.at === 0) this.heardText += ' · round done';
      this.lightCurrent();
    } else {
      this.heardText = `${how === 'mic' ? 'heard' : 'that was'} ${this.label(ch[i])}, waiting for ${this.label(ch[want])}`;
    }
    this.refresh();
  }
  // by ear: home sounds, then a mystery chord from the thaat; tap where it lives.
  // No names on the ring while it waits, so the ear does the work.
  toggleEar() {
    if (this.ear) { this.ear = null; this.heardText = ''; this.refresh(); return; }
    this.stop();
    this.ear = { asked: 0, first: 0 };
    this.earNext();
  }
  earNext() {
    const e = this.ear; if (!e) return;
    let t; do { t = Math.floor(Math.random() * 7); } while (t === e.target && Math.random() < 0.85);
    e.target = t; e.tries = 0; e.done = false;
    this.earPlay();
    this.heardText = 'home, then a chord: where does it live? (R hears it again)';
    this.refresh();
  }
  earPlay() {
    const e = this.ear; if (!e) return;
    this.playChord(0);
    clearTimeout(this.earT);
    this.earT = setTimeout(() => { if (this.ear === e) { this.playChord(e.target); this.p.lightChord(null); } }, 1300);
    this.p.lightChord(null);
  }
  earAnswer(i) {
    const e = this.ear, ch = this.chords();
    if (e.done) { this.earNext(); return; }
    e.tries++;
    if (i === e.target) {
      e.asked++; if (e.tries === 1) e.first++;
      e.done = true;
      this.heardText = `yes: ${this.label(ch[i], 'all')}, the ${ch[i].role.name} · ${e.first} of ${e.asked} first try`;
      clearTimeout(this.earT);
      this.earT = setTimeout(() => { if (this.ear === e && this.isOn()) this.earNext(); }, 1800);
    } else {
      this.heardText = `that was the ${ch[i].role.name} (${this.label(ch[i])}); listen again`;
      if (e.tries >= 3) { e.asked++; e.done = true; this.heardText = `it was ${this.label(ch[e.target], 'all')}, the ${ch[e.target].role.name}. Tap any chord for the next one.`; this.flash(e.target); }
    }
    this.refresh();
  }

  stop() {
    clearTimeout(this.timer);
    if (this.ear) { this.ear = null; clearTimeout(this.earT); this.heardText = ''; }
    const was = this.playing || this.leading;
    this.playing = false; this.leading = false; this.at = -1;
    if (was) { this.p.lightChord(null); this.heardText = ''; this.refresh(); }
  }

  // from the live chord namer (chords.js), when listening is on
  heard(c) {
    if (!c || !this.isOn()) return;
    const ch = this.chords();
    const i = ch.findIndex(x => heardMatches(c.pcs, c.root, x, state.saPc));
    if (i < 0) {
      this.heardText = `heard ${c.name} (${c.pcs.map(p => SWARA[((p - state.saPc) % 12 + 12) % 12]).join(' ')}), not one of ${this.thaatName()}'s seven`;
      this.renderStatus(); return;
    }
    this.flash(i);
    if (this.leading) this.leadHit(i, 'mic');
    else { this.heardText = `heard ${this.label(ch[i])}`; this.sel = i; this.refresh(); }
  }

  key(e) {
    if (!this.isOn()) return false;
    const k = e.key;
    if (/^[1-7]$/.test(k)) { if (!e.repeat) this.tap(+k - 1, 'key'); return true; }
    if (k === 'Backspace') { this.undo(); return true; }
    if (k === ' ' || k === 'Enter') { this.togglePlay(); return true; }
    if (k.toLowerCase() === 'l') { this.toggleLead(); return true; }
    if (k.toLowerCase() === 'e') { this.toggleEar(); return true; }
    if (k.toLowerCase() === 'r' && this.ear) { this.earPlay(); return true; }
    return false;
  }

  // save: a name field opens in place, filled with the loop's swaras; Enter keeps it
  saveLoop() {
    if (!this.loop.length) return;
    const ch = this.chords();
    const box = $('.cf-namebox', this.root), inp = $('.cf-name-in', this.root);
    inp.value = `${this.loop.map(i => swaraName(ch[i].root)).join(' → ')} (${this.thaatName()})`;
    box.classList.remove('hidden'); inp.focus(); inp.select();
    const keep = () => {
      const name = inp.value.trim(); box.classList.add('hidden');
      if (!name) return;
      this.saved.push({ name, seq: [...this.loop], thaat: this.thaatName() });
      save('chordflow.saved', this.saved);
      this.heardText = `kept "${name}" in your loops`;
      this.syncControls(); this.renderStatus();
    };
    $('.cf-name-ok', this.root).onclick = keep;
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') keep(); if (e.key === 'Escape') box.classList.add('hidden'); };
  }

  setKnowledge(km) { this.km = km; }
  async toMap() {
    if (!this.km || !this.loop.length) { this.heardText = this.km ? 'the loop is empty' : 'the map is not ready yet'; this.renderStatus(); return; }
    const data = this.km.data;
    await data.ensure();
    const t = this.thaat(), ch = this.chords();
    const thaatId = 'thaat-' + t.name.toLowerCase();
    if (!data.byId[thaatId]) {
      data.putNode({ id: thaatId, kind: 'concept', title: `${t.name} thaat${MODE_OF[t.name] ? ' · ' + MODE_OF[t.name] : ''}`, note: `Notes: ${t.notes.map(swaraName).join(' ')}.\nChords: ${ch.map(c => this.label(c, 'all')).join('; ')}.`, v: {} }, { undo: false });
    }
    const r = {};
    for (const i of this.loop) { const f = this.feeling(i).rasa; r[f] = (r[f] || 0) + 1; }
    const top = Math.max(...Object.values(r));
    for (const k in r) r[k] = +(r[k] / top).toFixed(2);
    const id = `pg${Date.now().toString(36)}`;
    const roles = this.loop.map(i => ch[i].role.name).join(' → ');
    data.putNode({
      id, kind: 'concept', title: `${this.loop.map(i => swaraName(ch[i].root)).join(' → ')} (${t.name})`,
      note: `Loop: ${this.loop.map(i => this.label(ch[i], 'all')).join('  →  ')}\nRoles: ${roles}\nFeelings: ${this.loop.map(i => this.feeling(i).word).join(', ')}`,
      v: { r, intensity: 5, tension: +(this.loop.reduce((s, i) => s + tension(ch, i), 0) / this.loop.length).toFixed(2) },
      source: { screen: 'Practice · chord flow', raga: state.raga },
    });
    data.putLink({ id: id + 'l', a: id, b: thaatId, kind: 'part of', s: 3, f: null, sug: false }, { undo: false });
    try {
      if (RAGA_INFO[state.raga] && RAGA_INFO[state.raga].thaat === t.name) {
        const rn = this.km.map.ragaNode(state.raga);
        if (rn) data.putLink({ id: id + 'r', a: thaatId, b: rn.id, kind: 'part of', s: 2, f: null, sug: true }, { undo: false });
      }
    } catch { /* the raga link is a nicety */ }
    this.heardText = 'kept on your knowledge map, linked to its thaat';
    this.renderStatus();
  }

  // ---------- shapes on the neck and keys ----------
  // which chord is shown, and which one comes after it
  pair() {
    const L = this.loop;
    if ((this.playing || this.leading) && this.at >= 0 && L.length) return { k: this.at, cur: L[this.at], next: L[(this.at + 1) % L.length] };
    if (this.selK != null && this.selK < L.length && L[this.selK] === this.sel) return { k: this.selK, cur: L[this.selK], next: L[(this.selK + 1) % L.length] };
    const cur = this.sel ?? (L.length ? L[L.length - 1] : 0);
    if (this.sel == null && L.length) return { k: L.length - 1, cur, next: L[0] };
    return { k: null, cur, next: nextMoves(this.chords(), cur)[0].to };
  }
  shapesFor(i) {
    const ch = this.chords()[i], sa = state.saPc, open = TUNINGS[this.p.tuning()];
    const key = `${this.thaatName()}|${sa}|${this.p.tuning()}|${i}`;
    this.shapeCache = this.shapeCache || new Map();
    if (!this.shapeCache.has(key)) this.shapeCache.set(key, guitarShapes(ch.tones.map(t => (t + sa) % 12), (ch.root + sa) % 12, open, 15));
    return this.shapeCache.get(key);
  }
  // shapes for the whole loop, each linked to the one before so the hand moves least
  loopShapes() {
    const at = REGIONS[this.region], saM = this.p.saMidi(), ch = this.chords();
    const g = [], k = [];
    this.loop.forEach((i, n) => {
      const all = this.shapesFor(i);
      g.push(n === 0 || !g[n - 1] ? shapeNear(all, at) : shapeLinked(all, g[n - 1]) || shapeNear(all, at));
      k.push(n === 0 ? keyStart(ch[i], saM) : keyLinked(k[n - 1], ch[i].tones, saM));
    });
    return { g, k };
  }
  pushShape() {
    if (this.neck !== 'shape' || this.ear) { this.p.showShape(null); this.renderShapeCap(null); return; }
    const ch = this.chords(), saM = this.p.saMidi(), open = TUNINGS[this.p.tuning()];
    const { k, cur, next } = this.pair();
    let gC, gN, kC, kN;
    if (k != null && this.loop.length) {
      const L = this.loopShapes(), kn = (k + 1) % this.loop.length;
      gC = L.g[k]; kC = L.k[k];
      gN = this.loop.length > 1 ? L.g[kn] : null; kN = this.loop.length > 1 ? L.k[kn] : null;
      if (this.loop.length > 1 && kn === 0) { gN = shapeLinked(this.shapesFor(next), gC) || gN; kN = keyLinked(kC, ch[next].tones, saM); }
    } else {
      gC = shapeNear(this.shapesFor(cur), REGIONS[this.region]); kC = keyStart(ch[cur], saM);
      gN = gC && shapeLinked(this.shapesFor(next), gC); kN = keyLinked(kC, ch[next].tones, saM);
    }
    const info = {
      cur: ch[cur], next: ch[next], g: gC, gNext: gN, k: kC, kNext: kN,
      gMoves: gC && gN ? stringMoves(gC, gN, open) : null, kMoves: kC && kN ? keyMoves(kC, kN) : null,
      fill: FILL[ch[cur].colour], fillNext: FILL[ch[next].colour],
    };
    this.p.showShape(info);
    this.renderShapeCap(info);
  }
  renderShapeCap(info) {
    const el = $('.cf-shapecap', this.root);
    if (!info) { el.innerHTML = this.neck === 'places' ? '<span class="muted">Below: every place the chord\'s notes live on the neck and keys.</span>' : ''; return; }
    const nm = c => this.label(c, this.style === 'all' ? 'swara' : this.style);
    const gm = (info.gMoves || []).filter(Boolean);
    const count = kind => gm.filter(m => m.kind === kind).length;
    const parts = [];
    const fing = (n, one, many) => `${n} finger${n > 1 ? 's' : ''} ${n > 1 ? many : one}`;
    if (gm.length) {
      if (count('stays')) parts.push(fing(count('stays'), 'stays', 'stay'));
      if (count('steps')) parts.push(fing(count('steps'), 'moves a fret or two', 'move a fret or two'));
      if (count('jumps')) parts.push(fing(count('jumps'), 'jumps', 'jump'));
      const io = count('starts') + count('stops');
      if (io) parts.push(`${io} string${io > 1 ? 's' : ''} ${io > 1 ? 'join or drop out' : 'joins or drops out'}`);
    }
    const km = info.kMoves || [];
    const kStay = km.filter(m => m.d === 0).length, kHalf = km.filter(m => Math.abs(m.d) === 1).length;
    const g = info.g;
    el.innerHTML = `<span class="cf-lbl">On the neck and keys</span> <b style="color:${info.fill}">${esc(nm(info.cur))}</b> <span class="muted">(filled${g ? `, around fret ${g.lo || 'open'}` : ''})</span> → <b style="color:${info.fillNext}">${esc(nm(info.next))}</b> <span class="muted">(rings)</span>` +
      (parts.length ? ` · guitar: ${parts.join(', ')}` : '') +
      (km.length ? ` · keys: ${kStay ? `${kStay} note${kStay > 1 ? 's' : ''} held` : 'no note held'}${kHalf ? `, ${kHalf} note${kHalf > 1 ? 's slide' : ' slides'} a half step` : ''}` : '') +
      (!g ? ' · <span class="muted">no playable shape for this chord in this tuning; showing every place</span>' : '');
  }

  // ---------- the text parts ----------
  renderChips() {
    const ch = this.chords();
    $('.cf-chips', this.root).innerHTML = this.loop.length ? this.loop.map((i, k) => {
      const f = this.feeling(i);
      const now = k === this.at && (this.playing || this.leading);
      return `<span class="cf-chip${now ? ' now' : ''}" data-k="${k}" style="--fill:${FILL[ch[i].colour]};--rasa:${RASA[f.rasa].col}" title="${esc(ch[i].role.name + ' · ' + f.word)}"><b>${esc(this.label(ch[i], this.style === 'all' ? 'swara' : this.style))}</b>${this.style === 'all' ? `<i>${esc(chordNames(ch[i], state.saPc).western)} · ${esc(ch[i].roman)}</i>` : ''}<span class="x" title="take it out">×</span></span>`;
    }).join('<span class="cf-arrow">→</span>') : '<span class="muted">tap chords on the ring, press 1 to 7, or pick a path below</span>';
    this.renderStatus();
  }
  renderStatus() {
    let el = $('.cf-status', this.root);
    if (!el) { el = document.createElement('div'); el.className = 'cf-status'; $('.cf-loopbar', this.root).after(el); }
    const tally = this.leading && this.leadTries ? ` · ${this.leadRight} of ${this.leadTries} right` : '';
    el.innerHTML = this.heardText ? `<span>${esc(this.heardText)}</span><span class="muted">${tally}</span>` : '';
  }

  // the loop as a story: roles and the feeling arc, coloured by rasa
  renderArc() {
    const ch = this.chords();
    if (!this.loop.length) { $('.cf-arc', this.root).innerHTML = ''; return; }
    const parts = this.loop.map(i => {
      const f = this.feeling(i), t = tension(ch, i);
      return `<span class="cf-arcstep" style="--rasa:${RASA[f.rasa].col};--t:${t}"><span class="bar"></span>${esc(ch[i].role.name)}<small>${esc(f.word)}</small></span>`;
    });
    $('.cf-arc', this.root).innerHTML = `<span class="cf-lbl">The story</span>${parts.join('')}<span class="muted small cf-arcnote">bar height = distance from rest; colour = rasa (tendencies, not rules; re-tag any chord on the right)</span>`;
  }

  renderHints() {
    const ch = this.chords();
    const from = this.loop.length ? this.loop[this.loop.length - 1] : 0;
    const all = nextMoves(ch, from), sum = all.reduce((a, m) => a + m.w, 0) || 1;
    const moves = all.slice(0, 3);
    const close = this.loop.length > 1 && from !== 0 ? (this.loop[0] === 0 ? ' Back to home closes the circle.' : '') : '';
    $('.cf-hints', this.root).innerHTML = `<span class="cf-lbl">After ${esc(this.label(ch[from], this.style === 'all' ? 'swara' : this.style))}, usually</span>` +
      moves.map(m => `<button class="btn small cf-hint" data-i="${m.to}" style="--fill:${FILL[ch[m.to].colour]};--w:${(m.w / sum).toFixed(2)}" title="add it to the loop. The bar is how strongly it pulls there (habit plus half-step leans), not a song count"><b>${esc(this.label(ch[m.to], this.style === 'all' ? 'swara' : this.style))}</b> <span class="muted">${esc(ch[m.to].role.name)} · ${esc(this.feeling(m.to).word)}</span><small>${esc(m.why)}</small></button>`).join('') +
      (close ? `<span class="muted small">${close}</span>` : '');
  }

  renderPaths() {
    const ch = this.chords(), me = this.thaatName();
    $('.cf-paths', this.root).innerHTML = `<span class="cf-lbl">Paths people walk</span>` + PATHS.map(p =>
      `<button class="btn small cf-path${p.home === me ? ' home' : ''}" data-p="${p.id}" title="${esc(p.feel)}"><b>${esc(p.name)}</b> <span class="muted">${esc(p.seq.map(i => this.label(ch[i], this.style === 'all' ? 'swara' : this.style).split(' ')[0]).join(' ') )}</span>${p.home !== me ? ` <span class="cf-in" title="play it in ${p.home}, where it sounds most like itself">in ${p.home}</span>` : ''}</button>`).join('');
  }

  // the same loop through every thaat, and what changes
  renderLens() {
    const t = this.thaat();
    const rel = relatives(t.notes);
    let diff = '';
    if (this.lens) {
      const d = compareThaats(this.lens.from.notes, this.lens.to.notes);
      const ch = d.chords.map(c => `${swaraName(c.from.root)}${c.from.root !== c.to.root ? '→' + swaraName(c.to.root) : ''} chord ${COLOURS[c.from.colour].word} → ${COLOURS[c.to.colour].word}${this.loop.includes(c.i) ? ' <b>(in your loop)</b>' : ''}`);
      diff = `<div class="cf-diff">${esc(this.lens.from.name)} → ${esc(t.name)}: ${d.notes.map(n => `${swaraName(n.from)} becomes ${swaraName(n.to)}`).join(', ') || 'same notes'}. ${ch.length ? 'Changed: ' + ch.join('; ') + '.' : ''}</div>`;
    }
    const relText = rel.length ? `Same seven notes, Sa moved: ${rel.map(r => `<b>${r.thaat}</b> starts on your ${swaraName(r.saAt)}`).join(' · ')}. That is all a mode is.` : `${t.name} has no Western mode: its notes do not come from the plain major scale moved to another start.`;
    $('.cf-lens', this.root).innerHTML = `<span class="cf-lbl">Hear your loop in</span>` +
      THAATS.map(x => `<button class="btn small${x.name === t.name ? ' on' : ''}" data-t="${x.name}" title="${esc(x.mood)}">${x.name}${MODE_OF[x.name] ? `<small>${MODE_OF[x.name].split(' ')[0]}</small>` : ''}</button>`).join('') +
      `${diff}<div class="cf-rel muted">${relText}</div>`;
  }

  renderSide() {
    const ch = this.chords();
    if (this.ear && !this.ear.done) { $('.cf-side', this.root).innerHTML = '<p class="muted">Listening test: the names come back once you answer.</p><p class="muted">Home has no pull at all. Away feels like a door opening. Pull leans forward and wants to resolve. Shadow home sounds like home in a different light.</p>'; return; }
    const i = this.hover ?? this.focus();
    const c = ch[i], n = chordNames(c, state.saPc), f = this.feeling(i);
    const home = ch[0];
    const sh = shared(c, home), ln = leans(c, home);
    const moves = nextMoves(ch, i).slice(0, 3);
    const notes = c.tones.map(x => `<b>${swaraName(x)}</b> <span class="muted">${WESTERN[(state.saPc + x) % 12]}</span>`).join(' · ');
    const t = tension(ch, i);
    const opts = `<option value="">${esc(rasaOf(ch, i).word)} (${rasaOf(ch, i).rasa}) · usual</option>` + RASAS.map(r => `<option value="${r.id}"${f.mine && f.rasa === r.id ? ' selected' : ''}>${r.id} · ${r.en}</option>`).join('');
    $('.cf-side', this.root).innerHTML = `
      ${this.constellation(c, home)}
      <div class="cf-name" style="--fill:${FILL[c.colour]}">${esc(n.swara)}</div>
      <div class="cf-alt">${esc(n.western)} · ${esc(n.roman)} · ${COLOURS[c.colour].western}</div>
      <div class="cf-notes">${notes}</div>
      <p><b>${esc(c.role.name)}</b> <span class="muted">(${c.role.family})</span>: ${esc(c.role.what)}</p>
      <div class="cf-tension"><span>rest</span><i><b style="width:${Math.round(t * 100)}%"></b></i><span>tension</span></div>
      <p class="muted">${i === 0 ? 'This is home.' : `${sh.length ? `Holds ${sh.map(swaraName).join(' and ')} from home. ` : 'Shares nothing with home. '}${ln.length ? ln.map(l => `${swaraName(l.from)} is a half step ${l.dir === 'up' ? 'below' : 'above'} ${swaraName(l.to)}`).join('; ') + ', so it wants to move.' : ''}`}</p>
      <p>Feeling: <select class="cf-rasa" data-i="${i}" style="--rasa:${RASA[f.rasa].col}">${opts}</select></p>
      <p class="muted">Goes to: ${moves.map(m => `<b>${esc(this.label(ch[m.to], 'swara').split(' ')[0])}</b> (${esc(m.why)})`).join('; ')}</p>`;
  }

  // the chord as a shape on the 12-swara circle (Sa at the top): the thaat's
  // notes as dots, home as a faint outline, this chord filled
  constellation(c, home) {
    const t = this.thaat(), R = 44, C = 54;
    const pt = k => [C + R * Math.sin(k * Math.PI / 6), C - R * Math.cos(k * Math.PI / 6)];
    const poly = tones => tones.map(pt).map(p => p.map(v => v.toFixed(1)).join(',')).join(' ');
    let dots = '';
    for (let k = 0; k < 12; k++) {
      const [x, y] = pt(k), inT = t.notes.includes(k), inC = c.tones.includes(k);
      dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${inC ? 5 : inT ? 3.5 : 2}" fill="${inC ? '#fff' : inT ? '#8a8aa6' : '#2c2c40'}"/>`;
      if (inT) { const [lx, ly] = [C + (R + 11) * Math.sin(k * Math.PI / 6), C - (R + 11) * Math.cos(k * Math.PI / 6)]; dots += `<text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}">${SWARA[k]}</text>`; }
    }
    return `<svg class="cf-const" viewBox="-6 -6 120 120" width="120" height="120"><circle cx="${C}" cy="${C}" r="${R}" fill="none" stroke="#1c1c2c"/>
      <polygon points="${poly(home.tones)}" fill="none" stroke="#e8e6df55" stroke-dasharray="3 3"/>
      <polygon points="${poly(c.tones)}" fill="${FILL[c.colour]}44" stroke="${FILL[c.colour]}" stroke-width="2"/>${dots}</svg>`;
  }

  // ---------- the ring ----------
  geom() {
    const r = this.c.getBoundingClientRect();
    const w = r.width, h = r.height, R = Math.min(w * 0.44, h * 0.42);
    const cx = w / 2, cy = h / 2 + 6;
    const nr = Math.max(24, Math.min(46, R * 0.2));
    return { w, h, R, cx, cy, nr, at: i => [cx + PLACE[i][0] * R * 1.15, cy + PLACE[i][1] * R] };
  }
  hit(e) {
    const r = this.c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const G = this.geom();
    for (let i = 0; i < 7; i++) { const [px, py] = G.at(i); if (Math.hypot(x - px, y - py) < G.nr * 1.15) return i; }
    return null;
  }

  draw(dt) {
    if (!this.isOn()) return;
    // springs: each chord settles back to rest size; glows fade; then drawing stops
    let moving = false;
    const focus = this.focus();
    this.anim.forEach((a, i) => {
      const target = (this.playing || this.leading) && i === focus ? 1.18 : i === this.hover ? 1.08 : 1;
      a.v += ((target - a.s) * 120 - a.v * 14) * dt;
      a.s += a.v * dt;
      a.glow = Math.max(0, a.glow - dt * 1.4);
      if (Math.abs(a.v) > 0.002 || Math.abs(target - a.s) > 0.002 || a.glow > 0) moving = true;
    });
    const moves = nextMoves(this.chords(), focus);
    const wmax = moves[0].w || 1;
    const want = new Map(moves.slice(0, 3).map(m => [`${focus}>${m.to}`, m.w / wmax]));
    for (const k of new Set([...want.keys(), ...this.edgeA.keys()])) {
      const cur = this.edgeA.get(k) || 0, tgt = want.get(k) || 0;
      const nx = cur + (tgt - cur) * Math.min(1, dt * 8);
      if (Math.abs(nx - tgt) > 0.003) moving = true;
      if (tgt === 0 && nx < 0.01) this.edgeA.delete(k); else this.edgeA.set(k, nx);
    }
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.paint();
  }

  paint() {
    const c = this.c;
    if (!c.getClientRects().length) return;
    const G = this.geom();
    const W = Math.max(10, Math.round(G.w * devicePixelRatio)), H = Math.max(10, Math.round(G.h * devicePixelRatio));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.fillStyle = '#07070d'; ctx.fillRect(0, 0, G.w, G.h);
    const ch = this.chords();
    // the three regions, quiet
    const zone = (x, col, word) => {
      const g = ctx.createRadialGradient(x, G.cy, 0, x, G.cy, G.R * 0.9);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, G.w, G.h);
      ctx.fillStyle = '#6a6a84'; ctx.font = '600 12px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(word, x, 18);
    };
    zone(G.cx - G.R * 0.8, 'rgba(232,106,146,0.07)', '← away');
    zone(G.cx, 'rgba(232,230,223,0.06)', 'home');
    zone(G.cx + G.R * 0.8, 'rgba(245,135,58,0.08)', 'pull →');
    // your loop, as a faint path through the places
    if (this.loop.length > 1) {
      ctx.strokeStyle = 'rgba(71,209,195,0.28)'; ctx.lineWidth = 2; ctx.setLineDash([5, 6]);
      ctx.beginPath();
      this.loop.forEach((i, k) => { const [x, y] = G.at(i); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke(); ctx.setLineDash([]);
    }
    // where the focused chord likes to go
    for (const [k, a] of this.edgeA) {
      const [from, to] = k.split('>').map(Number);
      this.arrow(ctx, G, from, to, a);
    }
    // the chords
    const focus = this.focus();
    for (let i = 0; i < 7; i++) {
      const [x, y] = G.at(i), A = this.anim[i], r = G.nr * A.s;
      const f = this.feeling(i);
      if (A.glow > 0 || ((this.playing || this.leading) && i === focus)) {
        const gl = Math.max(A.glow, (this.playing || this.leading) && i === focus ? 0.55 : 0);
        const g = ctx.createRadialGradient(x, y, r * 0.6, x, y, r * 2.2);
        g.addColorStop(0, `rgba(255,231,160,${0.5 * gl})`); g.addColorStop(1, 'rgba(255,231,160,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, 7); ctx.fill();
      }
      ctx.strokeStyle = this.ear && !this.ear.done ? '#2a2a3e' : RASA[f.rasa].col; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke();
      ctx.fillStyle = this.ear && !this.ear.done ? '#3a3a52' : FILL[ch[i].colour]; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      if (i === this.sel && !(this.playing || this.leading)) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r + 9, 0, 7); ctx.stroke(); }
      const n = chordNames(ch[i], state.saPc);
      const hideName = this.ear && !this.ear.done;
      const lines = hideName ? [String(i + 1)] : this.style === 'all' ? [swaraName(ch[i].root), `${n.western} · ${n.roman}`] : this.style === 'swara' ? [swaraName(ch[i].root), COLOURS[ch[i].colour].word] : [this.style === 'western' ? n.western : n.roman];
      ctx.fillStyle = hideName ? '#dcdcea' : '#0a0a12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(r * 0.5)}px system-ui`;
      ctx.fillText(lines[0], x, y - (lines.length > 1 ? r * 0.16 : 0));
      if (lines[1]) { ctx.font = `${Math.max(9, Math.round(r * 0.28))}px system-ui`; ctx.fillText(lines[1], x, y + r * 0.38); }
      // place number (the key) and role under it
      ctx.fillStyle = '#9a9ab4'; ctx.font = '11px system-ui'; ctx.textBaseline = 'top';
      ctx.fillText(`${i + 1} · ${ch[i].role.name}`, x, y + r + 9);
      // positions in the loop
      const at = this.loop.map((v, k) => (v === i ? k + 1 : 0)).filter(Boolean);
      if (at.length) {
        ctx.fillStyle = '#47d1c3'; ctx.font = '600 10px system-ui'; ctx.textBaseline = 'bottom';
        ctx.fillText(at.slice(0, 5).join(' ') + (at.length > 5 ? '…' : ''), x, y - r - 7);
      }
      ctx.textBaseline = 'alphabetic';
    }
  }

  arrow(ctx, G, a, b, alpha) {
    const [x1, y1] = G.at(a), [x2, y2] = G.at(b);
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const sx = x1 + ux * (G.nr + 8), sy = y1 + uy * (G.nr + 8), ex = x2 - ux * (G.nr + 12), ey = y2 - uy * (G.nr + 12);
    const mx = (sx + ex) / 2 - uy * len * 0.12, my = (sy + ey) / 2 + ux * len * 0.12;
    ctx.strokeStyle = `rgba(255,231,160,${0.85 * alpha})`; ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 1 + 4 * alpha;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
    const ax = ex - mx, ay = ey - my, al = Math.hypot(ax, ay) || 1, hx = ax / al, hy = ay / al, s = 7 + 4 * alpha;
    ctx.beginPath(); ctx.moveTo(ex + hx * 2, ey + hy * 2); ctx.lineTo(ex - hx * s - hy * s * 0.6, ey - hy * s + hx * s * 0.6); ctx.lineTo(ex - hx * s + hy * s * 0.6, ey - hy * s - hx * s * 0.6); ctx.closePath(); ctx.fill();
  }
}
