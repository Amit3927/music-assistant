// Guitar map: one track of the open song (the guitar stem by default), the whole song in one picture.
//
//  parts    stretches that sound alike, lettered A, B, C
//  chords   the chord the track makes, coloured by its job: home, near home, away, pull
//  loops    arcs joining every play of the phrase you picked
//  notes    every note on a ladder of swaras; Sa rows lit as home; ◆ where a phrase lands on Sa
//  tension  how far the notes sit from Sa and how hard they lean
//
// Under it: the phrases that come back, the one you picked (each note with its fret and its
// job), and what each note and each chord does in this song. Click the picture to jump there.
import { animate } from './bus.js';
import { state, onSettings as onMusic } from './music.js';
import {
  ROLE_COLORS, JOB_COLORS, JOB_WORDS, noteName, chordName, chordShort, fretFor, arcsFor, rollRange, tensionAt,
} from './guitarmap-model.js';

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PHRASE_COLORS = ['#3fd0c0', '#6ea8ff', '#f2a65a', '#ff6b95', '#c18bff', '#9be564', '#ffd166', '#47d1c3'];
const LEFT = 84;
const LANES = { ruler: 16, parts: 22, chords: 24, arcs: 60, tension: 56 };

export class GuitarMap {
  constructor(root, songs) {
    this.root = root;
    this.songs = songs;
    this.data = null;
    this.key = '';
    this.track = null;
    this.names = 'both';
    this.sel = null;          // phrase id
    this.hover = null;
    this.static = document.createElement('canvas');
    this.dirty = true;
    root.innerHTML = `
      <div class="panel-head"><span>Guitar map</span><span class="muted">every note, phrase, loop and chord of one track</span>
        <select class="gm-track" title="which track to map: the guitar stem is the default"></select>
        <div class="seg gm-names" title="names for notes and chords"><button data-v="swara">swaras</button><button data-v="western">Western</button><button data-v="both" class="on">both</button></div>
        <span class="gm-info muted"></span></div>
      <div class="gm-body">
        <div class="gm-wrap"><canvas class="gm-cv"></canvas><div class="gm-tip hidden"></div></div>
        <div class="gm-msg muted"></div>
        <div class="gm-cols">
          <div class="gm-col gm-phr"></div>
          <div class="gm-col gm-sel"></div>
          <div class="gm-col gm-roles"></div>
        </div>
      </div>`;
    this.cv = root.querySelector('.gm-cv');
    this.tip = root.querySelector('.gm-tip');
    root.querySelector('.gm-names').onclick = e => {
      const v = e.target.dataset.v; if (!v) return;
      this.names = v;
      root.querySelectorAll('.gm-names button').forEach(b => b.classList.toggle('on', b === e.target));
      this.dirty = true; this.renderLists();
    };
    root.querySelector('.gm-track').onchange = e => { this.track = e.target.value; this.load(); };
    this.cv.addEventListener('pointermove', e => this.onHover(e));
    this.cv.addEventListener('pointerleave', () => { this.hover = null; this.tip.classList.add('hidden'); });
    this.cv.addEventListener('click', e => this.onClick(e));
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-phrase],[data-seek],[data-loop]');
      if (!b) return;
      if (b.dataset.phrase) this.pick(+b.dataset.phrase);
      if (b.dataset.seek) this.songs.seek(+b.dataset.seek);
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
      this.track = j.track;
      const sel = this.root.querySelector('.gm-track');
      sel.innerHTML = j.tracks.map(t => `<option value="${esc(t)}"${t === j.track ? ' selected' : ''}>${esc(t)}</option>`).join('');
      this.sel = j.phrases.length ? j.phrases[0].id : null;
      this.msg(j.notes.length ? '' : 'No clear notes in this track. Try another one above.');
      this.root.querySelector('.gm-info').textContent =
        `${j.notes.length} notes · ${j.phrases.length} phrases that come back · ${j.chords.length} chord changes`;
      this.dirty = true;
      this.renderLists();
    } catch (e) {
      if (this.key === key) this.msg('Could not reach the app: ' + e.message);
    }
  }

  msg(t) { this.root.querySelector('.gm-msg').textContent = t; }

  pick(pid) { this.sel = this.sel === pid ? null : pid; this.dirty = true; this.renderLists(); }

  // loop the next play of a phrase (or the first one) with the player's A and B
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
  }

  // ---- layout ----
  geom() {
    const d = this.data;
    const [lo, hi] = rollRange(d.notes);
    const rows = hi - lo + 1;
    const rowH = Math.max(9, Math.min(16, Math.floor(340 / rows)));
    const top = {};
    let y = 0;
    for (const k of ['ruler', 'parts', 'chords', 'arcs']) { top[k] = y; y += LANES[k]; }
    top.roll = y; y += rows * rowH;
    top.tension = y + 6; y += 6 + LANES.tension + 4;
    const w = this.cv.clientWidth || 800;
    return { lo, hi, rows, rowH, top, H: y, W: w, plotW: w - LEFT - 8 };
  }

  x(t, g) { return LEFT + (t / this.data.duration) * g.plotW; }
  rowY(s, g) { return g.top.roll + (g.hi - s) * g.rowH; }

  // ---- drawing: everything still goes to an offscreen canvas; each frame adds the playhead ----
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
    const label = (txt, y, col = '#8d9bb0') => { c.fillStyle = col; c.textAlign = 'right'; c.fillText(txt, LEFT - 8, y); };

    // time ruler
    const step = d.duration > 400 ? 60 : d.duration > 120 ? 30 : 10;
    c.textAlign = 'center'; c.fillStyle = '#7d7d96';
    for (let t = 0; t <= d.duration; t += step) c.fillText(clock(t), this.x(t, g), g.top.ruler + 8);

    // parts
    label('parts', g.top.parts + 11);
    for (const p of d.parts) {
      const x0 = this.x(p.t, g), x1 = this.x(p.t + p.d, g);
      c.fillStyle = '#1c2738'; c.fillRect(x0, g.top.parts + 2, Math.max(1, x1 - x0 - 2), LANES.parts - 4);
      c.fillStyle = '#c7d2e0'; c.textAlign = 'left';
      if (x1 - x0 > 16) c.fillText(p.letter, x0 + 5, g.top.parts + 11);
    }

    // chords
    label('chords', g.top.chords + 12);
    for (const ch of d.chords) {
      const x0 = this.x(ch.t, g), x1 = this.x(ch.t + ch.d, g);
      c.fillStyle = JOB_COLORS[ch.job] || '#888';
      c.fillRect(x0, g.top.chords + 2, Math.max(1, x1 - x0 - 1), LANES.chords - 4);
      const name = chordShort(ch.root, ch.q, d.sa_pc, this.names);
      if (x1 - x0 > c.measureText(name).width + 6) { c.fillStyle = '#0d131d'; c.textAlign = 'left'; c.fillText(name, x0 + 3, g.top.chords + 12); }
    }

    // loops of the picked phrase
    label('loops', g.top.arcs + 20);
    if (this.sel != null) {
      const col = PHRASE_COLORS[(this.sel - 1) % PHRASE_COLORS.length];
      c.strokeStyle = col; c.lineWidth = 2;
      const base = g.top.arcs + LANES.arcs - 2;
      for (const [a, b] of arcsFor(d.occurrences, this.sel)) {
        const xa = this.x(a, g), xb = this.x(b, g);
        const h = Math.min(LANES.arcs - 6, 8 + (xb - xa) * 0.35);
        c.beginPath(); c.moveTo(xa, base); c.bezierCurveTo(xa, base - h * 1.3, xb, base - h * 1.3, xb, base); c.stroke();
      }
    }

    // the swara ladder
    const used = new Set(d.notes.map(n => n.s));
    for (let s = g.hi; s >= g.lo; s--) {
      const y = this.rowY(s, g);
      const sa = ((s % 12) + 12) % 12 === 0;
      if (sa) { c.fillStyle = '#16323a'; c.fillRect(LEFT, y, g.plotW, g.rowH); }
      c.fillStyle = '#1a2433'; c.fillRect(LEFT, y, g.plotW, 1);
      if (g.rowH >= 11 || sa || s % 12 === 7) label(noteName(s, d.sa_midi, this.names), y + g.rowH / 2, sa ? '#3fd0c0' : used.has(s) ? '#c7d2e0' : '#56607a');
    }
    const roleOf = {};
    for (const np of d.note_parts) roleOf[np.s] = np.role;
    for (const n of d.notes) {
      const on = this.sel == null || n.p === this.sel;
      const role = roleOf[((n.s % 12) + 12) % 12] || 'step';
      c.globalAlpha = on ? 1 : 0.28;
      c.fillStyle = (this.sel != null && on) ? PHRASE_COLORS[(this.sel - 1) % PHRASE_COLORS.length] : ROLE_COLORS[role];
      const x0 = this.x(n.t, g), x1 = this.x(n.t + n.d, g);
      c.fillRect(x0, this.rowY(n.s, g) + 1.5, Math.max(1.5, x1 - x0), g.rowH - 3);
    }
    c.globalAlpha = 1;
    // where phrases land on Sa
    c.fillStyle = '#3fd0c0'; c.strokeStyle = '#ffffff'; c.lineWidth = 1;
    for (const o of d.occurrences) {
      if (!o.lands || (this.sel != null && o.p !== this.sel)) continue;
      const last = d.notes[o.n[1] - 1];
      const x = this.x(o.t + o.d, g), y = this.rowY(last.s, g) + g.rowH / 2, r = Math.min(5, g.rowH / 2);
      c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fill(); c.stroke();
    }

    // tension
    const ty = g.top.tension, th = LANES.tension;
    label('far from Sa', ty + 6); label('on Sa', ty + th - 4, '#3fd0c0');
    c.strokeStyle = '#3fd0c0'; c.beginPath(); c.moveTo(LEFT, ty + th); c.lineTo(LEFT + g.plotW, ty + th); c.stroke();
    c.strokeStyle = '#ff8fb0'; c.fillStyle = 'rgba(255,107,149,0.16)'; c.lineWidth = 1.5;
    let open = false;
    const pts = [];
    d.tension.forEach((v, i) => {
      const x = this.x(i * d.tension_step, g);
      if (v == null) { if (open) { this.closeArea(c, pts, ty + th); pts.length = 0; } open = false; return; }
      pts.push([x, ty + th - v * (th - 4)]); open = true;
    });
    if (pts.length) this.closeArea(c, pts, ty + th);
    this.dirty = false;
  }

  closeArea(c, pts, base) {
    c.beginPath(); c.moveTo(pts[0][0], base);
    for (const [x, y] of pts) c.lineTo(x, y);
    c.lineTo(pts[pts.length - 1][0], base); c.closePath(); c.fill();
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
  }

  frame() {
    const song = this.songs.song;
    if (!song) {
      if (this.data || this.key !== 'none') { this.data = null; this.key = 'none'; this.msg('Open a song in Songs (☰) to map its guitar.'); this.renderLists(); }
      const ctx = this.cv.getContext('2d'); ctx.clearRect(0, 0, this.cv.width, this.cv.height);
      return;
    }
    if (!this.key.startsWith(song.id + '|') && song.state !== 'error') { this.track = null; this.load(); return; }
    if (!this.data) return;
    if (this.dirty || this.cv.clientWidth !== this.g?.W) this.drawStatic();
    const ctx = this.cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    ctx.drawImage(this.static, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = this.g, t = this.songs.position();
    const x = this.x(Math.min(t, this.data.duration), g);
    ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85; ctx.fillRect(x - 1, 0, 2, g.H); ctx.globalAlpha = 1;
    // what is under the playhead
    const n = this.data.notes.find(q => t >= q.t && t < q.t + q.d + 0.05);
    const ten = tensionAt(this.data.tension, this.data.tension_step, t);
    const info = `${clock(t)} · ${n ? noteName(n.s, this.data.sa_midi, this.names) : 'rest'}${ten != null ? ` · ${Math.round(ten * 100)}% from home` : ''}`;
    if (info !== this.lastInfo) { this.lastInfo = info; this.root.querySelector('.gm-now') && (this.root.querySelector('.gm-now').textContent = info); }
  }

  // ---- pointer ----
  at(e) {
    const r = this.cv.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  noteAt(px, py) {
    const g = this.g, d = this.data;
    if (!g || py < g.top.roll || py > g.top.roll + g.rows * g.rowH) return null;
    const s = g.hi - Math.floor((py - g.top.roll) / g.rowH);
    const t = (px - LEFT) / g.plotW * d.duration;
    const tol = 3 / g.plotW * d.duration;
    return d.notes.find(n => n.s === s && t >= n.t - tol && t <= n.t + n.d + tol) || null;
  }

  onHover(e) {
    if (!this.data || !this.g) return;
    const { px, py } = this.at(e);
    const g = this.g, d = this.data;
    const t = Math.max(0, (px - LEFT) / g.plotW * d.duration);
    let txt = '';
    const n = this.noteAt(px, py);
    if (n) {
      const role = d.note_parts.find(q => q.s === ((n.s % 12) + 12) % 12)?.role || '';
      txt = `${noteName(n.s, d.sa_midi, 'both')} · ${role} · ${clock(n.t)}${n.p ? ` · phrase ${n.p}` : ''}<br>${fretFor(d.sa_midi + n.s)}`;
    } else if (py >= g.top.chords && py < g.top.chords + LANES.chords) {
      const ch = d.chords.find(q => t >= q.t && t < q.t + q.d);
      if (ch) txt = `${chordName(ch.root, ch.q, d.sa_pc, 'both')} · ${ch.job}<br>${ch.tones.map(s => noteName(s, d.sa_midi, 'swara')).join(' ')} · ${JOB_WORDS[ch.job] || ''}`;
    } else if (py >= g.top.parts && py < g.top.parts + LANES.parts) {
      const p = d.parts.find(q => t >= q.t && t < q.t + q.d);
      if (p) txt = `part ${p.letter} · ${clock(p.t)} to ${clock(p.t + p.d)}`;
    } else if (py >= g.top.tension) {
      const v = tensionAt(d.tension, d.tension_step, t);
      if (v != null) txt = `${clock(t)} · ${Math.round(v * 100)}% from home`;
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
    if (n && n.p) { this.sel = n.p; this.dirty = true; this.renderLists(); }
    this.songs.seek(Math.max(0, (px - LEFT) / this.g.plotW * this.data.duration));
  }

  // ---- the lists under the picture ----
  renderLists() {
    const d = this.data;
    const phr = this.root.querySelector('.gm-phr'), sel = this.root.querySelector('.gm-sel'), roles = this.root.querySelector('.gm-roles');
    if (!d) { phr.innerHTML = sel.innerHTML = roles.innerHTML = ''; return; }
    const nm = s => esc(noteName(s, d.sa_midi, this.names === 'both' ? 'swara' : this.names));
    phr.innerHTML = `<h4>Phrases that come back</h4>` + (d.phrases.length ? d.phrases.map(p => `
      <button class="gm-p${p.id === this.sel ? ' on' : ''}" data-phrase="${p.id}" style="--c:${PHRASE_COLORS[(p.id - 1) % PHRASE_COLORS.length]}">
        <span class="dot"></span><span class="t"><b>Phrase ${p.id}</b> <span class="muted">×${p.count}</span><br><span class="sw">${p.shape.map(nm).join(' ')}</span><br><span class="muted">${esc(p.about)}</span></span>
      </button>`).join('') : '<p class="muted">No phrase comes back twice in this track.</p>');

    const p = d.phrases.find(q => q.id === this.sel);
    if (!p) {
      sel.innerHTML = `<h4>Pick a phrase</h4><p class="muted">Click a phrase on the left, or a note in the picture, to see every time it plays and how to play it.</p><p class="gm-now muted"></p>`;
    } else {
      const occ = d.occurrences.filter(o => o.p === p.id);
      const lands = occ.filter(o => o.lands).length;
      const roleOf = s => d.note_parts.find(q => q.s === ((s % 12) + 12) % 12)?.role || 'step';
      sel.innerHTML = `<h4>Phrase ${p.id} <span class="muted">plays ${p.count} times · lands on Sa ${lands} of ${occ.length}</span></h4>
        <div class="gm-notes">${p.shape.map(s => `<div class="gm-n" style="--c:${ROLE_COLORS[roleOf(s)]}">
          <b>${esc(noteName(s, d.sa_midi, this.names === 'western' ? 'western' : 'swara'))}</b>
          <span>${esc(this.names === 'western' ? noteName(s, d.sa_midi, 'swara') : noteName(s, d.sa_midi, 'western'))}</span>
          <span class="f">${esc(fretFor(d.sa_midi + s))}</span><span class="r">${roleOf(s)}</span></div>`).join('')}</div>
        <p class="muted">Frets are for standard tuning, lowest position.</p>
        <div class="gm-times">${occ.map(o => `<button class="btn small" data-seek="${o.t}" title="jump there">${clock(o.t)}</button>`).join('')}
          <button class="btn small primary" data-loop="${p.id}" title="loop the next play of this phrase with A and B">loop it</button></div>
        <p class="gm-now muted"></p>`;
    }
    this.lastInfo = '';

    const chordRow = c => `<div class="gm-row"><span class="chip" style="background:${JOB_COLORS[c.job]}">${esc(chordName(c.root, c.q, d.sa_pc, this.names))}</span>
      <span><b style="color:${JOB_COLORS[c.job]}">${esc(c.job)}</b> · ${c.tones.map(nm).join(' ')} · ${Math.round(c.time)} s${c.next.length ? ` · then ${c.next.map(k => esc(chordShort(+k.replace('m', ''), k.endsWith('m') ? 'm' : '', d.sa_pc, this.names))).join(' or ')}` : ''}<br><span class="muted">${esc(JOB_WORDS[c.job] || '')}</span></span></div>`;
    roles.innerHTML = `<h4>What each note does</h4>` + d.note_parts.map(n => `<div class="gm-row">
        <span class="nm">${nm(n.s)}</span><span><b style="color:${ROLE_COLORS[n.role]}">${esc(n.role)}</b> · ${Math.round(n.share * 100)}% of the time${n.goes.length ? ` · goes to ${n.goes.map(nm).join(' or ')}` : ''}${n.ends ? ` · ends ${n.ends} phrases` : ''}<br><span class="muted">${esc(n.does)}</span></span></div>`).join('')
      + `<h4>What each chord does</h4>` + (d.chord_parts.length ? d.chord_parts.slice(0, 8).map(chordRow).join('') : '<p class="muted">No clear chords in this track.</p>');
  }
}
