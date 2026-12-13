// Pattern analyser: how notes, steps, beats, the kit and the sound build up,
// cycle by cycle. Same views for your live playing and for a loaded song.
//
//  build-up strip  one column per cycle (avartan), one row per kit piece and
//                  layer, with section letters (A, B, A′ ...) on top
//  cycle grid      the matras of one or more cycles; every kit piece, the
//                  notes of each layer with the step between them, and the
//                  sound (loud, bright, tail, grit) per beat
//  stacked         one layer, every cycle under the one before
//
// Drag across the grid to mark a stretch; marks are saved with the song.
// Right-click a hit to move it to another kit piece or remove it; shift-click
// an empty cell to add one.
import { animate, subscribe } from './bus.js';
import { state, onSettings, label, nearest, centsFromSa, TAALS } from './music.js';
import { stepName } from './track.js';
import {
  LANE_COLORS, LAYER_COLORS, scaleBeats, makeGrid, applyFixes, cycleSummaries, sections, groupsFor, withSteps,
} from './pattern-model.js';
import { drawDissect, dissectInfo } from './dissect.js';

const $ = (sel, el) => el.querySelector(sel);
const MARK_COLORS = ['#ffd166', '#47d1c3', '#ff5d73', '#6fb6ff', '#c58cff', '#9be564'];
const FX = [
  { k: 'loud', name: 'loud', color: '#e8e8f4', norm: v => Math.max(0, Math.min(1, (v + 60) / 50)) },
  { k: 'bright', name: 'bright', color: '#ffd166', norm: v => (v > 0 ? Math.max(0, Math.min(1, Math.log2(v / 150) / 6)) : 0) },
  { k: 'tail', name: 'tail', color: '#6fb6ff', norm: v => v },
  { k: 'grit', name: 'grit', color: '#ff5d73', norm: v => v },
];
const clock = s => `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`;
const hzOf = midi => 440 * Math.pow(2, (midi - 69) / 12);
const swaraOf = midi => { const n = nearest(centsFromSa(hzOf(midi))); return label(n.idx, n.octave); };
const signed = n => (n > 0 ? '↑' : n < 0 ? '↓' : '=') + (n ? stepName(n) : '');

export class PatternView {
  constructor(root, songPanel) {
    this.root = root;
    this.songs = songPanel;
    this.src = 'song';
    this.view = 'cycle';
    this.focus = 'all';          // 'all' or one track's name
    this.liveFrames = [];        // your playing, for the dissect view
    this.data = { song: null, live: null };
    this.user = { song: null, live: null };
    this.sel = 0;               // first cycle shown in the grid
    this.follow = true;
    this.scroll = 0;            // stacked view, px
    this.hover = null;
    this.drag = null;
    this.liveT = 0;
    this.liveWin = 180;
    this.hold = false;
    this.render();
    subscribe(f => {
      if (f.src !== 'you') return;
      this.liveT = f.t;
      // your playing, for the dissect view (10 minutes)
      const ot = new Float32Array(8);
      for (const [k, db] of f.ot || []) if (k <= 8) ot[k - 1] = Math.max(0, Math.min(1, (db + 100) / 100));
      this.liveFrames.push({ t: f.t, f0: f.f0, conf: f.conf, rms: f.rms, ot, onset: f.onset });
      if (this.liveFrames.length > 30000) this.liveFrames.splice(0, 3000);
      if (this.liveFrames.length > 1 && f.t < this.liveFrames[this.liveFrames.length - 2].t) this.liveFrames = [this.liveFrames[this.liveFrames.length - 1]];
    });
    onSettings(() => { this.dirty = true; });
    setInterval(() => this.pollLive(), 3000);
    animate(() => this.tick());
  }

  // ------------------------------------------------------------ layout ----
  render() {
    this.root.innerHTML = `
      <div class="panel-head"><span>Pattern</span>
        <div class="seg pat-src"><button data-v="song" title="the song open in Songs">reference song</button><button data-v="live" title="the last minutes of your playing">you, live</button></div>
        <div class="seg pat-view"><button data-v="cycle" title="one or more cycles, every layer">cycle</button><button data-v="stack" title="one layer, every cycle under the one before">stacked</button><button data-v="tunnel" title="3D: each cycle a ring, the rings run into depth">tunnel</button><button data-v="kit" title="3D: the kit from the stool, lighting up as it's played">kit</button><button data-v="dissect" title="every track on one time axis: pitch line, notes and steps, hit timing, overtones, loudness, and how the tracks line up">dissect</button></div>
        <span class="pat-focus-w" title="look at every track together, or one at a time">tracks <span class="seg pat-focus"></span></span>
        <span class="pat-title muted"></span>
      </div>
      <div class="pat-ctl">
        <label title="cycle length (avartan); auto is found from the repeats">cycle <select class="pat-cycle"></select></label>
        <span class="pat-pair" title="move sam (the first matra) one beat"><button class="btn small sam-l">◀ sam</button><button class="btn small sam-r">sam ▶</button></span>
        <span class="pat-pair" title="the beat the analyser found may be twice or half the one you feel"><button class="btn small mul-h">beats ½</button><button class="btn small mul-d">beats ×2</button></span>
        <label title="steps per matra">split <span class="seg pat-sub"><button data-v="1">1</button><button data-v="2">2</button><button data-v="3">3</button><button data-v="4">4</button></span></label>
        <label class="pat-showw" title="cycles side by side">show <span class="seg pat-show"><button data-v="1">1</button><button data-v="2">2</button><button data-v="4">4</button></span></label>
        <span class="pat-dis hidden"><button class="btn small dis-loop" title="loop what's on screen">⟲ loop this</button>
          <label title="slower, same pitch">speed <span class="seg pat-speed"><button data-v="0.5">50%</button><button data-v="0.75">75%</button><button data-v="1">100%</button></span></label></span>
        <button class="btn small pat-follow" title="the grid follows the music">follow</button>
        <span class="pat-pair"><button class="btn small prev" title="earlier cycle">◀</button><button class="btn small next" title="later cycle">▶</button></span>
        <span class="pat-live hidden"><select class="pat-win" title="how much of your playing to analyse"><option value="60">last 1 min</option><option value="180" selected>last 3 min</option><option value="600">last 10 min</option></select>
          <button class="btn small pat-hold" title="stop updating, to look closely">hold</button><button class="btn small pat-clear" title="forget what you played so far">clear</button></span>
        <span class="pat-info muted small"></span>
      </div>
      <canvas class="pat-strip"></canvas>
      <div class="pat-body"><canvas class="pat-grid"></canvas><div class="pat-3d hidden"></div>
        <div class="pat-side"><div class="pat-side-head">Your marks <span class="muted small">drag on the grid to add</span></div><div class="pat-marks"></div>
          <div class="pat-legend muted small"></div></div></div>
      <div class="pat-inspect muted small">&nbsp;</div>
      <div class="pat-menu hidden"></div>
      <div class="pat-dialog hidden">
        <div class="muted small pat-d-what"></div>
        <input class="pat-d-label" placeholder="name it: 7 over 4 here, fill builds, Ma bends..." maxlength="200">
        <div class="pat-d-colors"></div>
        <textarea class="pat-d-note" rows="3" placeholder="notes (optional)"></textarea>
        <div class="fb-actions"><button class="btn small pat-d-del hidden">delete</button><span style="flex:1"></span><button class="btn small pat-d-cancel">cancel</button><button class="btn small primary pat-d-save">save</button></div>
      </div>`;
    const r = this.root;
    this.strip = $('.pat-strip', r);
    this.grid = $('.pat-grid', r);
    this.segs();
    $('.pat-cycle', r).onchange = e => this.setCycle(e.target.value);
    $('.sam-l', r).onclick = () => this.shiftSam(-1);
    $('.sam-r', r).onclick = () => this.shiftSam(1);
    $('.mul-h', r).onclick = () => this.setMul(0.5);
    $('.mul-d', r).onclick = () => this.setMul(2);
    $('.pat-follow', r).onclick = () => { this.follow = !this.follow; this.syncButtons(); };
    $('.prev', r).onclick = () => { this.follow = false; this.disWin = null; this.sel = Math.max(0, this.sel - 1); this.syncButtons(); this.dirty = true; };
    $('.next', r).onclick = () => { this.follow = false; this.disWin = null; this.sel = Math.min((this.model?.grid.cycles.length || 1) - 1, this.sel + 1); this.syncButtons(); this.dirty = true; };
    $('.dis-loop', r).onclick = () => { const w = this.window(); if (w) this.loop(w.t0, w.t1); };
    $('.pat-speed', r).onclick = e => { const v = e.target.dataset.v; if (v) this.setSpeed(+v); };
    $('.pat-focus', r).onclick = e => { const v = e.target.dataset.v; if (v) { this.focus = v; this.syncButtons(); this.dirty = true; } };
    $('.pat-win', r).onchange = e => { this.liveWin = +e.target.value; this.pollLive(true); };
    $('.pat-hold', r).onclick = () => { this.hold = !this.hold; this.syncButtons(); };
    $('.pat-clear', r).onclick = async () => { await fetch('/api/pattern/live/clear', { method: 'POST' }); this.data.live = null; this.rebuild(); };
    this.initPointer();
    this.initDialog();
    for (const c of [this.strip, this.grid]) new ResizeObserver(() => { this.dirty = true; }).observe(c);
    this.syncButtons();
  }

  segs() {
    const r = this.root;
    const seg = (cls, fn) => { $(cls, r).onclick = e => { const v = e.target.dataset.v; if (v != null) fn(v); }; };
    seg('.pat-src', v => { this.src = v; this.sel = 0; this.scroll = 0; this.loadUser(); this.rebuild(); if (v === 'live') this.pollLive(true); this.syncButtons(); });
    seg('.pat-view', v => { this.view = v; this.syncButtons(); this.dirty = true; if (this.is3d()) this.ensure3d(); });
    seg('.pat-sub', v => this.setCyc({ sub: +v }));
    seg('.pat-show', v => this.setCyc({ show: +v }));
  }

  syncButtons() {
    const r = this.root;
    const on = (cls, v) => r.querySelectorAll(`${cls} button`).forEach(b => b.classList.toggle('on', b.dataset.v === String(v)));
    on('.pat-src', this.src); on('.pat-view', this.view);
    const c = this.cyc();
    on('.pat-sub', c.sub); on('.pat-show', c.show);
    $('.pat-follow', r).classList.toggle('on', this.follow);
    $('.pat-hold', r).classList.toggle('on', this.hold);
    $('.pat-live', r).classList.toggle('hidden', this.src !== 'live');
    r.querySelectorAll('.pat-focus button').forEach(b => b.classList.toggle('on', b.dataset.v === this.focus));
    $('.pat-focus-w', r).classList.toggle('hidden', this.view === 'tunnel' || this.view === 'kit');
    $('.pat-dis', r).classList.toggle('hidden', this.view !== 'dissect');
    r.querySelectorAll('.pat-speed button').forEach(b => b.classList.toggle('on', +b.dataset.v === (this.speed || 1)));
    $('.pat-showw', r).classList.toggle('hidden', this.view !== 'cycle' && this.view !== 'dissect');
    this.grid.classList.toggle('hidden', this.is3d());
    $('.pat-3d', r).classList.toggle('hidden', !this.is3d());
    if (this.p3d && this.is3d() && this.p3d.mode !== this.view) this.p3d.setMode(this.view);
  }

  is3d() { return this.view === 'tunnel' || this.view === 'kit'; }

  async ensure3d() {
    if (this.p3d || this.loading3d) return;
    this.loading3d = true;
    const { Pattern3D } = await import('./pattern3d.js?v=21');
    this.p3d = new Pattern3D($('.pat-3d', this.root), this);
    this.p3d.setModel(this.model);
    this.p3d.setMode(this.view);
  }

  // a bead clicked in 3D
  pick3d(ref) {
    const m = this.model;
    if (!m) return;
    const w = m.grid.where(ref.hit.t);
    this.follow = false; this.syncButtons();
    this.sel = ref.c; this.dirty = true;
    this.inspect({ c: ref.c, m: w.m, hitObj: ref.hit, hm: w.m });
  }

  // ------------------------------------------------------------- data ----
  cyc() {
    const u = this.user[this.src];
    return { beats: 0, sam: -1, sub: 4, mul: 1, taal: '', show: 1, ...(u && u.cycle ? u.cycle : {}) };
  }

  setCyc(patch) {
    const u = this.user[this.src] || (this.user[this.src] = { marks: [], fixes: [], cycle: null });
    u.cycle = { ...this.cyc(), ...patch };
    this.saveUser(); this.rebuild(); this.syncButtons();
  }

  setCycle(v) {
    if (v === 'auto') this.setCyc({ beats: 0, taal: '', sam: -1 });
    else if (v.startsWith('taal:')) { const name = v.slice(5); this.setCyc({ beats: TAALS[name].matras, taal: name }); }
    else this.setCyc({ beats: +v.slice(2), taal: '' });
  }

  shiftSam(d) {
    if (!this.model) return;
    const { L, sam } = this.model.grid;
    this.setCyc({ sam: (((sam + d) % L) + L) % L });
  }

  setMul(f) {
    const c = this.cyc();
    const mul = Math.max(0.25, Math.min(4, c.mul * f));
    // keep the cycle the same length in time
    const beats = c.beats ? Math.max(1, Math.round(c.beats * f)) : 0;
    this.setCyc({ mul, beats, taal: beats === c.beats ? c.taal : '', sam: -1 });
  }

  userUrl() {
    if (this.src === 'live') return '/api/pattern/live/user';
    const id = this.songs.song?.id;
    return id ? `/api/library/${id}/pattern/user` : null;
  }

  async loadUser() {
    const url = this.userUrl();
    if (!url) return;
    const key = this.src;
    try { this.user[key] = await (await fetch(url)).json(); } catch { this.user[key] = { marks: [], fixes: [], cycle: null }; }
    this.rebuild(); this.syncButtons();
  }

  saveUser() {
    clearTimeout(this.saveTimer);
    const url = this.userUrl(), body = this.user[this.src];
    if (!url || !body) return;
    this.saveTimer = setTimeout(() => fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { }), 500);
  }

  async loadSong() {
    const id = this.songs.song?.id;
    this.songId = id;
    this.data.song = null; this.user.song = null; this.sel = 0; this.scroll = 0;
    this.rebuild();
    if (!id) return;
    const t0 = performance.now();
    const clockT = setInterval(() => this.info(`Working out the pattern of this song… ${Math.round((performance.now() - t0) / 1000)} s (only the first time; it's saved after)`), 500);
    try {
      const r = await fetch(`/api/library/${id}/pattern`).finally(() => clearInterval(clockT));
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || r.statusText);
      if (this.songs.song?.id !== id) return;
      this.data.song = j;
      const u = await (await fetch(`/api/library/${id}/pattern/user`)).json();
      this.user.song = u;
      this.rebuild(); this.syncButtons();
    } catch (e) { this.info(`Couldn't analyse the pattern: ${e.message}`); }
  }

  async pollLive(force) {
    if (this.src !== 'live' || (this.hold && !force)) return;
    if (!force && this.liveT === this.lastPolledT) return;
    this.lastPolledT = this.liveT;
    if (!this.user.live) this.loadUser();
    try {
      const j = await (await fetch(`/api/pattern/live?seconds=${this.liveWin}`)).json();
      this.data.live = j.empty ? null : j;
      this.rebuild();
    } catch { }
  }

  info(msg) { $('.pat-info', this.root).textContent = msg; }

  // derived model: grid, hits after fixes, notes with steps, sections
  rebuild() {
    const d = this.data[this.src];
    this.dirty = true;
    if (!d || !d.beats || d.beats.length < 2) {
      this.model = null;
      this.info(this.src === 'song' ? (this.songs.song ? '' : 'Open a song in Songs to see its pattern.') : 'Press Start listening and play for a little while.');
      this.fillCycleSelect(null);
      this.renderMarks();
      return;
    }
    const c = this.cyc();
    const beats = scaleBeats(d.beats, c.mul);
    const autoL = Math.max(1, Math.round(d.cycle.beats * c.mul));
    const L = c.beats || autoL;
    const sam = c.sam >= 0 ? c.sam : Math.round(d.cycle.sam * c.mul);
    const grid = makeGrid(beats, L, sam, c.sub, d.duration, d.start || 0);
    const lanes = d.lanes.map(l => l.id);
    const hits = applyFixes(d.hits, this.user[this.src]?.fixes);
    const pitched = Object.keys(d.notes);
    const notes = Object.fromEntries(pitched.map(k => [k, withSteps(d.notes[k])]));
    const fxLayers = d.layers;
    const sums = cycleSummaries(grid, hits, d.notes, d.texture, lanes, pitched, d.beats);
    const sect = sections(sums, pitched);
    const taal = c.taal && TAALS[c.taal] ? TAALS[c.taal] : null;
    const activeLanes = d.lanes.filter(l => hits.some(h => h.lane === l.id));
    this.model = { d, grid, hits, notes, pitched, fxLayers, lanes, activeLanes, sums, sect, autoL, taal, vib: groupsFor(L, taal) };
    this.sel = Math.max(0, Math.min(this.sel, grid.cycles.length - 1));
    const bpm = 60 / ((beats[beats.length - 1] - beats[0]) / (beats.length - 1));
    const title = this.src === 'song' ? (this.songs.song?.title || '') : 'your playing';
    $('.pat-title', this.root).textContent = title;
    this.info(`${Math.round(bpm)} beats a minute · cycle of ${L} matras${c.beats ? '' : ' (found)'} · ${grid.cycles.length} cycles · kit from ${d.drum_track}`);
    this.fillCycleSelect(autoL, c);
    this.fillFocus();
    this.renderMarks();
    this.legend();
    if (this.p3d) this.p3d.setModel(this.model);
  }

  fillCycleSelect(autoL, c) {
    const s = $('.pat-cycle', this.root);
    s.innerHTML = '';
    s.add(new Option(autoL ? `auto (${autoL})` : 'auto', 'auto'));
    if (this.model) {
      const cands = this.model.d.cycle.candidates.map(x => Math.max(1, Math.round(x.beats * (c.mul || 1))));
      const og = document.createElement('optgroup'); og.label = 'also repeats every';
      for (const n of [...new Set(cands)].slice(1, 5)) og.appendChild(new Option(`${n} beats`, 'n:' + n));
      s.appendChild(og);
    }
    const tg = document.createElement('optgroup'); tg.label = 'taal';
    for (const [name, t] of Object.entries(TAALS)) if (t) tg.appendChild(new Option(name, 'taal:' + name));
    s.appendChild(tg);
    const ng = document.createElement('optgroup'); ng.label = 'any length';
    for (let n = 2; n <= 32; n++) ng.appendChild(new Option(`${n} beats`, 'n:' + n));
    s.appendChild(ng);
    if (!c || !c.beats) s.value = 'auto';
    else if (c.taal) s.value = 'taal:' + c.taal;
    else { const opts = [...s.options].filter(o => o.value === 'n:' + c.beats); if (opts.length) opts[opts.length - 1].selected = true; }
  }

  fillFocus() {
    const el = $('.pat-focus', this.root);
    const names = this.model.d.layers;
    const key = names.join('|');
    if (el.dataset.key !== key) {
      el.innerHTML = '';
      for (const n of ['all', ...names]) {
        const b = document.createElement('button');
        b.dataset.v = n; b.textContent = n === 'all' ? 'all' : n;
        if (n !== 'all') b.style.color = LAYER_COLORS[n] || '';
        el.appendChild(b);
      }
      el.dataset.key = key;
    }
    if (this.focus !== 'all' && !names.includes(this.focus)) this.focus = 'all';
    this.syncButtons();
  }

  legend() {
    $('.pat-legend', this.root).innerHTML = `<div>Drag across the picture to mark a stretch. Right-click a drum dot to move it to the right kit piece, shift-click an empty cell to add one. Double-click plays from there. In tunnel and kit: drag to turn, wheel to zoom, click a bead to look at it.</div>`;
  }

  // the stretch on screen in the cycle and dissect views
  window() {
    const m = this.model;
    if (!m) return null;
    if (this.view === 'dissect' && this.disWin) return this.disWin;
    const show = Math.min(this.cyc().show, m.grid.cycles.length - this.sel);
    return { t0: m.grid.cycles[this.sel].t0, t1: m.grid.cycles[this.sel + show - 1].t1 };
  }

  setSpeed(v) {
    this.speed = v; this.syncButtons();
    const sp = this.songs;
    if (this.src !== 'song' || !sp.song) return;
    const w = this.window();
    if (v === 1) { if (sp.slow) { const t = sp.position(); sp.stopSlow(); sp.seek(t); sp.play(); } return; }
    if (w) sp.playSlow(w.t0, w.t1, v);
  }

  // ------------------------------------------------------------ marks ----
  marks() { return this.user[this.src]?.marks || []; }

  renderMarks() {
    if (this.p3d && this.model) this.p3d.drawMarks();
    const el = $('.pat-marks', this.root);
    el.innerHTML = '';
    const m = this.model;
    const list = this.marks().slice().sort((a, b) => a.t0 - b.t0);
    if (!list.length) { el.innerHTML = '<div class="muted small">Nothing marked yet.</div>'; return; }
    for (const mk of list) {
      const row = document.createElement('div');
      row.className = 'pat-mark';
      const cyc = m ? m.grid.where(mk.t0 + 1e-3) : null;
      row.innerHTML = `<i style="background:${mk.color}"></i><span class="pat-mark-l"></span>
        <span class="muted small">${cyc && m.grid.cycles[cyc.c] ? 'cycle ' + m.grid.cycles[cyc.c].n + ' · ' : ''}${clock(mk.t0)}</span>
        <button class="btn small loop" title="loop it">⟲</button><button class="btn small edit" title="rename or add a note">✎</button>`;
      $('.pat-mark-l', row).textContent = mk.label || '(no name)';
      if (mk.note) row.title = mk.note;
      row.onclick = e => { if (e.target.tagName === 'BUTTON') return; this.goTo(mk.t0); if (this.view === 'dissect') { this.disWin = { t0: mk.t0, t1: mk.t1, label: mk.label }; this.dirty = true; } };
      $('.loop', row).onclick = () => this.loop(mk.t0, mk.t1);
      $('.edit', row).onclick = () => this.openDialog(mk);
      el.appendChild(row);
    }
  }

  goTo(t) {
    if (!this.model) return;
    this.disWin = null;
    const w = this.model.grid.where(t + 1e-3);
    this.follow = false; this.syncButtons();
    this.sel = Math.max(0, Math.min(this.model.grid.cycles.length - 1, w.c));
    this.scrollTo = this.sel;
    this.dirty = true;
  }

  loop(t0, t1) {
    this.goTo(t0);
    const sp = this.songs;
    if (this.src !== 'song' || !sp.song) return;
    sp.loopA = t0; sp.loopB = t1; sp.showLoop(); sp.seek(t0); if (!sp.playing) sp.play();
  }

  playFrom(t) {
    const sp = this.songs;
    if (this.src !== 'song' || !sp.song) return;
    sp.seek(Math.max(0, t)); if (!sp.playing) sp.play();
  }

  initDialog() {
    const dlg = $('.pat-dialog', this.root);
    const colors = $('.pat-d-colors', dlg);
    for (const c of MARK_COLORS) {
      const b = document.createElement('button');
      b.className = 'pat-swatch'; b.style.background = c; b.dataset.c = c;
      b.onclick = () => { this.dlgColor = c; colors.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); };
      colors.appendChild(b);
    }
    $('.pat-d-cancel', dlg).onclick = () => this.closeDialog();
    $('.pat-d-save', dlg).onclick = () => this.saveDialog();
    $('.pat-d-del', dlg).onclick = () => {
      const u = this.user[this.src];
      u.marks = u.marks.filter(x => x !== this.dlgMark);
      this.closeDialog(); this.saveUser(); this.renderMarks(); this.dirty = true;
    };
    dlg.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.target.tagName === 'INPUT')) { e.preventDefault(); this.saveDialog(); }
      if (e.key === 'Escape') { e.stopPropagation(); this.closeDialog(); }
    });
  }

  openDialog(mark, pending) {
    const dlg = $('.pat-dialog', this.root);
    this.dlgMark = mark; this.dlgPending = pending;
    const src = mark || pending;
    const m = this.model;
    const a = m ? m.grid.where(src.t0 + 1e-3) : null, b = m ? m.grid.where(src.t1 - 1e-3) : null;
    const cy = x => (m && m.grid.cycles[x.c] ? m.grid.cycles[x.c].n : '?');
    const what = m ? `cycle ${cy(a)} matra ${(a.m + 1).toFixed(1)} → cycle ${cy(b)} matra ${(b.m + 1).toFixed(1)} · ${clock(src.t0)}–${clock(src.t1)}${src.lanes && src.lanes.length ? ' · ' + src.lanes.map(l => l.replace('notes:', '').replace('fx:', 'sound of ')).join(', ') : ''}` : '';
    $('.pat-d-what', dlg).textContent = what;
    $('.pat-d-label', dlg).value = mark ? mark.label : '';
    $('.pat-d-note', dlg).value = mark ? mark.note || '' : '';
    this.dlgColor = mark ? mark.color : MARK_COLORS[this.marks().length % MARK_COLORS.length];
    dlg.querySelectorAll('.pat-swatch').forEach(x => x.classList.toggle('on', x.dataset.c === this.dlgColor));
    $('.pat-d-del', dlg).classList.toggle('hidden', !mark);
    dlg.classList.remove('hidden');
    $('.pat-d-label', dlg).focus();
  }

  closeDialog() { $('.pat-dialog', this.root).classList.add('hidden'); this.dlgMark = this.dlgPending = null; this.selRect = null; this.dirty = true; }

  saveDialog() {
    const dlg = $('.pat-dialog', this.root);
    const u = this.user[this.src] || (this.user[this.src] = { marks: [], fixes: [], cycle: null });
    const labelTxt = $('.pat-d-label', dlg).value.trim(), note = $('.pat-d-note', dlg).value.trim();
    if (this.dlgMark) Object.assign(this.dlgMark, { label: labelTxt, note, color: this.dlgColor });
    else if (this.dlgPending) u.marks.push({ id: Math.random().toString(36).slice(2, 10), label: labelTxt, note, color: this.dlgColor, ...this.dlgPending });
    this.closeDialog(); this.saveUser(); this.renderMarks();
  }

  // ---------------------------------------------------------- fixing ----
  fixHit(h, to) {
    const u = this.user[this.src] || (this.user[this.src] = { marks: [], fixes: [], cycle: null });
    if (h.added) {
      const i = u.fixes.findIndex(f => !f.from && f.to === h.lane && Math.abs(f.t - h.t) < 0.02);
      if (i >= 0) { if (to) u.fixes[i].to = to; else u.fixes.splice(i, 1); }
    } else u.fixes.push({ t: h.t, from: h.lane, to });
    this.saveUser(); this.rebuild();
  }

  addHit(t, lane) {
    const u = this.user[this.src] || (this.user[this.src] = { marks: [], fixes: [], cycle: null });
    u.fixes.push({ t: Math.round(t * 1000) / 1000, from: '', to: lane, s: 0.7 });
    this.saveUser(); this.rebuild();
  }

  showMenu(h, x, y) {
    const menu = $('.pat-menu', this.root);
    menu.innerHTML = `<div class="muted small">this hit is really…</div>`;
    for (const l of this.model.d.lanes) {
      const b = document.createElement('button');
      b.className = 'pat-menu-i' + (l.id === h.lane ? ' on' : '');
      b.innerHTML = `<i style="background:${LANE_COLORS[l.id]}"></i>${l.name}`;
      b.onclick = () => { menu.classList.add('hidden'); if (l.id !== h.lane) this.fixHit(h, l.id); };
      menu.appendChild(b);
    }
    const del = document.createElement('button');
    del.className = 'pat-menu-i'; del.textContent = '✕ not a hit, remove it';
    del.onclick = () => { menu.classList.add('hidden'); this.fixHit(h, null); };
    menu.appendChild(del);
    const r = this.root.getBoundingClientRect();
    menu.style.left = Math.min(x - r.left, r.width - 190) + 'px';
    menu.style.top = Math.min(y - r.top, r.height - 330) + 'px';
    menu.classList.remove('hidden');
    const away = e => { if (!menu.contains(e.target)) { menu.classList.add('hidden'); window.removeEventListener('pointerdown', away, true); } };
    setTimeout(() => window.addEventListener('pointerdown', away, true));
  }

  // --------------------------------------------------------- pointer ----
  initPointer() {
    const g = this.grid;
    const pos = e => { const r = g.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    g.addEventListener('pointermove', e => {
      const [x, y] = pos(e);
      this.hover = this.hit(x, y);
      if (this.drag) { this.drag.x1 = x; this.drag.y1 = y; this.drag.b = this.hover; }
      this.inspect(this.hover);
      this.dirty = true;
    });
    g.addEventListener('pointerleave', () => { this.hover = null; this.dirty = true; });
    g.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !this.model) return;
      const [x, y] = pos(e);
      const at = this.hit(x, y);
      if (!at || at.c == null) return;
      g.setPointerCapture(e.pointerId);
      this.drag = { x0: x, y0: y, x1: x, y1: y, a: at, b: at, shift: e.shiftKey };
    });
    g.addEventListener('pointerup', e => {
      const dr = this.drag; this.drag = null;
      if (!dr) return;
      const moved = Math.hypot(dr.x1 - dr.x0, dr.y1 - dr.y0) > 6;
      if (!moved) {
        if (dr.a.label && dr.a.dis) { this.focus = this.focus === dr.a.dis.name ? 'all' : dr.a.dis.name; this.syncButtons(); this.dirty = true; return; }
        if (dr.shift && dr.a.row && dr.a.row.kind === 'lane' && !dr.a.hitObj) {
          const sub = this.model.grid.sub;
          this.addHit(this.model.grid.timeAt(dr.a.c, Math.round(dr.a.m * sub) / sub), dr.a.row.id);
        }
        return;
      }
      this.markFromDrag(dr);
    });
    g.addEventListener('dblclick', e => { const [x, y] = pos(e); const at = this.hit(x, y); if (at && at.c != null) this.playFrom(this.model.grid.timeAt(at.c, Math.floor(at.m))); });
    g.addEventListener('contextmenu', e => {
      const [x, y] = pos(e);
      const at = this.hit(x, y);
      if (at && at.hitObj) { e.preventDefault(); this.showMenu(at.hitObj, e.clientX, e.clientY); }
    });
    g.addEventListener('wheel', e => {
      if (this.view !== 'stack') return;
      e.preventDefault();
      this.scroll = Math.max(0, this.scroll + e.deltaY);
      this.follow = false; this.syncButtons(); this.dirty = true;
    }, { passive: false });

    const s = this.strip;
    const cAt = e => {
      const m = this.model; if (!m) return null;
      const r = s.getBoundingClientRect();
      const x = e.clientX - r.left;
      const c = Math.floor((x - this.lw) / ((r.width - this.lw) / m.grid.cycles.length));
      return c >= 0 && c < m.grid.cycles.length ? c : null;
    };
    s.addEventListener('click', e => { const c = cAt(e); if (c == null) return; this.follow = false; this.sel = c; this.scrollTo = c; this.syncButtons(); this.dirty = true; });
    s.addEventListener('dblclick', e => { const c = cAt(e); if (c != null) this.playFrom(this.model.grid.cycles[c].t0); });
    s.addEventListener('pointermove', e => {
      const c = cAt(e); const m = this.model;
      if (c == null) return;
      const cy = m.grid.cycles[c];
      const top = Object.entries(m.sums[c].lane).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l]) => m.d.lanes.find(x => x.id === l)?.name).join(', ');
      $('.pat-inspect', this.root).textContent = `cycle ${cy.n} · section ${m.sect[c].letter} · ${clock(cy.t0)}–${clock(cy.t1)}${top ? ' · most: ' + top : ''} · click to look, double-click to play`;
    });
  }

  markFromDrag(dr) {
    const m = this.model;
    const a = dr.a, b = dr.b || dr.a;
    if (!a || !b || a.c == null || b.c == null) return;
    const sub = m.grid.sub;
    const q = x => Math.round(x * sub) / sub;
    let s0 = { c: a.c, m: q(a.m) }, s1 = { c: b.c, m: q(b.m) };
    if (s1.c < s0.c || (s1.c === s0.c && s1.m < s0.m)) [s0, s1] = [s1, s0];
    if (s1.c === s0.c && s1.m === s0.m) s1.m += 1 / sub;
    const t0 = m.grid.timeAt(s0.c, s0.m), t1 = m.grid.timeAt(s1.c, s1.m);
    let lanes = [];
    if (this.view === 'cycle') {
      const r0 = Math.min(a.rowIdx ?? 0, b.rowIdx ?? 0), r1 = Math.max(a.rowIdx ?? 0, b.rowIdx ?? 0);
      lanes = this.rows.slice(r0, r1 + 1).map(r => r.key);
      if (lanes.length === this.rows.length) lanes = [];
    } else lanes = this.focus === 'all' ? [] : ['track:' + this.focus];
    this.selRect = { t0, t1, lanes };
    this.openDialog(null, { t0: Math.round(t0 * 1000) / 1000, t1: Math.round(t1 * 1000) / 1000, lanes });
  }

  inspect(at) {
    const el = $('.pat-inspect', this.root);
    const m = this.model;
    if (!at || !m || at.c == null) { el.innerHTML = '&nbsp;'; return; }
    const cy = m.grid.cycles[at.c];
    if (at.dis && !at.hitObj && !at.note) { el.textContent = `cycle ${cy ? cy.n : '?'} · matra ${Math.floor(at.m) + 1} · ${clock(at.dis.t)} · ${dissectInfo(this, at.dis.name, at.dis.t)}`; return; }
    let txt = `cycle ${cy ? cy.n : '?'} (${m.sect[at.c]?.letter || ''}) · matra ${Math.floor(at.m) + 1}${m.grid.sub > 1 ? '.' + (Math.floor((at.m % 1) * m.grid.sub) + 1) : ''} · ${clock(m.grid.timeAt(at.c, at.m))}`;
    if (at.hitObj) {
      const h = at.hitObj;
      const off = Math.round((at.hm - Math.round(at.hm * m.grid.sub) / m.grid.sub) * 1000 / m.grid.sub) / 1000;
      txt += ` · ${m.d.lanes.find(l => l.id === h.lane)?.name}${h.fixed ? ' (you moved it)' : h.added ? ' (you added it)' : ''}, strength ${Math.round(h.s * 100)}%, rings ${h.dec >= 3 ? '3 s+' : h.dec.toFixed(2) + ' s'}${h.pitch ? `, low pitch ${Math.round(h.pitch)} Hz` : ''}, ${Math.abs(off) < 0.02 ? 'on the step' : (off > 0 ? 'late ' : 'early ') + Math.abs(Math.round(off * 100)) + '% of a matra'}`;
    } else if (at.note) {
      const n = at.note;
      txt += ` · ${at.row.layer}: ${swaraOf(n.midi)} (${Math.round(hzOf(n.midi))} Hz), held ${n.dur.toFixed(2)} s${n.step != null ? ', step ' + signed(n.step) + ' from the last note' : ''}`;
    } else if (at.fx) {
      txt += ` · ${at.row.layer}: loud ${at.fx.loud} dB, brightness ${at.fx.bright} Hz, tail ${Math.round(at.fx.tail * 100)}%, grit ${Math.round(at.fx.grit * 100)}%`;
    } else if (at.row) txt += ` · ${at.row.name}`;
    el.textContent = txt;
  }

  // what is under (x, y) on the grid
  hit(x, y) {
    const m = this.model;
    if (!m || !this.geo) return null;
    const G = this.geo;
    if (this.view === 'dissect' && G.dissect) {
      const ri = this.rows.findIndex(r => y >= r.y && y < r.y + r.h);
      if (ri < 0) return null;
      const t = G.tX(Math.max(G.lw, x));
      const w = m.grid.where(t);
      const out = { c: w.c, m: w.m, row: this.rows[ri], rowIdx: ri, dis: { name: this.rows[ri].name, t }, label: x < G.lw };
      this.pick(out, x, y);
      return out;
    }
    if (x < G.lw) return null;
    if (this.view === 'cycle') {
      const mm = (x - G.lw) / G.mw;
      const c = this.sel + Math.floor(mm / m.grid.L);
      const inM = mm - (c - this.sel) * m.grid.L;
      const ri = this.rows.findIndex(r => y >= r.y && y < r.y + r.h);
      const row = ri >= 0 ? this.rows[ri] : null;
      const out = { c: c < m.grid.cycles.length ? c : null, m: Math.max(0, Math.min(m.grid.L - 1e-6, inM)), row, rowIdx: ri < 0 ? (y < G.top ? 0 : this.rows.length - 1) : ri };
      if (row) this.pick(out, x, y);
      return out;
    }
    const ci = Math.floor((y - G.top + this.scroll) / G.rh);
    if (ci < 0 || ci >= m.grid.cycles.length) return { c: null };
    const out = { c: ci, m: Math.max(0, Math.min(m.grid.L - 1e-6, (x - G.lw) / G.mw)), row: null };
    this.pick(out, x, y);
    return out;
  }

  pick(out, x, y) {
    let best = null, bd = 9;
    for (const d of this.drawn || []) {
      const dd = Math.hypot(d.x - x, d.y - y);
      if (d.kind === 'note' ? x >= d.x && x <= d.x2 && Math.abs(d.y - y) < 6 : dd < bd) {
        if (d.kind === 'note') { out.note = d.obj; out.row = d.row || out.row; return; }
        bd = dd; best = d;
      }
    }
    if (best && best.kind === 'hit') { out.hitObj = best.obj; out.hm = best.m; }
    if (!best) {
      const fx = (this.fxCells || []).find(f => x >= f.x && x < f.x2 && y >= f.y && y < f.y2);
      if (fx) { out.fx = fx.v; out.row = fx.row; }
    }
  }

  // ------------------------------------------------------------ draw ----
  tick() {
    const m = this.model;
    let now = null;
    if (this.src === 'song' && this.songs.song) {
      if (this.songs.song.id !== this.songId) this.loadSong();
      now = this.songs.position();
    } else if (this.src === 'song' && this.songId) this.loadSong();
    if (this.src === 'live' && m) now = this.liveT;
    if (m && now != null) {
      const w = m.grid.where(now);
      if (this.follow && w.c >= 0 && w.c < m.grid.cycles.length) {
        const show = this.view === 'cycle' ? this.cyc().show : 1;
        if (this.is3d() && w.c !== this.sel) this.sel = w.c;
        if (w.c < this.sel || w.c >= this.sel + show) { this.sel = w.c; this.scrollTo = w.c; }
      }
      if (now !== this.lastNow) { this.lastNow = now; this.dirty = true; }
    }
    this.now = now;
    if (this.p3d && this.is3d()) this.p3d.frame(now, this.sel);
    if (!this.dirty || !this.root.getClientRects().length) return;
    this.dirty = false;
    this.drawStrip();
    this.drawGrid();
  }

  fit(c) {
    const r = c.getBoundingClientRect();
    const W = Math.max(10, Math.round(r.width * devicePixelRatio)), H = Math.max(10, Math.round(r.height * devicePixelRatio));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const ctx = c.getContext('2d');
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    return [r.width, r.height, ctx];
  }

  drawStrip() {
    const [W, H, ctx] = this.fit(this.strip);
    const m = this.model;
    this.lw = 120;
    if (!m) return;
    const { cycles } = m.grid;
    const n = cycles.length;
    const cw = (W - this.lw) / n;
    const head = 16;
    const rows = [...m.activeLanes.map(l => ({ id: l.id, name: l.name, lane: true })), ...m.pitched.map(p => ({ id: p, name: p + ' notes', lane: false }))];
    const rh = (H - head - 2) / rows.length;
    const maxLane = {};
    for (const s of m.sums) for (const [l, v] of Object.entries(s.lane)) maxLane[l] = Math.max(maxLane[l] || 0, v);
    ctx.font = `${Math.max(9, Math.min(12, rh - 2))}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    rows.forEach((r, i) => {
      const y = head + i * rh;
      const col = r.lane ? LANE_COLORS[r.id] : LAYER_COLORS[r.id] || '#ccc';
      ctx.fillStyle = col;
      if (rh >= 7) ctx.fillText(r.name, 4, y + rh / 2);
      for (let c = 0; c < n; c++) {
        const v = r.lane ? (m.sums[c].lane[r.id] || 0) / (maxLane[r.id] || 1) : m.sums[c].on[r.id] || 0;
        if (v <= 0.02) continue;
        ctx.globalAlpha = 0.15 + 0.85 * Math.min(1, v);
        ctx.fillStyle = col;
        ctx.fillRect(this.lw + c * cw + (cw > 4 ? 0.5 : 0), y + 0.5, Math.max(1, cw - (cw > 4 ? 1 : 0)), rh - 1);
      }
      ctx.globalAlpha = 1;
    });
    // section letters, where they change
    ctx.textBaseline = 'top';
    let lastL = null;
    for (let c = 0; c < n; c++) {
      const L = m.sect[c].letter;
      if (L !== lastL) {
        ctx.fillStyle = L === '·' ? '#555' : '#fff';
        ctx.fillText(L, this.lw + c * cw + 1, 2);
        ctx.fillStyle = '#ffffff22'; ctx.fillRect(this.lw + c * cw, head, 1, H - head);
        lastL = L;
      }
    }
    // marks
    for (const mk of this.marks()) {
      const a = m.grid.where(mk.t0 + 1e-3).c, b = m.grid.where(mk.t1 - 1e-3).c;
      ctx.fillStyle = mk.color;
      ctx.fillRect(this.lw + a * cw, head - 4, Math.max(2, (b - a + 1) * cw), 3);
    }
    // what the grid shows
    const show = this.view === 'cycle' ? this.cyc().show : 1;
    ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 1;
    ctx.strokeRect(this.lw + this.sel * cw + 0.5, head - 0.5, Math.max(2, show * cw) - 1, H - head);
    if (this.now != null) {
      const w = m.grid.where(this.now);
      const x = this.lw + (w.c + w.m / m.grid.L) * cw;
      ctx.fillStyle = '#47d1c3'; ctx.fillRect(x - 1, head, 2, H - head);
    }
    ctx.fillStyle = '#7d7d96'; ctx.textBaseline = 'top';
    ctx.fillText('cycles →', 4, 2);
  }

  drawGrid() {
    const [W, H, ctx] = this.fit(this.grid);
    this.drawn = []; this.fxCells = [];
    const m = this.model;
    if (!m) {
      ctx.fillStyle = '#7d7d96'; ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(this.src === 'song' ? 'Open a song in Songs, then its pattern shows here.' : 'Press Start listening and play: taps and knocks become the kit, notes become the melody rows.', 20, 30);
      return;
    }
    if (this.view === 'cycle') this.drawCycle(ctx, W, H); else if (this.view === 'stack') this.drawStack(ctx, W, H); else if (this.view === 'dissect') drawDissect(this, ctx, W, H);
  }

  // header with matra numbers, vibhag lines and sam
  drawHeader(ctx, x0, mw, L, top, y1, cIdx) {
    const { groups, marks } = m_vib(this.model);
    const sub = this.model.grid.sub;
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    let acc = 0;
    const starts = new Set(); groups.forEach((g, i) => { starts.add(acc); acc += g; });
    let gi = 0;
    for (let k = 0; k < L; k++) {
      const x = x0 + k * mw;
      for (let s = 1; s < sub; s++) { ctx.fillStyle = '#ffffff0d'; ctx.fillRect(x + s * mw / sub, top, 1, y1 - top); }
      const isV = starts.has(k);
      ctx.fillStyle = k === 0 ? '#ffd16688' : isV ? '#ffffff40' : '#ffffff1c';
      ctx.fillRect(x, top - 14, k === 0 ? 2 : 1, y1 - top + 14);
      ctx.fillStyle = k === 0 ? '#ffd166' : '#9a9ab4';
      let lab = String(k + 1);
      if (isV && marks) lab = marks[gi] === 'X' ? 'X' : `${k + 1} ${marks[gi]}`;
      else if (k === 0) lab = 'X';
      if (isV) gi++;
      if (mw > 12 || k % 2 === 0) ctx.fillText(lab, x + mw / 2, top - 7);
    }
    ctx.textAlign = 'left';
    if (cIdx != null) {
      const cy = this.model.grid.cycles[cIdx];
      ctx.fillStyle = '#fff';
      ctx.fillText(`cycle ${cy.n} ${this.model.sect[cIdx].letter}`, x0 + 3, top - 22);
    }
  }

  drawCycle(ctx, W, H) {
    const m = this.model;
    const { L, sub } = m.grid;
    const show = Math.min(this.cyc().show, m.grid.cycles.length - this.sel);
    const lw = 120, top = 44;
    const mw = (W - lw - 6) / (show * L);
    this.geo = { lw, top, mw };
    // rows: every kit piece, the notes of each layer, the sound of each layer
    // all tracks, or only the one in focus, bigger
    const f = this.focus, drum = m.d.drum_track;
    const kitOn = f === 'all' || f === drum;
    const rows = [
      ...(kitOn ? m.activeLanes.map(l => ({ kind: 'lane', id: l.id, key: l.id, track: drum, name: l.name, w: 1 })) : []),
      ...m.pitched.filter(p => f === 'all' || f === p).map(p => ({ kind: 'notes', layer: p, track: p, key: 'notes:' + p, name: `${p} notes`, w: f === 'all' ? 2.4 : 6 })),
      ...m.fxLayers.filter(p => f === 'all' || f === p).map(p => ({ kind: 'fx', layer: p, track: p, key: 'fx:' + p, name: `${p} sound`, w: f === 'all' ? 1.1 : 2 })),
    ];
    const tw = rows.reduce((a, r) => a + r.w, 0);
    const unit = Math.max(9, (H - top - 6) / tw);
    let y = top;
    for (const r of rows) { r.y = y; r.h = r.w * unit; y += r.h; }
    this.rows = rows;
    const xOf = (c, mm) => lw + ((c - this.sel) * L + mm) * mw;
    const tMin = m.grid.cycles[this.sel].t0, tMax = m.grid.cycles[this.sel + show - 1].t1;
    const xT = t => { const w = m.grid.where(t); return xOf(w.c, w.m); };

    // row labels and bands
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    rows.forEach((r, i) => {
      if (i % 2 === 0 || r.kind !== 'lane') { ctx.fillStyle = r.kind === 'lane' ? '#ffffff05' : r.kind === 'notes' ? '#47d1c30a' : '#ffffff04'; ctx.fillRect(lw, r.y, W - lw, r.h); }
      if (r.kind !== rows[i - 1]?.kind) { ctx.fillStyle = '#ffffff30'; ctx.fillRect(0, r.y, W, 1); }
      ctx.fillStyle = r.kind === 'lane' ? LANE_COLORS[r.id] : LAYER_COLORS[r.layer] || '#ccc';
      ctx.fillRect(4, r.y + r.h / 2 - 3, 6, 6);
      ctx.fillStyle = r.kind === 'lane' ? LANE_COLORS[r.id] : LAYER_COLORS[r.layer] || '#ccc';
      ctx.font = `${this.hover?.row === r ? 600 : 500} 12px system-ui, sans-serif`;
      if (r.kind === 'fx' && r.h >= 26) {
        ctx.fillText(r.name, 14, r.y + r.h / 2 - 6);
        ctx.font = '10px system-ui, sans-serif';
        let x = 14;
        for (const fx of FX) { ctx.fillStyle = fx.color; ctx.fillText(fx.name, x, r.y + r.h / 2 + 7); x += ctx.measureText(fx.name).width + 5; }
      } else ctx.fillText(r.name, 14, r.y + r.h / 2);
      ctx.font = '11px system-ui, sans-serif';
    });
    for (let k = 0; k < show; k++) this.drawHeader(ctx, lw + k * L * mw, mw, L, top, y, this.sel + k);
    for (let k = 1; k < show; k++) { ctx.fillStyle = '#ffd166aa'; ctx.fillRect(lw + k * L * mw - 1, top - 30, 3, y - top + 30); }

    // marks under everything
    for (const mk of this.marks()) {
      if (mk.t1 < tMin || mk.t0 > tMax) continue;
      const x0 = Math.max(lw, xT(Math.max(mk.t0, tMin))), x1 = Math.min(W - 6, xT(Math.min(mk.t1, tMax - 1e-4)));
      const rs = mk.lanes && mk.lanes.length ? rows.filter(r => mk.lanes.includes(r.key) || mk.lanes.includes('track:' + r.track)) : rows;
      if (!rs.length) continue;
      const y0 = Math.min(...rs.map(r => r.y)), y1 = Math.max(...rs.map(r => r.y + r.h));
      ctx.fillStyle = mk.color + '2a'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = mk.color; ctx.lineWidth = 1.5; ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
      ctx.fillStyle = mk.color; ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'top';
      ctx.fillText(mk.label || '', x0 + 3, y0 + 2);
    }

    // kit hits: x = where it really fell, so you can see it lean early or late
    const laneRow = Object.fromEntries(rows.filter(r => r.kind === 'lane').map(r => [r.id, r]));
    for (const h of m.hits) {
      if (h.t < tMin - 0.05 || h.t > tMax) continue;
      const w = m.grid.where(h.t);
      if (w.c < this.sel || w.c >= this.sel + show) continue;
      const r = laneRow[h.lane]; if (!r) continue;
      const x = xOf(w.c, w.m), cy = r.y + r.h / 2;
      const rad = Math.max(2, Math.min(r.h / 2 - 1, 2 + h.s * (r.h / 2)));
      ctx.fillStyle = LANE_COLORS[h.lane];
      ctx.globalAlpha = 0.35 + 0.65 * h.s;
      ctx.beginPath(); ctx.arc(x, cy, rad, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      // ring time, as a thin tail to the right
      if (h.dec > 0.25) { ctx.fillStyle = LANE_COLORS[h.lane] + '55'; ctx.fillRect(x, cy - 0.5, Math.min(W - 6, xT(Math.min(h.t + h.dec, tMax))) - x, 1); }
      if (h.fixed || h.added) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.setLineDash(h.added ? [2, 2] : []); ctx.beginPath(); ctx.arc(x, cy, rad + 2, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      this.drawn.push({ kind: 'hit', x, y: cy, obj: h, m: w.m });
    }

    // notes: height within the row = pitch, label = swara, small arrow = the step taken
    for (const r of rows.filter(r => r.kind === 'notes')) {
      const list = m.notes[r.layer].filter(n => n.t + n.dur > tMin && n.t < tMax);
      if (!list.length) continue;
      let lo = Math.min(...list.map(n => n.midi)), hi = Math.max(...list.map(n => n.midi));
      if (hi - lo < 7) { const mid = (hi + lo) / 2; lo = mid - 3.5; hi = mid + 3.5; }
      const yOf = mid => r.y + r.h - 6 - (mid - lo) / (hi - lo) * (r.h - 14);
      const col = LAYER_COLORS[r.layer] || '#ccc';
      ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'bottom';
      let lastLabelX = -1e9;
      for (const n of list) {
        const x0 = Math.max(lw, xT(Math.max(n.t, tMin))), x1 = Math.min(W - 6, xT(Math.min(n.t + n.dur, tMax - 1e-4)));
        const yy = yOf(n.midi);
        ctx.fillStyle = col; ctx.globalAlpha = 0.85;
        ctx.fillRect(x0, yy - 2, Math.max(2, x1 - x0), 4);
        ctx.globalAlpha = 1;
        if (x0 - lastLabelX > 22) {
          ctx.fillStyle = '#fff'; ctx.fillText(swaraOf(n.midi), x0, yy - 3);
          if (n.step != null && n.step !== 0) { ctx.fillStyle = n.step > 0 ? '#9be564' : '#ff9a52'; ctx.fillText(signed(n.step), x0, yy + 13); }
          lastLabelX = x0;
        }
        this.drawn.push({ kind: 'note', x: x0, x2: Math.max(x0 + 3, x1), y: yy, obj: n, row: r });
      }
    }

    // sound per beat: loud, bright, tail, grit as four thin bars
    const ob = m.d.beats;
    for (const r of rows.filter(r => r.kind === 'fx')) {
      const tx = m.d.texture[r.layer]; if (!tx) continue;
      for (let b = 0; b < ob.length - 1 && b < tx.on.length; b++) {
        if (ob[b + 1] <= tMin || ob[b] >= tMax) continue;
        const x0 = Math.max(lw, xT(Math.max(ob[b], tMin))), x1 = Math.min(W - 6, xT(Math.min(ob[b + 1], tMax - 1e-4)));
        if (x1 - x0 < 2) continue;
        const v = { loud: tx.loud[b], bright: tx.bright[b], tail: tx.tail[b], grit: tx.grit[b] };
        const bw = (x1 - x0 - 2) / 4;
        FX.forEach((f, k) => {
          const val = f.norm(v[f.k]) * (0.3 + 0.7 * tx.on[b]);
          ctx.fillStyle = f.color; ctx.globalAlpha = 0.25 + 0.6 * tx.on[b];
          const hh = Math.max(1, val * (r.h - 4));
          ctx.fillRect(x0 + 1 + k * bw, r.y + r.h - 2 - hh, Math.max(1, bw - 1), hh);
        });
        ctx.globalAlpha = 1;
        this.fxCells.push({ x: x0, x2: x1, y: r.y, y2: r.y + r.h, v, row: r });
      }
    }

    // your drag
    if (this.drag && this.drag.b) {
      const d = this.drag;
      ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.setLineDash([]);
    }
    // now
    if (this.now != null && this.now >= tMin && this.now <= tMax) {
      const x = xT(this.now);
      ctx.fillStyle = '#47d1c3'; ctx.fillRect(x - 1, top - 14, 2, y - top + 14);
    }
  }

  // sub-rows of each cycle row in the stacked view, for the tracks in focus
  stackRows() {
    const m = this.model, f = this.focus, drum = m.d.drum_track;
    const out = [];
    if (f === 'all' || f === drum) for (const l of m.activeLanes) out.push({ kind: 'lane', id: l.id, name: l.name, color: LANE_COLORS[l.id], h: f === 'all' ? 9 : 14 });
    for (const p of m.pitched) if (f === 'all' || f === p) out.push({ kind: 'notes', layer: p, name: p, color: LAYER_COLORS[p] || '#ccc', h: f === 'all' ? 18 : 34 });
    let y = 3;
    for (const r of out) { r.y = y; y += r.h; }
    return { rows: out, rh: y + 4 };
  }

  drawStack(ctx, W, H) {
    const m = this.model;
    const { L, cycles } = m.grid;
    const { rows: subs, rh } = this.stackRows();
    const lw = 190, top = 30;
    const mw = (W - lw - 6) / L;
    this.geo = { lw, top, mw, rh };
    const visRows = Math.max(1, Math.floor((H - top) / rh));
    const maxScroll = Math.max(0, cycles.length * rh - (H - top));
    if (this.scrollTo != null) {
      const yRow = this.scrollTo * rh;
      if (yRow < this.scroll || yRow > this.scroll + (visRows - 1) * rh) this.scroll = Math.max(0, yRow - rh);
      this.scrollTo = null;
    }
    this.scroll = Math.max(0, Math.min(maxScroll, this.scroll));
    const c0 = Math.floor(this.scroll / rh), c1 = Math.min(cycles.length - 1, c0 + visRows + 1);
    const yOfC = c => top + c * rh - this.scroll;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, top - 1, W, H - top + 1); ctx.clip();
    const nowW = this.now != null ? m.grid.where(this.now) : null;
    ctx.textBaseline = 'middle';
    for (let c = c0; c <= c1; c++) {
      const y = yOfC(c);
      if (nowW && nowW.c === c) { ctx.fillStyle = '#47d1c318'; ctx.fillRect(0, y, W, rh); }
      else if (c % 2) { ctx.fillStyle = '#ffffff05'; ctx.fillRect(0, y, W, rh); }
      const s = m.sect[c];
      if (c === 0 || m.sect[c - 1].letter !== s.letter) { ctx.fillStyle = '#ffffff40'; ctx.fillRect(0, y, W, 1); }
      else { ctx.fillStyle = '#ffffff12'; ctx.fillRect(0, y, W, 1); }
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillStyle = '#9a9ab4'; ctx.fillText(String(cycles[c].n), 6, y + 10);
      ctx.fillStyle = s.letter === '·' ? '#555' : '#fff'; ctx.fillText(s.letter, 34, y + 10);
      ctx.fillStyle = '#7d7d96'; ctx.font = '10px system-ui, sans-serif'; ctx.fillText(clock(cycles[c].t0), 6, y + 24);
      // each track named on its own line, in its colour
      for (const r of subs) {
        ctx.fillStyle = r.color; ctx.font = `${Math.min(11, r.h - 1)}px system-ui, sans-serif`;
        if (r.h >= 8) ctx.fillText(r.name, 70, y + r.y + r.h / 2);
        ctx.fillStyle = '#ffffff08'; ctx.fillRect(lw, y + r.y + r.h - 0.5, W - lw, 1);
      }
    }
    // marks
    for (const mk of this.marks()) {
      const a = m.grid.where(mk.t0 + 1e-4), b = m.grid.where(mk.t1 - 1e-4);
      for (let c = Math.max(a.c, c0); c <= Math.min(b.c, c1); c++) {
        const ma = c === a.c ? a.m : 0, mb = c === b.c ? b.m : L;
        const y = yOfC(c);
        ctx.fillStyle = mk.color + '30'; ctx.fillRect(lw + ma * mw, y + 1, (mb - ma) * mw, rh - 2);
        ctx.fillStyle = mk.color; ctx.fillRect(lw + ma * mw, y + 1, 2, rh - 2);
        if (c === a.c) { ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'top'; ctx.fillText(mk.label || '', lw + ma * mw + 4, y + 2); ctx.textBaseline = 'middle'; }
      }
    }
    // kit
    const laneSub = Object.fromEntries(subs.filter(r => r.kind === 'lane').map(r => [r.id, r]));
    for (const h of m.hits) {
      const r = laneSub[h.lane]; if (!r) continue;
      const w = m.grid.where(h.t);
      if (w.c < c0 || w.c > c1) continue;
      const x = lw + w.m * mw, y = yOfC(w.c) + r.y + r.h / 2;
      const rad = Math.max(1.5, Math.min(r.h / 2, 1 + h.s * r.h / 2));
      ctx.fillStyle = LANE_COLORS[h.lane]; ctx.globalAlpha = 0.45 + 0.55 * h.s;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      this.drawn.push({ kind: 'hit', x, y, obj: h, m: w.m });
    }
    // notes
    const tA = cycles[c0].t0, tB = cycles[c1].t1;
    for (const r of subs.filter(r => r.kind === 'notes')) {
      ctx.font = `${r.h >= 30 ? 12 : 10}px system-ui, sans-serif`;
      for (const n of m.notes[r.layer] || []) {
        if (n.t + n.dur < tA || n.t > tB) continue;
        const a = m.grid.where(n.t), b = m.grid.where(n.t + n.dur);
        for (let c = Math.max(a.c, c0); c <= Math.min(b.c, c1); c++) {
          const ma = c === a.c ? a.m : 0, mb = c === b.c ? b.m : L;
          const y = yOfC(c) + r.y;
          ctx.fillStyle = r.color; ctx.globalAlpha = 0.75;
          ctx.fillRect(lw + ma * mw, y + r.h - 6, Math.max(2, (mb - ma) * mw - 1), 4);
          ctx.globalAlpha = 1;
          if (c === a.c) {
            ctx.fillStyle = '#fff'; ctx.textBaseline = 'bottom';
            ctx.fillText(swaraOf(n.midi) + (r.h >= 30 && n.step ? ' ' + signed(n.step) : ''), lw + ma * mw, y + r.h - 6);
            ctx.textBaseline = 'middle';
            this.drawn.push({ kind: 'note', x: lw + ma * mw, x2: lw + mb * mw, y: y + r.h - 4, obj: n, row: { layer: r.layer } });
          }
        }
      }
    }
    if (nowW && nowW.c >= c0 && nowW.c <= c1) { ctx.fillStyle = '#47d1c3'; ctx.fillRect(lw + nowW.m * mw - 1, yOfC(nowW.c), 2, rh); }
    if (this.drag && this.drag.b) {
      const d = this.drag;
      ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.fillStyle = '#0b0b14'; ctx.fillRect(0, 0, W, top);
    ctx.fillStyle = '#7d7d96'; ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillText('cycle · part · time      track', 6, top - 8);
    this.drawHeader(ctx, lw, mw, L, top, Math.min(H, top + (c1 - c0 + 1) * rh));
  }
}

const m_vib = m => m.vib;
