// Stem workbench: you help the machine split by marking parts of the sound
// on a time x frequency picture and saying where they belong. The server
// (app/isolate.py) moves sound between stems with no loss: outside your
// boxes every sample stays exactly as it was, and the stems still add up
// to the song.

const $ = (sel, el = document) => el.querySelector(sel);
const FMIN = 40, FMAX = 12000;
const ACTS = {
  give: { label: 'give to', color: '#47d1c3', help: 'everything in the box goes to this stem (or only what one other stem holds there)' },
  take: { label: 'take out of', color: '#ff4d63', help: 'this stem lets go of what is in the box; it goes to the stems that already hold that sound, or to one you pick' },
  hits: { label: 'keep only hits in', color: '#ff9a52', help: 'inside the box this stem keeps sharp attacks and lets go of ringing, sustained sound (guitar, cymbal wash, room)' },
  pull_hits: { label: 'pull hits into', color: '#6fb6ff', help: 'sharp attacks the other stems hold inside the box move into this stem (a snare that leaked into "other")' },
};
const RANGES = { all: [FMIN, FMAX], low: [FMIN, 400], mid: [150, 3000], high: [1500, FMAX] };

let bench = null;
export function openWorkbench(songPanel) {
  if (!bench) bench = new Workbench(songPanel);
  bench.open();
}

const fmt = s => {
  if (s == null) return '';
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};
const fmtHz = f => (f == null ? '' : f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)}k` : `${Math.round(f)}`);

class Workbench {
  constructor(songPanel) {
    this.sp = songPanel;
    this.el = document.createElement('div');
    this.el.className = 'wb hidden';
    this.el.innerHTML = `
      <div class="wb-head">
        <b>Fix the stems by hand</b><span class="wb-title muted"></span>
        <span class="wb-gap"></span>
        <span class="muted">stem</span><div class="seg wb-stems"></div>
        <span class="muted">picture</span><div class="seg wb-view">
          <button data-v="lit" class="on" title="the whole song; the part this stem holds is lit in its colour">song, stem lit</button>
          <button data-v="stem" title="only this stem">this stem</button>
          <button data-v="mix" title="the whole song">whole song</button></div>
        <div class="seg wb-set" title="which split the picture shows"><button data-v="split" class="on">machine split</button><button data-v="edit">after my edits</button></div>
        <div class="seg wb-range"><button data-v="all" class="on">all</button><button data-v="low">lows</button><button data-v="mid">mids</button><button data-v="high">highs</button></div>
        <button class="btn small wb-close">close</button>
      </div>
      <div class="wb-tools">
        <span class="muted">draw</span>
        <div class="seg wb-tool">
          <button data-v="box" class="on" title="a time range and a frequency range">box</button>
          <button data-v="time" title="a time range, all frequencies (crop in time)">time slice</button>
          <button data-v="band" title="a frequency range for the whole song">band</button></div>
        <span class="muted">then</span>
        <select class="wb-act"></select> <b class="wb-stemname"></b>
        <span class="wb-other-l muted"></span><select class="wb-other"></select>
        <label title="how much of it moves">amount <input type="range" class="wb-str" min="5" max="100" value="100"><span class="wb-strv">100%</span></label>
        <label title="soft edges, so no clicks">soft edge <input type="range" class="wb-fe" min="0" max="200" value="30"><span class="wb-fev">30 ms</span></label>
        <span class="wb-gap"></span>
        <span class="muted">whole song:</span>
        <button class="btn small wb-q-hits" title="add an edit: in the whole song this stem keeps only its hits">only hits</button>
        <button class="btn small wb-q-pull" title="add an edit: hits from all other stems move into this one">pull all hits</button>
      </div>
      <div class="wb-help muted small"></div>
      <div class="wb-body">
        <div class="wb-canvas-wrap">
          <canvas class="wb-base"></canvas><canvas class="wb-over"></canvas>
          <div class="wb-readout"></div>
        </div>
        <div class="wb-side">
          <div class="wb-side-head"><b>Edits</b> <span class="muted small">applied top to bottom</span>
            <button class="btn small wb-clear-all" title="remove every edit">clear</button></div>
          <div class="wb-list"></div>
        </div>
      </div>
      <input type="range" class="wb-scroll" min="0" max="1000" value="0" title="move through the song">
      <div class="wb-foot">
        <button class="btn wb-play" title="play this stem from the cursor (space)">▶ stem</button>
        <button class="btn small wb-playmix" title="play the whole song from the cursor">▶ song</button>
        <span class="wb-sep"></span>
        <span class="muted">selected edit:</span>
        <button class="btn small wb-ab" data-v="before" title="the stem as the machine split it (key 1)">before</button>
        <button class="btn small wb-ab" data-v="after" title="the stem with all your edits (key 2)">after</button>
        <button class="btn small wb-ab" data-v="difference" title="only what your edits add or remove (key 3)">what changes</button>
        <span class="wb-pstat muted small"></span>
        <span class="wb-gap"></span>
        <span class="wb-astat small"></span>
        <button class="btn primary wb-apply" title="render the whole song with your edits; the player then uses the new stems">apply to the whole song</button>
        <div class="seg wb-use" title="which stems the player and all views use"><button data-v="edit">use my edits</button><button data-v="split">use machine split</button></div>
        <button class="btn small wb-export" title="save this stem as a 24-bit WAV at the song's own sample rate (the selected edit's time range, if any)">export WAV</button>
      </div>`;
    document.body.appendChild(this.el);
    this.base = $('.wb-base', this.el);
    this.over = $('.wb-over', this.el);
    this.ops = [];
    this.sel = null;
    this.stem = 'drums';
    this.view = 'lit';
    this.set = 'split';
    this.range = 'all';
    this.tool = 'box';
    this.t0 = 0; this.span = 30;      // visible seconds
    this.cursor = 0;
    this.play = null;                 // { sources, gains, start, offset, kind }
    this.specs = {};                  // `${set}/${name}` -> Uint8Array
    this.preview = { key: null, bufs: null, which: 'after' };
    for (const [k, a] of Object.entries(ACTS)) $('.wb-act', this.el).add(new Option(a.label, k));
    this.wire();
    new ResizeObserver(() => this.resize()).observe($('.wb-canvas-wrap', this.el));
    const loop = () => { this.drawOver(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------ open/close
  async open() {
    const song = this.sp.song;
    if (!song) return;
    this.el.classList.remove('hidden');
    this.sid = song.id;
    this.ctx = this.sp.ctx;
    this.sp.pause();
    $('.wb-title', this.el).textContent = song.title;
    const j = await (await fetch(`/api/library/${song.id}/isolate`)).json();
    this.info = j;
    this.ops = j.ops || [];
    this.stems = j.stems;
    this.duration = j.duration || this.sp.duration();
    if (!this.stems.length) {
      $('.wb-help', this.el).textContent = 'This song has no stems. Load it again with "split into stems" ticked.';
      return;
    }
    if (!this.stems.includes(this.stem)) this.stem = this.stems.includes('drums') ? 'drums' : this.stems[0];
    this.set = j.stem_set === 'edit' && j.edit.state === 'ready' ? 'edit' : 'split';
    this.specs = {};
    this.t0 = 0; this.span = Math.min(this.duration, 30);
    this.renderStems();
    this.syncSeg('.wb-set', this.set);
    this.showApply(j.edit, j.stem_set);
    this.renderList();
    this.syncTools();
    await this.loadSpecs();
    this.resize();
    if (j.edit.state === 'working') this.pollApply();
  }

  close() {
    this.stopPlay();
    this.el.classList.add('hidden');
  }

  // ------------------------------------------------------------ wiring
  wire() {
    const el = this.el;
    $('.wb-close', el).onclick = () => this.close();
    $('.wb-view', el).onclick = e => { const v = e.target.dataset.v; if (v) { this.view = v; this.syncSeg('.wb-view', v); this.loadSpecs().then(() => this.drawBase()); } };
    $('.wb-set', el).onclick = e => { const v = e.target.dataset.v; if (v) { this.set = v; this.syncSeg('.wb-set', v); this.loadSpecs().then(() => this.drawBase()); } };
    $('.wb-range', el).onclick = e => { const v = e.target.dataset.v; if (v) { this.range = v; this.syncSeg('.wb-range', v); this.drawBase(); } };
    $('.wb-tool', el).onclick = e => { const v = e.target.dataset.v; if (v) { this.tool = v; this.syncSeg('.wb-tool', v); } };
    $('.wb-act', el).onchange = e => this.editSel({ action: e.target.value });
    $('.wb-other', el).onchange = e => this.editSel({ other: e.target.value || null });
    $('.wb-str', el).oninput = e => { $('.wb-strv', el).textContent = e.target.value + '%'; this.editSel({ strength: e.target.value / 100 }); };
    $('.wb-fe', el).oninput = e => { $('.wb-fev', el).textContent = e.target.value + ' ms'; this.editSel({ feather_ms: +e.target.value }); };
    $('.wb-q-hits', el).onclick = () => this.addOp({ action: 'hits', t0: null, t1: null, f0: null, f1: null });
    $('.wb-q-pull', el).onclick = () => this.addOp({ action: 'pull_hits', t0: null, t1: null, f0: null, f1: null });
    $('.wb-clear-all', el).onclick = () => { if (this.ops.length && confirm('Remove every edit for this song?')) { this.ops = []; this.sel = null; this.changed(); } };
    $('.wb-play', el).onclick = () => this.togglePlay('stem');
    $('.wb-playmix', el).onclick = () => this.togglePlay('mix');
    el.querySelectorAll('.wb-ab').forEach(b => (b.onclick = () => this.playPreview(b.dataset.v)));
    $('.wb-apply', el).onclick = () => this.apply();
    $('.wb-use', el).onclick = e => { const v = e.target.dataset.v; if (v) this.use(v); };
    $('.wb-export', el).onclick = () => this.exportWav();
    $('.wb-scroll', el).oninput = e => { this.t0 = e.target.value / 1000 * Math.max(0, this.duration - this.span); this.drawBase(); };

    const o = this.over;
    o.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        this.t0 += (e.deltaX || e.deltaY) / o.clientWidth * this.span;
      } else {
        const tm = this.xToT(e.offsetX);
        const k = Math.exp(e.deltaY * 0.0015);
        this.span = Math.min(this.duration, Math.max(0.5, this.span * k));
        this.t0 = tm - (e.offsetX / o.clientWidth) * this.span;
      }
      this.clampView(); this.drawBase();
    }, { passive: false });
    o.addEventListener('pointerdown', e => this.down(e));
    o.addEventListener('pointermove', e => this.move(e));
    o.addEventListener('pointerup', e => this.up(e));
    o.addEventListener('dblclick', () => { this.t0 = 0; this.span = this.duration; this.drawBase(); });
    window.addEventListener('keydown', e => {
      if (this.el.classList.contains('hidden') || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { if (this.sel) { this.sel = null; this.syncTools(); this.renderList(); } else this.close(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { if (this.sel) this.removeOp(this.sel); }
      else if (e.key === ' ') { e.preventDefault(); this.play ? this.stopPlay() : this.togglePlay('stem'); }
      else if (e.key === '1') this.playPreview('before');
      else if (e.key === '2') this.playPreview('after');
      else if (e.key === '3') this.playPreview('difference');
      else return;
      e.stopPropagation();
    }, true);
  }

  syncSeg(sel, v) { this.el.querySelectorAll(`${sel} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v)); }

  renderStems() {
    const seg = $('.wb-stems', this.el);
    seg.innerHTML = '';
    for (const s of this.stems) {
      const b = document.createElement('button');
      b.dataset.v = s; b.textContent = s;
      seg.appendChild(b);
    }
    seg.onclick = e => { const v = e.target.dataset.v; if (!v) return; this.stem = v; this.syncSeg('.wb-stems', v); this.syncTools(); this.loadSpecs().then(() => this.drawBase()); };
    this.syncSeg('.wb-stems', this.stem);
  }

  // the toolbar shows the selected edit, or the settings for the next box
  syncTools() {
    const el = this.el;
    const op = this.sel ? this.ops.find(o => o.id === this.sel) : null;
    const d = op || this.draft || (this.draft = { action: 'give', other: null, strength: 1, feather_ms: 30 });
    const stem = op ? op.stem : this.stem;
    $('.wb-act', el).value = d.action;
    $('.wb-stemname', el).textContent = stem;
    const other = $('.wb-other', el);
    other.innerHTML = '';
    const pull = d.action === 'give' || d.action === 'pull_hits';
    $('.wb-other-l', el).textContent = pull ? 'from' : 'to';
    other.add(new Option(pull ? 'every other stem' : 'the stems that hold it', ''));
    for (const s of this.stems) if (s !== stem) other.add(new Option(s, s));
    other.value = d.other || '';
    $('.wb-str', el).value = Math.round((d.strength ?? 1) * 100);
    $('.wb-strv', el).textContent = Math.round((d.strength ?? 1) * 100) + '%';
    $('.wb-fe', el).value = d.feather_ms ?? 30;
    $('.wb-fev', el).textContent = (d.feather_ms ?? 30) + ' ms';
    $('.wb-help', el).innerHTML = (op ? `<b>Selected edit.</b> Changes here apply to it. ` : `Drag on the picture to mark sound. `) +
      `<span style="color:${ACTS[d.action].color}">${ACTS[d.action].label} ${stem}</span>: ${ACTS[d.action].help}. ` +
      `<span class="muted">Wheel zooms, shift+wheel moves, double-click shows the whole song. Space plays, 1/2/3 = before/after/what changes, Delete removes.</span>`;
    el.querySelectorAll('.wb-ab').forEach(b => (b.disabled = !op));
  }

  editSel(patch) {
    if (this.sel) {
      const op = this.ops.find(o => o.id === this.sel);
      if (op) { Object.assign(op, patch); this.changed(); }
    } else {
      Object.assign(this.draft, patch);
    }
    if ('action' in patch) this.syncTools();
  }

  // ------------------------------------------------------------ edits
  addOp(o) {
    const op = { id: Math.random().toString(36).slice(2, 10), on: true, stem: this.stem, ...this.draft, ...o };
    this.ops.push(op);
    this.sel = op.id;
    this.changed();
    this.syncTools();
  }

  removeOp(id) {
    this.ops = this.ops.filter(o => o.id !== id);
    if (this.sel === id) this.sel = null;
    this.changed(); this.syncTools();
  }

  changed() {
    this.preview.key = null;
    this.renderList();
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => fetch(`/api/library/${this.sid}/isolate`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: this.ops }),
    }), 400);
    this.dirtyApply = true;
    this.showApply(this.info?.edit, this.info?.stem_set);
  }

  describe(o) {
    const when = o.t0 == null && o.t1 == null ? 'whole song' : `${fmt(o.t0 ?? 0)} – ${o.t1 == null ? 'end' : fmt(o.t1)}`;
    const band = o.f0 == null && o.f1 == null ? 'all pitches' : `${o.f0 == null ? 'bottom' : fmtHz(o.f0)} – ${o.f1 == null ? 'top' : fmtHz(o.f1)} Hz`;
    const other = o.other ? ((o.action === 'give' || o.action === 'pull_hits') ? ` from ${o.other}` : ` to ${o.other}`) : '';
    return { what: `${ACTS[o.action].label} ${o.stem}${other}${o.strength < 1 ? ` · ${Math.round(o.strength * 100)}%` : ''}`, where: `${when} · ${band}` };
  }

  renderList() {
    const list = $('.wb-list', this.el);
    list.innerHTML = '';
    if (!this.ops.length) {
      list.innerHTML = `<div class="muted small wb-empty">No edits yet. Pick a stem, choose what should happen, then drag a box over the sound on the picture. Listen with before / after, then apply.</div>`;
    }
    this.ops.forEach((o, i) => {
      const d = this.describe(o);
      const row = document.createElement('div');
      row.className = 'wb-op' + (o.id === this.sel ? ' sel' : '') + (o.on ? '' : ' off');
      row.innerHTML = `<input type="checkbox" ${o.on ? 'checked' : ''} title="on / off">
        <span class="wb-dot" style="background:${ACTS[o.action].color}"></span>
        <div class="wb-op-txt"><div></div><div class="muted small"></div></div>
        <button class="btn small up" title="earlier">↑</button><button class="btn small del" title="remove">✕</button>`;
      row.querySelector('.wb-op-txt div').textContent = d.what;
      row.querySelector('.wb-op-txt .muted').textContent = d.where;
      row.querySelector('input').onchange = e => { o.on = e.target.checked; this.changed(); };
      row.querySelector('.del').onclick = e => { e.stopPropagation(); this.removeOp(o.id); };
      row.querySelector('.up').onclick = e => { e.stopPropagation(); if (i > 0) { [this.ops[i - 1], this.ops[i]] = [this.ops[i], this.ops[i - 1]]; this.changed(); } };
      row.onclick = e => {
        if (e.target.tagName === 'INPUT') return;
        this.sel = o.id;
        if (o.stem !== this.stem) { this.stem = o.stem; this.syncSeg('.wb-stems', o.stem); this.loadSpecs().then(() => this.drawBase()); }
        if (o.t0 != null && (o.t0 < this.t0 || (o.t1 ?? o.t0) > this.t0 + this.span)) {
          const len = Math.max(2, (o.t1 ?? o.t0 + 2) - o.t0);
          this.span = Math.min(this.duration, Math.max(this.span, len * 1.5));
          this.t0 = o.t0 - (this.span - len) / 2; this.clampView(); this.drawBase();
        }
        this.cursor = o.t0 ?? this.cursor;
        this.syncTools(); this.renderList();
      };
      list.appendChild(row);
    });
  }

  // ------------------------------------------------------------ picture
  async loadSpecs() {
    const need = [this.stem, 'mix'];
    for (const name of need) {
      const set = name === 'mix' ? 'split' : this.set;
      const key = `${set}/${name}`;
      if (this.specs[key]) continue;
      const r = await fetch(`/api/library/${this.sid}/isolate/file/${set}/${name}.spec`);
      if (r.ok) this.specs[key] = new Uint8Array(await r.arrayBuffer());
    }
  }

  resize() {
    const wrap = $('.wb-canvas-wrap', this.el);
    const dpr = window.devicePixelRatio || 1;
    for (const c of [this.base, this.over]) {
      c.width = Math.max(10, Math.round(wrap.clientWidth * dpr));
      c.height = Math.max(10, Math.round(wrap.clientHeight * dpr));
    }
    this.drawBase();
  }

  clampView() {
    this.span = Math.min(this.duration || 1, Math.max(0.5, this.span));
    this.t0 = Math.max(0, Math.min(this.t0, (this.duration || 0) - this.span));
    $('.wb-scroll', this.el).value = this.duration > this.span ? Math.round(this.t0 / (this.duration - this.span) * 1000) : 0;
  }

  xToT(x) { return this.t0 + x / this.over.clientWidth * this.span; }
  tToX(t) { return (t - this.t0) / this.span * this.over.clientWidth; }
  yToF(y) { const [lo, hi] = RANGES[this.range]; return lo * Math.pow(hi / lo, 1 - y / this.over.clientHeight); }
  fToY(f) { const [lo, hi] = RANGES[this.range]; return (1 - Math.log(f / lo) / Math.log(hi / lo)) * this.over.clientHeight; }

  drawBase() {
    if (!this.sid || !this.base.width) return;
    this.clampView();
    const W = this.base.width, H = this.base.height;
    const g = this.base.getContext('2d');
    const img = g.createImageData(W, H);
    const px = img.data;
    const an = this.sp.song?.analysis || { sr: 44100, hop: 1024, bands: 320 };
    const fps = an.sr / an.hop, NB = an.bands;
    const stemS = this.specs[`${this.set}/${this.stem}`];
    const mixS = this.specs['split/mix'];
    const main = this.view === 'stem' ? stemS : mixS;
    if (!main) { g.clearRect(0, 0, W, H); return; }
    const frames = Math.floor(main.length / NB);
    const [lo, hi] = RANGES[this.range];
    const rowBand = new Int16Array(H);
    for (let y = 0; y < H; y++) {
      const f = lo * Math.pow(hi / lo, 1 - (y + 0.5) / H);
      rowBand[y] = Math.max(0, Math.min(NB - 1, Math.floor(Math.log(f / FMIN) / Math.log(FMAX / FMIN) * NB)));
    }
    const lit = this.view === 'lit' && stemS;
    for (let x = 0; x < W; x++) {
      const fa = Math.floor((this.t0 + x / W * this.span) * fps);
      const fb = Math.max(fa + 1, Math.floor((this.t0 + (x + 1) / W * this.span) * fps));
      if (fa >= frames) break;
      for (let y = 0; y < H; y++) {
        const b = rowBand[y];
        let v = 0, s = 0;
        for (let fr = fa; fr < fb && fr < frames; fr++) {      // the loudest frame in this column
          const m = main[fr * NB + b];
          if (m > v) { v = m; s = lit ? stemS[fr * NB + b] : 0; }
        }
        const i = (y * W + x) * 4;
        const a = Math.max(0, (v - 40) / 215);                  // 40..255 -> 0..1
        if (lit) {
          // share of this cell the stem holds: 1 byte = 0.35 dB
          const share = Math.max(0, Math.min(1, Math.pow(10, (s - v) * 0.0353)));
          const k = a * a * 255;
          px[i] = k * (0.25 + 0.75 * share); px[i + 1] = k * (0.3 + 0.32 * share); px[i + 2] = k * (0.55 - 0.35 * share);
        } else {
          const k = a * a;
          px[i] = 255 * Math.min(1, k * 1.6); px[i + 1] = 255 * Math.min(1, k * 1.1); px[i + 2] = 255 * Math.min(1, 0.25 + k * 0.4) * a;
        }
        px[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  drawOver() {
    if (this.el.classList.contains('hidden') || !this.over.width) return;
    const dpr = window.devicePixelRatio || 1;
    const g = this.over.getContext('2d');
    const W = this.over.clientWidth, H = this.over.clientHeight;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // frequency grid with note names a guitarist knows: the open strings and octaves of A
    g.font = '10px system-ui'; g.textBaseline = 'middle';
    for (const f of [50, 82.4, 110, 220, 440, 880, 1760, 3520, 7040, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const y = this.fToY(f);
      if (y < 6 || y > H - 6) continue;
      const round = [100, 200, 500, 1000, 2000, 5000, 10000, 50].includes(f);
      g.fillStyle = round ? '#ffffff14' : '#47d1c318';
      g.fillRect(0, y, W, 1);
      g.fillStyle = round ? '#9a9ab0' : '#47d1c3aa';
      g.fillText(round ? fmtHz(f) : f === 82.4 ? 'low E' : `A ${f}`, 4, y - 6);
    }
    // time ticks
    const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find(s => this.span / s < 14) || 300;
    g.fillStyle = '#9a9ab0';
    g.textBaseline = 'bottom';
    for (let t = Math.ceil(this.t0 / step) * step; t < this.t0 + this.span; t += step) {
      const x = this.tToX(t);
      g.fillStyle = '#ffffff10'; g.fillRect(x, 0, 1, H);
      g.fillStyle = '#9a9ab0'; g.fillText(fmt(t), x + 3, H - 2);
    }
    // edits
    for (const o of this.ops) {
      if (o.stem !== this.stem && o.id !== this.sel) continue;
      const r = this.rectOf(o);
      const c = ACTS[o.action].color;
      const sel = o.id === this.sel;
      g.globalAlpha = o.on ? 1 : 0.35;
      const whole = o.t0 == null && o.t1 == null;   // a whole-song edit: outline only, so the picture stays readable
      g.fillStyle = c + (whole ? '00' : sel ? '30' : '18');
      g.fillRect(r.x, r.y, r.w, r.h);
      g.strokeStyle = c; g.lineWidth = sel ? 2 : 1;
      g.setLineDash(o.on ? [] : [4, 4]);
      g.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
      g.setLineDash([]);
      g.fillStyle = c; g.textBaseline = 'top';
      g.fillText(`${this.ops.indexOf(o) + 1}. ${ACTS[o.action].label} ${o.stem}`, Math.max(2, r.x) + 4, Math.max(0, r.y) + 3);
      g.globalAlpha = 1;
    }
    if (this.drag && this.drag.kind === 'new') {
      const r = this.drag.rect;
      g.strokeStyle = '#fff'; g.setLineDash([5, 4]); g.strokeRect(r.x, r.y, r.w, r.h); g.setLineDash([]);
    }
    // cursor and playhead
    const pos = this.playPos();
    g.fillStyle = '#ffd166'; g.fillRect(this.tToX(this.cursor), 0, 1, H);
    if (pos != null) { g.fillStyle = '#fff'; g.fillRect(this.tToX(pos), 0, 2, H); }
    // follow the playhead
    if (pos != null && this.play.kind !== 'preview' && (pos > this.t0 + this.span * 0.95 || pos < this.t0)) {
      this.t0 = pos - this.span * 0.05; this.clampView(); this.drawBase();
    }
  }

  rectOf(o) {
    const W = this.over.clientWidth, H = this.over.clientHeight;
    const x0 = o.t0 == null ? -2 : this.tToX(o.t0), x1 = o.t1 == null ? W + 2 : this.tToX(o.t1);
    const y0 = o.f1 == null ? -2 : this.fToY(o.f1), y1 = o.f0 == null ? H + 2 : this.fToY(o.f0);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // ------------------------------------------------------------ mouse
  hit(x, y) {
    // the selected box first, then the latest on top
    const order = [...this.ops].filter(o => o.stem === this.stem || o.id === this.sel).reverse();
    order.sort((a, b) => (b.id === this.sel) - (a.id === this.sel));
    for (const o of order) {
      const r = this.rectOf(o);
      const E = 6;
      if (x < r.x - E || x > r.x + r.w + E || y < r.y - E || y > r.y + r.h + E) continue;
      const edge = { l: Math.abs(x - r.x) < E && o.t0 != null, r: Math.abs(x - r.x - r.w) < E && o.t1 != null,
        t: Math.abs(y - r.y) < E && o.f1 != null, b: Math.abs(y - r.y - r.h) < E && o.f0 != null };
      const inside = x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
      if (edge.l || edge.r || edge.t || edge.b || inside) return { op: o, edge, inside };
    }
    return null;
  }

  down(e) {
    this.over.setPointerCapture(e.pointerId);
    const x = e.offsetX, y = e.offsetY;
    const h = this.hit(x, y);
    if (h && h.op.id === this.sel && (h.edge.l || h.edge.r || h.edge.t || h.edge.b)) {
      this.drag = { kind: 'edge', op: h.op, edge: h.edge };
    } else if (h && h.op.id === this.sel && h.inside) {
      this.drag = { kind: 'move', op: h.op, x, y, orig: { ...h.op } };
    } else {
      this.drag = { kind: 'new', x, y, hit: h, rect: { x, y, w: 0, h: 0 } };
    }
  }

  move(e) {
    const x = e.offsetX, y = e.offsetY;
    const d = this.drag;
    const ro = $('.wb-readout', this.el);
    ro.textContent = `${fmt(this.xToT(x))} · ${fmtHz(this.yToF(y))} Hz`;
    if (!d) {
      const h = this.hit(x, y);
      const ed = h && h.op.id === this.sel ? h.edge : {};
      this.over.style.cursor = ed.l || ed.r ? 'ew-resize' : ed.t || ed.b ? 'ns-resize' : h && h.op.id === this.sel && h.inside ? 'move' : 'crosshair';
      return;
    }
    if (d.kind === 'new') {
      const W = this.over.clientWidth, H = this.over.clientHeight;
      let x0 = Math.min(d.x, x), x1 = Math.max(d.x, x), y0 = Math.min(d.y, y), y1 = Math.max(d.y, y);
      if (this.tool === 'time') { y0 = 0; y1 = H; }
      if (this.tool === 'band') { x0 = 0; x1 = W; }
      d.rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    } else if (d.kind === 'move') {
      const o = d.op, dt = (x - d.x) / this.over.clientWidth * this.span;
      if (o.t0 != null) o.t0 = Math.max(0, d.orig.t0 + dt);
      if (o.t1 != null) o.t1 = Math.min(this.duration, d.orig.t1 + dt);
      if (o.f0 != null && o.f1 != null) {
        const k = this.yToF(y) / this.yToF(d.y);
        o.f0 = d.orig.f0 * k; o.f1 = d.orig.f1 * k;
      }
      d.moved = true;
    } else if (d.kind === 'edge') {
      const o = d.op;
      if (d.edge.l) o.t0 = Math.max(0, Math.min(this.xToT(x), o.t1 - 0.02));
      if (d.edge.r) o.t1 = Math.min(this.duration, Math.max(this.xToT(x), o.t0 + 0.02));
      if (d.edge.t) o.f1 = Math.max(this.yToF(y), (o.f0 ?? 20) * 1.02);
      if (d.edge.b) o.f0 = Math.min(this.yToF(y), (o.f1 ?? 20000) / 1.02);
      d.moved = true;
    }
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (d.kind !== 'new') { if (d.moved) this.changed(); return; }
    const r = d.rect;
    const small = this.tool === 'time' ? r.w < 4 : this.tool === 'band' ? r.h < 4 : (r.w < 4 || r.h < 4);
    if (small) {
      // a click: select the box under the pointer, or move the cursor
      this.cursor = Math.max(0, this.xToT(d.x));
      this.sel = d.hit ? d.hit.op.id : null;
      this.syncTools(); this.renderList();
      if (this.play && this.play.kind !== 'preview') this.togglePlay(this.play.kind, true);
      return;
    }
    const H = this.over.clientHeight;
    const open = this.range === 'all';
    const o = {};
    if (this.tool !== 'band') { o.t0 = +this.xToT(r.x).toFixed(3); o.t1 = +this.xToT(r.x + r.w).toFixed(3); } else { o.t0 = o.t1 = null; }
    if (this.tool !== 'time') {
      o.f1 = open && r.y < 5 ? null : +this.yToF(r.y).toFixed(1);
      o.f0 = open && r.y + r.h > H - 5 ? null : +this.yToF(r.y + r.h).toFixed(1);
    } else { o.f0 = o.f1 = null; }
    this.addOp(o);
  }

  // ------------------------------------------------------------ listening
  playPos() {
    if (!this.play) return null;
    const p = this.play.offset + (this.ctx.currentTime - this.play.start);
    if (this.play.kind === 'preview') {
      const len = this.play.len;
      return this.play.t0 + (((p - this.play.offset) % len) + len) % len;
    }
    return p;
  }

  stopPlay() {
    if (!this.play) return;
    for (const s of this.play.sources) { try { s.stop(); } catch { } }
    for (const g of this.play.gains || []) g.disconnect();
    this.play = null;
    $('.wb-play', this.el).textContent = '▶ stem';
    this.el.querySelectorAll('.wb-ab').forEach(b => b.classList.remove('on'));
  }

  togglePlay(kind, restart = false) {
    if (this.play && !restart) { const was = this.play.kind; this.stopPlay(); if (was === kind) return; }
    this.stopPlay();
    const tr = this.sp.tracks[kind === 'mix' ? 'mix' : this.stem];
    if (!tr) return;
    this.ctx.resume();
    const src = this.ctx.createBufferSource();
    src.buffer = tr.buffer;
    src.connect(this.ctx.destination);
    const start = this.ctx.currentTime + 0.03;
    src.start(start, Math.min(this.cursor, tr.buffer.duration - 0.05));
    this.play = { kind, sources: [src], start, offset: this.cursor };
    if (kind === 'stem') $('.wb-play', this.el).textContent = '❚❚ stem';
  }

  // before / after / what changes for the selected edit, looped, switching instantly
  async playPreview(which) {
    const op = this.ops.find(o => o.id === this.sel);
    if (!op) return;
    let t0 = op.t0 == null ? this.cursor : Math.max(0, op.t0 - 0.4);
    let t1 = op.t1 == null ? t0 + 12 : op.t1 + 0.4;
    if (t1 - t0 > 30) t1 = t0 + 30;
    const key = JSON.stringify([this.ops, op.stem, t0.toFixed(2), t1.toFixed(2)]);
    if (this.play && this.play.kind === 'preview' && this.preview.key === key) {
      this.setAB(which); return;
    }
    const stat = $('.wb-pstat', this.el);
    stat.textContent = 'working it out…';
    this.stopPlay();
    try {
      const get = async w => {
        const r = await fetch(`/api/library/${this.sid}/isolate/preview`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ops: this.ops, stem: op.stem, t0, t1, which: w }),
        });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || r.statusText);
        return this.ctx.decodeAudioData(await r.arrayBuffer());
      };
      const t = performance.now();
      const [before, after] = await Promise.all([get('before'), get('after')]);
      // the difference is after minus before, made here so the three stay in step
      const diff = this.ctx.createBuffer(after.numberOfChannels, after.length, after.sampleRate);
      for (let c = 0; c < after.numberOfChannels; c++) {
        const a = after.getChannelData(c), b = before.getChannelData(c), d = diff.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] = a[i] - b[i];
      }
      this.preview = { key, bufs: { before, after, difference: diff }, which };
      stat.textContent = `${fmt(t0)} – ${fmt(t1)}, looping (${((performance.now() - t) / 1000).toFixed(1)} s to prepare)`;
      this.ctx.resume();
      const start = this.ctx.currentTime + 0.05;
      const sources = [], gains = {};
      for (const [w, buf] of Object.entries(this.preview.bufs)) {
        const s = this.ctx.createBufferSource();
        s.buffer = buf; s.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0;
        s.connect(g); g.connect(this.ctx.destination);
        s.start(start);
        sources.push(s); gains[w] = g;
      }
      this.play = { kind: 'preview', sources, gains: Object.values(gains), gainBy: gains, start, offset: 0, t0, len: before.duration };
      this.setAB(which);
    } catch (err) {
      stat.textContent = `couldn't preview: ${err.message}`;
    }
  }

  setAB(which) {
    if (!this.play || !this.play.gainBy) return;
    for (const [w, g] of Object.entries(this.play.gainBy)) g.gain.setTargetAtTime(w === which ? 1 : 0, this.ctx.currentTime, 0.01);
    this.el.querySelectorAll('.wb-ab').forEach(b => b.classList.toggle('on', b.dataset.v === which));
  }

  // ------------------------------------------------------------ apply, use, export
  showApply(st, set) {
    const s = $('.wb-astat', this.el);
    const btn = $('.wb-apply', this.el);
    st = st || { state: 'none' };
    btn.disabled = st.state === 'working';
    s.style.color = st.state === 'error' ? 'var(--red)' : '';
    s.textContent = st.state === 'working' ? `${st.message} · ${Math.round((st.progress || 0) * 100)}%`
      : st.state === 'error' ? st.message
        : this.dirtyApply ? 'edits not applied yet'
          : st.state === 'ready' ? 'applied' : '';
    this.syncSeg('.wb-use', set || 'split');
    $('.wb-use button[data-v=edit]', this.el).disabled = st.state !== 'ready';
  }

  async apply() {
    clearTimeout(this.saveT);
    const r = await fetch(`/api/library/${this.sid}/isolate/apply`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: this.ops }),
    });
    if (!r.ok) { $('.wb-astat', this.el).textContent = (await r.json().catch(() => ({}))).detail || 'could not start'; return; }
    this.dirtyApply = false;
    this.pollApply();
  }

  async pollApply() {
    const j = await (await fetch(`/api/library/${this.sid}/isolate`)).json();
    this.info = j;
    this.showApply(j.edit, j.stem_set);
    if (j.edit.state === 'working') { setTimeout(() => this.pollApply(), 1000); return; }
    if (j.edit.state === 'ready') {
      // reload the player and every view with the new stems
      delete this.specs[`edit/${this.stem}`];
      for (const k of Object.keys(this.specs)) if (k.startsWith('edit/')) delete this.specs[k];
      this.set = 'edit'; this.syncSeg('.wb-set', 'edit');
      await this.sp.open(this.sid);
      this.sp.pause();
      await this.loadSpecs(); this.drawBase();
      $('.wb-astat', this.el).textContent = j.edit.message;
    }
  }

  async use(v) {
    const r = await fetch(`/api/library/${this.sid}/isolate/use`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ set: v }),
    });
    if (!r.ok) return;
    const j = await r.json();
    this.info.stem_set = j.stem_set;
    this.showApply(this.info.edit, j.stem_set);
    this.stopPlay();
    await this.sp.open(this.sid);
    this.sp.pause();
  }

  exportWav() {
    const op = this.ops.find(o => o.id === this.sel);
    const q = new URLSearchParams({ stem: this.stem, set: this.info?.stem_set === 'edit' ? 'edit' : 'split' });
    if (op && op.t0 != null) { q.set('t0', op.t0); q.set('t1', op.t1 ?? this.duration); }
    const a = document.createElement('a');
    a.href = `/api/library/${this.sid}/isolate/export?${q}`;
    a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    $('.wb-astat', this.el).textContent = 'export saved in the song\'s exports folder and downloaded';
  }
}
