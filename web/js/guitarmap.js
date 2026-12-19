// Guitar map (build 30): one track of the open song, the guitar stem by default.
//
//  seek bar   the whole song: parts, held chords, tension, the playhead, and a window you
//             drag to scroll and drag by its edges to zoom (or pick 10 s, 30 s, 1 min, whole)
//  picture    the window, zoomed: parts; held chords with what each change does (→ away,
//             ✓ resolves home); every note on its swara row, filled when it belongs to the
//             chord under it and outlined when it leans outside it; a line through each phrase
//             with every step named; ◆ where a phrase lands on Sa; the tension
//  now        what is happening at the playhead: part, chord and its job, note (fret, role,
//             inside the chord or not), which phrase and which play of it, tension, in one sentence
//  story      every chord change, phrase start and landing in the window; click one to go there
//  phrases    the phrases that come back, the one you pick (frets, jobs, "loop it"), and what
//             each note and chord does in the song
//
// Playback is the app's player (songPanel): play, pause, seek, A–B loop. The map only reads it.
import { animate } from './bus.js';
import { state, onSettings as onMusic } from './music.js';
import {
  ROLE_COLORS, JOB_COLORS, JOB_WORDS, noteName, chordName, chordShort, fretFor, rollRange, tensionAt,
  stepWords, moveWords, clampWindow,
} from './guitarmap-model.js';

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mod12 = n => ((n % 12) + 12) % 12;
const PHRASE_COLORS = ['#3fd0c0', '#6ea8ff', '#f2a65a', '#ff6b95', '#c18bff', '#9be564', '#ffd166', '#47d1c3'];
const pcol = id => (id ? PHRASE_COLORS[(id - 1) % PHRASE_COLORS.length] : '#8796ac');
const LEFT = 92;
const L = { ruler: 18, parts: 24, chords: 30, moves: 32, tension: 48 };
const OV_H = 64;

export class GuitarMap {
  constructor(root, songs) {
    this.root = root;
    this.songs = songs;
    this.data = null;
    this.key = '';
    this.track = null;
    this.names = 'both';
    this.sel = null;              // phrase id
    this.vs = 0; this.vw = 30;    // the window, seconds
    this.passing = false;
    this.static = document.createElement('canvas');
    this.ovBase = document.createElement('canvas');
    this.dirty = true;
    root.innerHTML = `
      <div class="panel-head"><span>Guitar map</span>
        <select class="gm-track" title="which track to map: the guitar stem is the default"></select>
        <div class="seg gm-names" title="names for notes and chords"><button data-v="swara">swaras</button><button data-v="western">Western</button><button data-v="both" class="on">both</button></div>
        <div class="seg gm-zoom" title="how much of the song the picture shows"><button data-z="10">10 s</button><button data-z="30" class="on">30 s</button><button data-z="60">1 min</button><button data-z="all">whole</button></div>
        <label class="muted" title="show the quick chords that only pass by"><input type="checkbox" class="gm-pass"> passing chords</label>
        <span class="gm-info muted"></span></div>
      <div class="gm-body">
        <div class="gm-ovwrap" title="The whole song. Drag the window to scroll, drag its edges to zoom, click elsewhere to go there."><canvas class="gm-ov"></canvas></div>
        <div class="gm-wrap"><canvas class="gm-cv"></canvas><div class="gm-tip hidden"></div></div>
        <div class="gm-legend muted"><span><b>Filled note</b>: belongs to the chord under it</span><span><b>Outlined note</b>: a step or a lean outside the chord</span><span><b>Line</b>: the phrase's path, each step named</span><span><b style="color:#3fd0c0">◆</b> lands on Sa</span></div>
        <div class="gm-msg muted"></div>
        <div class="gm-cols">
          <div class="gm-col gm-now"></div>
          <div class="gm-col gm-story"></div>
          <div class="gm-col gm-phr"></div>
        </div>
        <div class="gm-cols">
          <div class="gm-col gm-sel"></div>
          <div class="gm-col gm-roles"></div>
        </div>
      </div>`;
    this.cv = root.querySelector('.gm-cv');
    this.ov = root.querySelector('.gm-ov');
    this.tip = root.querySelector('.gm-tip');
    root.querySelector('.gm-names').onclick = e => {
      const v = e.target.dataset.v; if (!v) return;
      this.names = v;
      root.querySelectorAll('.gm-names button').forEach(b => b.classList.toggle('on', b === e.target));
      this.dirty = true; this.renderLists();
    };
    root.querySelector('.gm-zoom').onclick = e => {
      const z = e.target.dataset.z; if (!z || !this.data) return;
      const w = z === 'all' ? this.data.duration : +z;
      this.setWindow(this.songs.position() - w * 0.3, w);
    };
    root.querySelector('.gm-pass').onchange = e => { this.passing = e.target.checked; this.dirty = true; };
    root.querySelector('.gm-track').onchange = e => { this.track = e.target.value; this.load(); };
    this.cv.addEventListener('pointermove', e => this.onHover(e));
    this.cv.addEventListener('pointerleave', () => this.tip.classList.add('hidden'));
    this.cv.addEventListener('click', e => this.onClick(e));
    this.ov.addEventListener('pointerdown', e => this.ovDown(e));
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-phrase],[data-seek],[data-loop]');
      if (!b) return;
      if (b.dataset.phrase) this.pick(+b.dataset.phrase);
      if (b.dataset.seek) this.go(+b.dataset.seek);
      if (b.dataset.loop) this.loopNext(+b.dataset.loop);
    });
    onMusic(() => { if (this.data && this.data.sa_pc !== state.saPc) this.load(); });
    window.addEventListener('resize', () => { this.dirty = true; });
    animate(() => this.frame(), root);
  }

  // ---- data ----
  async load() {
    const song = this.songs.song;
    if (!song) return;
    const sid = song.id;
    const key = `${sid}|${this.track || ''}|${state.saPc}`;
    this.key = key;
    this.msg('Mapping the track… the first time takes a few seconds.');
    try {
      const q = new URLSearchParams({ sa: state.saPc });
      if (this.track) q.set('track', this.track);
      const r = await fetch(`/api/library/${sid}/guitarmap?${q}`);
      const j = await r.json();
      if (this.key !== key) return;
      if (!r.ok) { this.data = null; this.msg(j.detail || 'Could not map this track.'); this.renderLists(); return; }
      this.data = j;
      this.held = j.chords.filter(c => !c.passing);
      this.track = j.track;
      const sel = this.root.querySelector('.gm-track');
      sel.innerHTML = j.tracks.map(t => `<option value="${esc(t)}"${t === j.track ? ' selected' : ''}>${esc(t)}</option>`).join('');
      this.sel = j.phrases.length ? j.phrases[0].id : null;
      this.msg(j.notes.length ? '' : 'No clear notes in this track. Try another one above.');
      this.root.querySelector('.gm-info').textContent =
        `${j.notes.length} notes · ${j.phrases.length} phrases that come back · ${this.held.length} held chords`;
      this.setWindow(this.songs.position() - 9, 30);
      this.renderLists();
    } catch (e) {
      if (this.key === key) this.msg('Could not reach the app: ' + e.message);
    }
  }

  msg(t) { this.root.querySelector('.gm-msg').textContent = t; }
  pick(pid) { this.sel = this.sel === pid ? null : pid; this.dirty = true; this.renderLists(); }
  go(t) { this.songs.seek(t); this.lastNow = null; }

  setWindow(start, width) {
    if (!this.data) return;
    [this.vs, this.vw] = clampWindow(start, width, this.data.duration);
    this.root.querySelectorAll('.gm-zoom button').forEach(b => {
      const z = b.dataset.z === 'all' ? this.data.duration : +b.dataset.z;
      b.classList.toggle('on', Math.abs(z - this.vw) < 0.5);
    });
    this.dirty = true;
    this.lastStory = null;
  }

  loopNext(pid) {
    const occ = this.data.occurrences.filter(o => o.p === pid);
    if (!occ.length) return;
    const now = this.songs.position();
    const o = occ.find(x => x.t > now + 0.1) || occ[0];
    this.songs.loopA = Math.max(0, o.t - 0.15);
    this.songs.loopB = o.t + o.d + 0.25;
    this.songs.showLoop();
    this.songs.seek(this.songs.loopA);
    if (!this.songs.playing) this.songs.play();
    this.setWindow(o.t - 2, Math.max(this.vw, o.d + 4));
  }

  chordAt(t, list = this.held) { return list.find(c => t >= c.t && t < c.t + c.d) || null; }

  // ---- layout of the zoomed picture ----
  geom() {
    const d = this.data;
    const used = [...new Set(d.notes.map(n => n.s))];
    const [lo, hi] = rollRange(d.notes);
    for (let s = Math.ceil(lo / 12) * 12; s <= hi; s += 12) if (!used.includes(s)) used.push(s);
    used.sort((a, b) => b - a);
    const rowH = Math.max(14, Math.min(26, Math.floor(420 / Math.max(1, used.length))));
    const top = {};
    let y = 0;
    for (const k of ['ruler', 'parts', 'chords', 'moves']) { top[k] = y; y += L[k]; }
    top.roll = y; y += used.length * rowH;
    top.tension = y + 8; y += 8 + L.tension + 4;
    const W = this.cv.clientWidth || 800;
    return { used, rowH, top, H: y, W, plotW: W - LEFT - 8 };
  }
  x(t, g) { return LEFT + ((t - this.vs) / this.vw) * g.plotW; }
  rowY(s, g) { return g.top.roll + g.used.indexOf(s) * g.rowH; }

  // ---- drawing ----
  drawStatic() {
    const d = this.data, g = this.geom();
    this.g = g;
    const dpr = window.devicePixelRatio || 1;
    this.cv.style.height = g.H + 'px';
    for (const c of [this.cv, this.static]) { c.width = Math.round(g.W * dpr); c.height = Math.round(g.H * dpr); }
    const c = this.static.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, g.W, g.H);
    c.font = '11px system-ui, sans-serif';
    c.textBaseline = 'middle';
    const vs = this.vs, ve = vs + this.vw;
    const label = (txt, y, col = '#8d9bb0') => { c.fillStyle = col; c.textAlign = 'right'; c.fillText(txt, LEFT - 8, y); };
    const vis = (t, dd) => t + dd > vs && t < ve;
    const clipX = (t0, t1) => [Math.max(LEFT, this.x(t0, g)), Math.min(LEFT + g.plotW, this.x(t1, g))];

    // ruler
    const step = this.vw <= 20 ? 2 : this.vw <= 45 ? 5 : this.vw <= 120 ? 15 : this.vw <= 300 ? 30 : 60;
    c.textAlign = 'center'; c.fillStyle = '#7d7d96';
    for (let t = Math.ceil(vs / step) * step; t <= ve; t += step) c.fillText(clock(t), this.x(t, g), g.top.ruler + 9);

    // parts
    label('part', g.top.parts + 12);
    for (const p of d.parts) {
      if (!vis(p.t, p.d)) continue;
      const [x0, x1] = clipX(p.t, p.t + p.d);
      c.fillStyle = '#1c2738'; c.fillRect(x0, g.top.parts + 2, Math.max(1, x1 - x0 - 2), L.parts - 4);
      c.fillStyle = '#c7d2e0'; c.textAlign = 'left';
      if (x1 - x0 > 40) c.fillText(`part ${p.letter}`, x0 + 6, g.top.parts + 12);
    }

    // chords: passing ones as thin grey marks (when shown), held ones named, and what each change does
    label('chords', g.top.chords + 12);
    label('moves', g.top.moves + 12, '#56607a');
    if (this.passing) {
      c.fillStyle = '#56607a';
      for (const ch of d.chords) if (ch.passing && vis(ch.t, ch.d)) { const [x0, x1] = clipX(ch.t, ch.t + ch.d); c.fillRect(x0, g.top.chords + 23, Math.max(1, x1 - x0 - 1), 5); }
    }
    let alt = 0;
    this.held.forEach((ch, i) => {
      if (!vis(ch.t, ch.d)) return;
      const [x0, x1] = clipX(ch.t, ch.t + ch.d);
      c.fillStyle = JOB_COLORS[ch.job] || '#888';
      c.fillRect(x0, g.top.chords + 2, Math.max(1, x1 - x0 - 2), 20);
      const name = chordName(ch.root, ch.q, d.sa_pc, this.names === 'western' ? 'western' : 'both');
      if (x1 - x0 > c.measureText(name).width + 8) { c.fillStyle = '#0d131d'; c.textAlign = 'left'; c.fillText(name, x0 + 4, g.top.chords + 12); }
      const prev = this.held[i - 1];
      if (prev && ch.t >= vs && (prev.root !== ch.root || prev.q !== ch.q)) {
        c.fillStyle = JOB_COLORS[ch.job]; c.textAlign = 'left';
        c.fillText(moveWords(prev.job, ch.job), this.x(ch.t, g) + 2, g.top.moves + 8 + (alt++ % 2) * 14);
      }
    });

    // rows, with each held chord's own notes tinted behind it
    for (const s of g.used) {
      const y = this.rowY(s, g), sa = mod12(s) === 0;
      if (sa) { c.fillStyle = '#16323a'; c.fillRect(LEFT, y, g.plotW, g.rowH); }
      c.fillStyle = '#1a2433'; c.fillRect(LEFT, y, g.plotW, 1);
      label(noteName(s, d.sa_midi, this.names), y + g.rowH / 2, sa ? '#3fd0c0' : '#c7d2e0');
    }
    c.globalAlpha = 0.13;
    for (const ch of this.held) {
      if (!vis(ch.t, ch.d)) continue;
      const [x0, x1] = clipX(ch.t, ch.t + ch.d);
      c.fillStyle = JOB_COLORS[ch.job];
      for (const s of g.used) if (ch.tones.includes(mod12(s))) c.fillRect(x0, this.rowY(s, g) + 1, x1 - x0, g.rowH - 1);
    }
    c.globalAlpha = 1;

    // phrase lines and named steps
    const roleOf = {};
    for (const np of d.note_parts) roleOf[np.s] = np.role;
    const showSteps = this.vw <= 60;
    c.save(); c.beginPath(); c.rect(LEFT, 0, g.plotW, g.H); c.clip();
    c.lineWidth = 1.5;
    for (const o of d.occurrences) {
      if (!vis(o.t, o.d)) continue;
      const ns = d.notes.slice(o.n[0], o.n[1]);
      const dim = this.sel != null && o.p !== this.sel;
      c.strokeStyle = pcol(o.p); c.globalAlpha = dim ? 0.25 : 0.8;
      c.beginPath();
      ns.forEach((n, i) => { const x = this.x(n.t + n.d / 2, g), y = this.rowY(n.s, g) + g.rowH / 2; i ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.stroke();
      c.globalAlpha = 1;
      if (showSteps && !dim) {
        c.textAlign = 'center'; c.font = '10px system-ui, sans-serif';
        for (let i = 1; i < ns.length; i++) {
          const a = ns[i - 1], b = ns[i];
          if (a.s === b.s) continue;
          const x = (this.x(a.t + a.d / 2, g) + this.x(b.t + b.d / 2, g)) / 2;
          const y = (this.rowY(a.s, g) + this.rowY(b.s, g)) / 2 + g.rowH / 2;
          const w = stepWords(b.s - a.s), tw = c.measureText(w).width + 6;
          c.fillStyle = '#0b0b14'; c.fillRect(x - tw / 2, y - 7, tw, 14);
          c.fillStyle = '#c7d2e0'; c.fillText(w, x, y);
        }
        c.font = '11px system-ui, sans-serif';
      }
    }

    // notes: filled inside the chord, outlined outside it
    for (const n of d.notes) {
      if (!vis(n.t, n.d)) continue;
      const ch = this.chordAt(n.t + n.d / 2) || this.chordAt(n.t + n.d / 2, d.chords);
      const inside = ch && ch.tones.includes(mod12(n.s));
      const col = ROLE_COLORS[roleOf[mod12(n.s)] || 'step'];
      const dim = this.sel != null && n.p !== this.sel;
      const [x0, x1] = clipX(n.t, n.t + n.d);
      const y = this.rowY(n.s, g) + 2, h = g.rowH - 4, w = Math.max(2, x1 - x0);
      c.globalAlpha = dim ? 0.35 : 1;
      if (inside) { c.fillStyle = col; c.fillRect(x0, y, w, h); }
      else { c.fillStyle = '#0b0b14'; c.fillRect(x0, y, w, h); c.strokeStyle = col; c.lineWidth = 2; c.strokeRect(x0 + 1, y + 1, Math.max(1, w - 2), h - 2); }
      const nm = noteName(n.s, d.sa_midi, this.names === 'western' ? 'western' : 'swara');
      if (w > c.measureText(nm).width + 6 && h >= 12) { c.fillStyle = inside ? '#0d131d' : col; c.textAlign = 'left'; c.fillText(nm, x0 + 3, y + h / 2); }
      c.globalAlpha = 1;
    }
    // where phrases land on Sa
    c.fillStyle = '#3fd0c0'; c.strokeStyle = '#ffffff'; c.lineWidth = 1.5;
    for (const o of d.occurrences) {
      if (!o.lands || (this.sel != null && o.p !== this.sel)) continue;
      const end = o.t + o.d;
      if (end < vs || end > ve) continue;
      const last = d.notes[o.n[1] - 1];
      const x = this.x(end, g), y = this.rowY(last.s, g) + g.rowH / 2, r = Math.min(6, g.rowH / 2 - 1);
      c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill(); c.stroke();
    }
    c.restore();

    // tension
    const ty = g.top.tension, th = L.tension;
    label('far from Sa', ty + 6); label('on Sa', ty + th - 4, '#3fd0c0');
    c.strokeStyle = '#3fd0c0'; c.lineWidth = 1; c.beginPath(); c.moveTo(LEFT, ty + th); c.lineTo(LEFT + g.plotW, ty + th); c.stroke();
    this.tensionPath(c, ty, th, vs, ve, t => this.x(t, g));
    this.dirty = false;
    this.drawOverview();
  }

  tensionPath(c, ty, th, t0, t1, X) {
    const d = this.data, st = d.tension_step;
    c.strokeStyle = '#ff8fb0'; c.fillStyle = 'rgba(255,107,149,0.16)'; c.lineWidth = 1.5;
    let pts = [];
    const flush = () => {
      if (pts.length > 1) {
        c.beginPath(); c.moveTo(pts[0][0], ty + th); for (const [x, y] of pts) c.lineTo(x, y); c.lineTo(pts[pts.length - 1][0], ty + th); c.closePath(); c.fill();
        c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      }
      pts = [];
    };
    const i0 = Math.max(0, Math.floor(t0 / st)), i1 = Math.min(d.tension.length - 1, Math.ceil(t1 / st));
    for (let i = i0; i <= i1; i++) {
      const v = d.tension[i];
      if (v == null) { flush(); continue; }
      pts.push([X(i * st), ty + th - v * (th - 4)]);
    }
    flush();
  }

  // the seek bar: the whole song; the window and playhead go on top each frame
  drawOverview() {
    const d = this.data, W = this.ov.clientWidth || 800, dpr = window.devicePixelRatio || 1;
    this.ov.style.height = OV_H + 'px';
    for (const cv of [this.ov, this.ovBase]) { cv.width = Math.round(W * dpr); cv.height = Math.round(OV_H * dpr); }
    const c = this.ovBase.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = t => (t / d.duration) * W;
    c.fillStyle = '#0f1620'; c.fillRect(0, 0, W, OV_H);
    c.font = '11px system-ui, sans-serif'; c.textBaseline = 'middle';
    for (const p of d.parts) {
      c.fillStyle = '#1f2b3d'; c.fillRect(X(p.t), 3, Math.max(1, X(p.t + p.d) - X(p.t) - 1), 16);
      if (X(p.t + p.d) - X(p.t) > 14) { c.fillStyle = '#a9b6c8'; c.textAlign = 'left'; c.fillText(p.letter, X(p.t) + 4, 11); }
    }
    for (const ch of this.held) { c.fillStyle = JOB_COLORS[ch.job]; c.fillRect(X(ch.t), 22, Math.max(1, X(ch.t + ch.d) - X(ch.t) - 0.5), 8); }
    if (this.sel != null) {
      c.fillStyle = pcol(this.sel);
      for (const o of d.occurrences) if (o.p === this.sel) c.fillRect(X(o.t), 32, Math.max(2, X(o.t + o.d) - X(o.t)), 4);
    }
    this.tensionPath(c, 36, 26, 0, d.duration, X);
    this.ovW = W;
  }

  ovDown(e) {
    if (!this.data) return;
    const r = this.ov.getBoundingClientRect(), D = this.data.duration;
    const toT = px => (px / r.width) * D;
    const px = e.clientX - r.left;
    const bx0 = (this.vs / D) * r.width, bx1 = ((this.vs + this.vw) / D) * r.width;
    let kind = null;
    if (Math.abs(px - bx0) < 8) kind = 'l';
    else if (Math.abs(px - bx1) < 8) kind = 'r';
    else if (px > bx0 && px < bx1) kind = 'move';
    if (!kind) { const t = toT(px); this.setWindow(t - this.vw / 2, this.vw); this.go(t); return; }
    e.preventDefault();
    const x0 = e.clientX, s0 = this.vs, w0 = this.vw;
    const mv = ev => {
      const dt = toT(ev.clientX - x0);
      if (kind === 'move') this.setWindow(s0 + dt, w0);
      else if (kind === 'l') { const s = Math.min(s0 + dt, s0 + w0 - 6); this.setWindow(s, w0 - (s - s0)); }
      else this.setWindow(s0, w0 + dt);
    };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  }

  frame() {
    const song = this.songs.song;
    if (!song) {
      if (this.data || this.key !== 'none') { this.data = null; this.key = 'none'; this.msg('Open a song (Reference songs, under ☰) to map its guitar.'); this.renderLists(); }
      for (const cv of [this.cv, this.ov]) cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
      return;
    }
    if (!this.key.startsWith(song.id + '|')) { this.track = null; this.load(); return; }
    if (!this.data) return;
    const t = this.songs.position();
    // follow the song while it plays
    if (this.songs.playing && (t < this.vs || t > this.vs + this.vw * 0.85)) this.setWindow(t - this.vw * 0.15, this.vw);
    if (this.dirty || this.cv.clientWidth !== this.g?.W || this.ov.clientWidth !== this.ovW) this.drawStatic();
    const dpr = window.devicePixelRatio || 1, g = this.g;
    const ctx = this.cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    ctx.drawImage(this.static, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (t >= this.vs && t <= this.vs + this.vw) { ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.9; ctx.fillRect(this.x(t, g) - 1, 0, 2, g.H); ctx.globalAlpha = 1; }
    // seek bar: window and playhead over the drawn bar
    const o = this.ov.getContext('2d'), W = this.ovW, D = this.data.duration;
    o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, this.ov.width, this.ov.height); o.drawImage(this.ovBase, 0, 0);
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bx = (this.vs / D) * W, bw = (this.vw / D) * W;
    o.fillStyle = 'rgba(63,208,192,0.14)'; o.fillRect(bx, 1, bw, OV_H - 2);
    o.strokeStyle = '#3fd0c0'; o.lineWidth = 2; o.strokeRect(bx + 1, 1, Math.max(2, bw - 2), OV_H - 2);
    o.fillStyle = '#ffffff'; o.fillRect((t / D) * W - 1, 0, 2, OV_H);
    // the panels under the picture follow the playhead, a few times a second
    if (this.lastNow == null || Math.abs(t - this.lastNow) > 0.12) { this.lastNow = t; this.renderNow(t); }
    const sk = `${this.vs.toFixed(1)}|${this.vw.toFixed(1)}|${Math.round(t)}|${this.names}`;
    if (sk !== this.lastStory) { this.lastStory = sk; this.renderStory(t); }
  }

  // ---- pointer ----
  at(e) { const r = this.cv.getBoundingClientRect(); return { px: e.clientX - r.left, py: e.clientY - r.top }; }
  tAt(px) { return this.vs + ((px - LEFT) / this.g.plotW) * this.vw; }

  noteAt(px, py) {
    const g = this.g, d = this.data;
    if (!g || py < g.top.roll || py >= g.top.roll + g.used.length * g.rowH) return null;
    const s = g.used[Math.floor((py - g.top.roll) / g.rowH)];
    const t = this.tAt(px), tol = (3 / g.plotW) * this.vw;
    return d.notes.find(n => n.s === s && t >= n.t - tol && t <= n.t + n.d + tol) || null;
  }

  onHover(e) {
    if (!this.data || !this.g) return;
    const { px, py } = this.at(e);
    const g = this.g, d = this.data, t = this.tAt(px);
    let txt = '';
    const n = this.noteAt(px, py);
    if (n) {
      const role = d.note_parts.find(q => q.s === mod12(n.s))?.role || '';
      txt = `${esc(noteName(n.s, d.sa_midi, 'both'))} · ${role} · ${clock(n.t)}${n.p ? ` · phrase ${n.p}` : ''}<br>${esc(fretFor(d.sa_midi + n.s))}`;
    } else if (py >= g.top.chords && py < g.top.roll) {
      const ch = this.chordAt(t) || (this.passing ? this.chordAt(t, d.chords) : null);
      if (ch) txt = `${esc(chordName(ch.root, ch.q, d.sa_pc, 'both'))} · ${ch.job}${ch.passing ? ' · passing' : ''}<br>${ch.tones.map(s => esc(noteName(s, d.sa_midi, 'swara'))).join(' ')} · ${clock(ch.t)} to ${clock(ch.t + ch.d)}`;
    }
    if (!txt) { this.tip.classList.add('hidden'); return; }
    this.tip.innerHTML = txt;
    this.tip.classList.remove('hidden');
    this.tip.style.left = Math.min(px + 12, g.W - 240) + 'px';
    this.tip.style.top = (py + 14) + 'px';
  }

  onClick(e) {
    if (!this.data || !this.g) return;
    const { px, py } = this.at(e);
    if (px < LEFT) return;
    const n = this.noteAt(px, py);
    if (n && n.p && n.p !== this.sel) { this.sel = n.p; this.dirty = true; this.renderLists(); }
    this.go(Math.max(0, this.tAt(px)));
  }

  // ---- what is happening now ----
  renderNow(t) {
    const el = this.root.querySelector('.gm-now'), d = this.data;
    if (!d) { el.innerHTML = ''; return; }
    const nm = s => esc(noteName(s, d.sa_midi, this.names));
    const part = d.parts.find(p => t >= p.t && t < p.t + p.d);
    const ch = this.chordAt(t);
    const next = ch ? this.held[this.held.indexOf(ch) + 1] : this.held.find(c => c.t > t);
    const note = d.notes.find(n => t >= n.t && t < n.t + n.d + 0.08);
    const occ = d.occurrences.find(o => t >= o.t - 0.1 && t <= o.t + o.d + 0.3);
    const np = note ? d.note_parts.find(q => q.s === mod12(note.s)) : null;
    const tv = tensionAt(d.tension, d.tension_step, t), tv2 = tensionAt(d.tension, d.tension_step, t + 2);
    const inside = note && ch && ch.tones.includes(mod12(note.s));
    const phr = occ && occ.p ? d.phrases.find(p => p.id === occ.p) : null;
    const occNotes = occ ? d.notes.slice(occ.n[0], occ.n[1]) : [];
    const cName = c => esc(chordName(c.root, c.q, d.sa_pc, this.names));
    const rows = [
      ['part', part ? `part ${part.letter}` : '–', part ? `${clock(part.t)} to ${clock(part.t + part.d)}` : '', '#e6edf5'],
      ['chord', ch ? `${cName(ch)} · ${ch.job}` : 'no held chord',
        ch ? `notes ${ch.tones.map(nm).join(' ')} · held ${clock(ch.t)} to ${clock(ch.t + ch.d)}${next ? ` · then ${cName(next)} (${moveWords(ch.job, next.job)})` : ''}` : (next ? `next: ${cName(next)} at ${clock(next.t)}` : ''),
        ch ? JOB_COLORS[ch.job] : '#a9b6c8'],
      ['note', note ? `${esc(noteName(note.s, d.sa_midi, 'both'))} · ${np?.role || ''}` : 'between notes',
        note ? `${esc(fretFor(d.sa_midi + note.s))}${np ? ` · ${esc(np.does)}` : ''}${ch ? (inside ? ' · part of the chord' : ' · outside the chord, so it leans') : ''}` : '',
        note && np ? ROLE_COLORS[np.role] : '#a9b6c8'],
      ['phrase', phr ? `Phrase ${phr.id}, play ${(occ.k || 0) + 1} of ${phr.count}` : occ ? 'a phrase played once' : 'between phrases',
        occ ? `${occNotes.map(n => nm(n.s)).join(' → ')}${occ.lands ? ' · lands on Sa' : ' · does not land'}` : '', occ ? pcol(occ.p) : '#a9b6c8'],
      ['tension', tv != null ? `${Math.round(tv * 100)}% from home, ${tv2 != null && tv2 - tv > 0.03 ? 'rising' : tv2 != null && tv - tv2 > 0.03 ? 'falling' : 'steady'}` : 'silence',
        tv == null ? '' : tv < 0.2 ? 'resting at home' : tv < 0.5 ? 'moving, not far' : 'far from Sa and leaning', '#ff8fb0'],
    ];
    const sentence = `${part ? `Part ${part.letter}` : 'Here'}: ${ch ? `over the ${cName(ch)} (${ch.job})` : 'no held chord'}${note ? `, the guitar is on ${nm(note.s)} (${np?.role || 'a note'})` : ', the guitar rests'}${occ ? (phr ? ` in phrase ${phr.id}` : '') + (occ.lands ? ', heading home to Sa' : ', which keeps you away from home') : ''}.`;
    el.style.borderTopColor = ch ? JOB_COLORS[ch.job] : '#3fd0c0';
    el.innerHTML = `<h4>What's happening at ${clock(t)}</h4><p class="gm-sentence">${sentence}</p>` +
      rows.map(([k, main, sub, col]) => `<div class="gm-kv"><span class="muted">${k}</span><span><b style="color:${col}">${main}</b>${sub ? `<br><span class="muted">${sub}</span>` : ''}</span></div>`).join('') +
      `<p class="muted">Play, pause and slow down with the song player. Click the picture to jump.</p>`;
  }

  // ---- the story of the window ----
  renderStory(t) {
    const el = this.root.querySelector('.gm-story'), d = this.data;
    if (!d) { el.innerHTML = ''; return; }
    const vs = this.vs, ve = vs + this.vw, ev = [];
    const nm = s => esc(noteName(s, d.sa_midi, this.names === 'both' ? 'swara' : this.names));
    for (const p of d.parts) if (p.t >= vs && p.t <= ve) ev.push([p.t, '#e6edf5', `part ${p.letter} begins`]);
    this.held.forEach((c, i) => {
      if (c.t < vs || c.t > ve) return;
      const p = this.held[i - 1];
      if (p && p.root === c.root && p.q === c.q) return;
      ev.push([c.t, JOB_COLORS[c.job], `${esc(chordName(c.root, c.q, d.sa_pc, this.names))}: ${p ? moveWords(p.job, c.job) : c.job}`]);
    });
    for (const o of d.occurrences) {
      if (o.t < vs || o.t > ve) continue;
      const ns = d.notes.slice(o.n[0], o.n[1]);
      ev.push([o.t, pcol(o.p), `${o.p ? `Phrase ${o.p}` : 'A phrase'} starts (${ns.map(n => nm(n.s)).join(' ')})`]);
      if (o.lands && o.t + o.d <= ve) ev.push([o.t + o.d, '#3fd0c0', `◆ lands on ${nm(ns[ns.length - 1].s)}`]);
    }
    ev.sort((a, b) => a[0] - b[0]);
    let near = -1, best = Infinity;
    ev.forEach((e, i) => { const dd = t - e[0]; if (dd >= -0.05 && dd < best) { best = dd; near = i; } });
    el.innerHTML = `<h4>The story of ${clock(vs)} to ${clock(ve)}</h4>` + (ev.length ? ev.slice(0, 60).map((e, i) =>
      `<button class="gm-ev${i === near ? ' on' : ''}" data-seek="${e[0]}"><span class="muted">${clock(e[0])}</span><span class="dot" style="background:${e[1]}"></span><span>${e[2]}</span></button>`).join('')
      : '<p class="muted">Nothing marked in this stretch.</p>');
  }

  // ---- phrases, the picked phrase, and what each note and chord does ----
  renderLists() {
    const d = this.data;
    const phr = this.root.querySelector('.gm-phr'), sel = this.root.querySelector('.gm-sel'), roles = this.root.querySelector('.gm-roles');
    if (!d) { for (const el of this.root.querySelectorAll('.gm-col')) el.innerHTML = ''; return; }
    this.lastNow = null; this.lastStory = null;
    const nm = s => esc(noteName(s, d.sa_midi, this.names === 'both' ? 'swara' : this.names));
    phr.innerHTML = `<h4>Phrases that come back</h4>` + (d.phrases.length ? d.phrases.map(p => `
      <button class="gm-p${p.id === this.sel ? ' on' : ''}" data-phrase="${p.id}" style="--c:${pcol(p.id)}">
        <span class="dot"></span><span class="t"><b>Phrase ${p.id}</b> <span class="muted">×${p.count}</span><br><span class="sw">${p.shape.map(nm).join(' ')}</span><br><span class="muted">${esc(p.about)}</span></span>
      </button>`).join('') : '<p class="muted">No phrase comes back in this track.</p>');

    const p = d.phrases.find(q => q.id === this.sel);
    if (!p) {
      sel.innerHTML = `<h4>Pick a phrase</h4><p class="muted">Click a phrase, or a note in the picture, to see every time it plays and how to play it.</p>`;
    } else {
      const occ = d.occurrences.filter(o => o.p === p.id);
      const roleOf = s => d.note_parts.find(q => q.s === mod12(s))?.role || 'step';
      sel.innerHTML = `<h4>Phrase ${p.id} <span class="muted">plays ${p.count} times · lands on Sa ${occ.filter(o => o.lands).length} of ${occ.length}</span></h4>
        <div class="gm-notes">${p.shape.map((s, i) => `${i ? `<span class="gm-step muted">${stepWords(s - p.shape[i - 1])}</span>` : ''}<div class="gm-n" style="--c:${ROLE_COLORS[roleOf(s)]}">
          <b>${esc(noteName(s, d.sa_midi, this.names === 'western' ? 'western' : 'swara'))}</b>
          <span>${esc(noteName(s, d.sa_midi, this.names === 'western' ? 'swara' : 'western'))}</span>
          <span class="f">${esc(fretFor(d.sa_midi + s))}</span><span class="r">${roleOf(s)}</span></div>`).join('')}</div>
        <p class="muted">Frets are for standard tuning, lowest position.</p>
        <div class="gm-times">${occ.map(o => `<button class="btn small" data-seek="${o.t}" title="jump there">${clock(o.t)}</button>`).join('')}
          <button class="btn small primary" data-loop="${p.id}" title="loop the next play of this phrase with A and B">loop it</button></div>`;
    }
    const chordRow = c => `<div class="gm-row"><span class="chip" style="background:${JOB_COLORS[c.job]}">${esc(chordName(c.root, c.q, d.sa_pc, this.names))}</span>
      <span><b style="color:${JOB_COLORS[c.job]}">${esc(c.job)}</b> · ${c.tones.map(nm).join(' ')} · held ${Math.round(c.time)} s${c.next.length ? ` · then ${c.next.map(k => esc(chordShort(+k.replace('m', ''), k.endsWith('m') ? 'm' : '', d.sa_pc, this.names))).join(' or ')}` : ''}<br><span class="muted">${esc(JOB_WORDS[c.job] || '')}</span></span></div>`;
    roles.innerHTML = `<h4>What each note does</h4>` + d.note_parts.map(n => `<div class="gm-row">
        <span class="nm">${nm(n.s)}</span><span><b style="color:${ROLE_COLORS[n.role]}">${esc(n.role)}</b> · ${Math.round(n.share * 100)}% of the time${n.goes.length ? ` · goes to ${n.goes.map(nm).join(' or ')}` : ''}${n.ends ? ` · ends ${n.ends} phrases` : ''}<br><span class="muted">${esc(n.does)}</span></span></div>`).join('')
      + `<h4>What each chord does</h4>` + (d.chord_parts.length ? d.chord_parts.slice(0, 8).map(chordRow).join('') : '<p class="muted">No held chords in this track.</p>');
  }
}
