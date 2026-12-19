// Build 29: one play bar for the whole app. It drives the Songs player (song.js), so every
// screen, the Guitar map included, follows the same playhead. Space plays/pauses while a song
// is open (with no song open, Space still marks sam); arrows jump 5 s; [ and ] set a loop.
import { animate } from './bus.js';
import { state } from './music.js';
import { chordShort } from './guitarmap-model.js';

const $ = (s, r = document) => r.querySelector(s);
const mm = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const JOBC = { home: '#3fd0c0', 'near home': '#6ea8ff', away: '#c18bff', pull: '#f2a65a' };
const PART = ['#2c4a62', '#4a3a62', '#3a5a4a', '#5a4a32', '#5a3242', '#33505a', '#3a3a55', '#4f4a2a'];
const PLAY = '<path d="M7 5v14l12-7z"/>', PAUSE = '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>';
const icon = d => `<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;

export class Transport {
  constructor(root, songs, { openSongs }) {
    this.root = root; this.songs = songs; this.openSongs = openSongs;
    this.rate = 1; this.map = null; this.mapKey = ''; this.hoverT = null; this.listKey = '';
    root.innerHTML = `
      <div class="tsong" title="The song you're learning. Every screen follows it."><select class="tsel" aria-label="Song"></select><small class="ttrk"></small></div>
      <button class="tb tback" aria-label="Back 5 seconds" title="Back 5 s (left arrow)">${icon('M11 6L5 12l6 6M19 6l-6 6 6 6')}</button>
      <button class="tb big tpp" aria-label="Play" title="Play or pause (Space, from any screen while a song is open)"><svg class="i" viewBox="0 0 24 24">${PLAY}</svg></button>
      <button class="tb tfwd" aria-label="Forward 5 seconds" title="Forward 5 s (right arrow)">${icon('M13 6l6 6-6 6M5 6l6 6-6 6')}</button>
      <div class="ttime"><b>0:00</b> / 0:00</div>
      <div class="tnow" title="Where you are: the part, the chord now, and the next one"></div>
      <div class="seg trate" title="Slow down without changing the pitch: plays your loop, or the next minute"><button data-r="0.5">50%</button><button data-r="0.75">75%</button><button data-r="1" class="on">100%</button></div>
      <button class="tloop" title="Loop: shift-drag on the bar, or press [ and ]. Click to turn it off.">loop off</button>
      <div class="seekw" title="Click or drag to move. Shift-drag to loop a stretch. Top: the song's parts. Bottom: its chords, coloured by job."><canvas class="tseek"></canvas><div class="stip hidden"></div></div>`;
    this.sel = $('.tsel', root); this.cv = $('.tseek', root); this.tip = $('.stip', root);
    $('.tpp', root).onclick = e => { e.currentTarget.blur(); this.toggle(); };
    $('.tback', root).onclick = () => this.jump(-5);
    $('.tfwd', root).onclick = () => this.jump(5);
    $('.tloop', root).onclick = () => { songs.loopA = songs.loopB = null; songs.showLoop(); this.restartSlow(); };
    $('.trate', root).onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      this.rate = +b.dataset.r;
      root.querySelectorAll('.trate button').forEach(x => x.classList.toggle('on', x === b));
      if (songs.playing) { const t = songs.position(); songs.pause(); songs.offset = t; this.play(); }
    };
    this.sel.onchange = () => {
      const v = this.sel.value;
      if (v === '__load') { this.sel.value = songs.song ? songs.song.id : ''; this.openSongs(true); return; }
      if (v && (!songs.song || songs.song.id !== v)) songs.open(v);
    };
    this.wireSeek();
    window.addEventListener('keydown', e => this.onKey(e), true);
    animate(() => this.tick());
    setInterval(() => this.syncList(), 1000);
    this.syncList();
  }

  get open() { return !!(this.songs.song && Object.keys(this.songs.tracks).length); }
  dur() { return this.songs.duration() || 0; }

  syncList() {
    const s = this.songs, list = (s.list || []).filter(x => x.state === 'ready');
    const key = list.map(x => x.id).join(',') + '|' + (s.song ? s.song.id : '');
    if (key === this.listKey) return;
    this.listKey = key;
    this.sel.innerHTML = (s.song ? '' : '<option value="">No song open</option>') +
      list.map(x => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join('') + '<option value="__load">Load a song…</option>';
    this.sel.value = s.song ? s.song.id : '';
  }

  play() {
    const s = this.songs; if (!this.open) return;
    if (this.rate === 1) { s.play(); return; }
    const t = s.position(), a = s.loopA != null && s.loopB != null && s.loopB > s.loopA ? s.loopA : t;
    const b = s.loopA != null && s.loopB != null && s.loopB > s.loopA ? s.loopB : Math.min(this.dur(), t + 60);
    s.playSlow(a, b, this.rate);
  }
  toggle() {
    if (!this.open) { this.openSongs(false); return; }
    if (this.songs.playing) this.songs.pause(); else this.play();
  }
  restartSlow() { if (this.songs.slow) { const t = this.songs.position(); this.songs.pause(); this.songs.offset = t; this.play(); } }
  jump(d) { if (!this.open) return; const s = this.songs, slow = !!s.slow; if (slow) s.pause(); s.seek(Math.max(0, s.position() + d)); if (slow) this.play(); }
  seekTo(t) { const s = this.songs, slow = !!s.slow; if (slow) s.pause(); s.seek(t); if (slow) this.play(); }

  onKey(e) {
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && e.target.closest && e.target.closest('input,select,textarea,[contenteditable]')) return;
    // full screens with their own keys keep them
    if (!$('#practice').classList.contains('hidden')) return;
    const km = $('#kmap'); if (km && !km.classList.contains('hidden')) return;
    if (document.querySelector('.wb:not(.hidden), .workbench:not(.hidden)')) return;
    const s = this.songs, k = e.key;
    if (k === ' ') { if (e.repeat) { e.preventDefault(); return; } e.preventDefault(); e.stopImmediatePropagation(); this.toggle(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); this.jump(-5); }
    else if (k === 'ArrowRight') { e.preventDefault(); this.jump(5); }
    else if (k === '[') { s.loopA = s.position(); if (s.loopB != null && s.loopB <= s.loopA) s.loopB = null; s.showLoop(); }
    else if (k === ']') { const t = s.position(); if (s.loopA == null || s.loopA >= t) s.loopA = Math.max(0, t - 8); s.loopB = t; s.showLoop(); this.restartSlow(); }
  }

  async loadMap() {
    const s = this.songs; if (!s.song) { this.map = null; return; }
    const key = `${s.song.id}|${state.saPc}`;
    if (key === this.mapKey) return;
    this.mapKey = key; this.map = null;
    try {
      const r = await fetch(`/api/library/${s.song.id}/guitarmap?sa=${state.saPc}`);
      const j = await r.json();
      if (this.mapKey === key && r.ok) this.map = j;
    } catch { /* the bar works without parts and chords */ }
  }

  partAt(t) { const p = this.map && this.map.parts; return p ? p.find(x => t >= x.t && t < x.t + x.d) : null; }
  chordIdx(t) { const c = this.map && this.map.chords; return c ? c.findIndex(x => t >= x.t && t < x.t + x.d) : -1; }
  chordLabel(c) { return chordShort(c.root, c.q, state.saPc, state.names === 'western' ? 'western' : 'swara'); }

  tick() {
    const s = this.songs, open = this.open;
    this.root.classList.toggle('empty', !open);
    document.body.classList.toggle('has-song', open);
    if (open) this.loadMap(); else { this.map = null; this.mapKey = ''; }
    $('.tpp svg', this.root).innerHTML = s.playing ? PAUSE : PLAY;
    $('.tpp', this.root).setAttribute('aria-label', s.playing ? 'Pause' : 'Play');
    $('.ttrk', this.root).textContent = open ? (s.follow || '') : '';
    const pos = open ? s.position() : 0, dur = this.dur();
    $('.ttime', this.root).innerHTML = `<b>${mm(pos)}</b> / ${mm(dur)}`;
    const lp = s.loopA != null && s.loopB != null && s.loopB > s.loopA;
    const lb = $('.tloop', this.root); lb.classList.toggle('on', lp); lb.textContent = lp ? `loop ${mm(s.loopA)}–${mm(s.loopB)}` : 'loop off';
    const now = $('.tnow', this.root);
    if (!open) now.innerHTML = '<span>Open a song to learn from: pick it on the left, or Load a song…</span>';
    else if (!this.map) now.innerHTML = '<span>Finding the parts and chords…</span>';
    else {
      const p = this.partAt(pos), i = this.chordIdx(pos), c = this.map.chords[i], n = i >= 0 ? this.map.chords[i + 1] : this.map.chords.find(x => x.t > pos);
      now.innerHTML = `<b>${p ? 'Part ' + esc(p.letter) : ''}${c ? ' · ' + esc(this.chordLabel(c)) : ''}</b><span>${c ? `${esc(this.chordLabel(c))} is ${c.job}` : 'no chord here'}${n ? ` → ${esc(this.chordLabel(n))} in ${(n.t - pos < 2 ? Math.max(0, n.t - pos).toFixed(1) : (n.t - pos).toFixed(0))} s` : ''}</span>`;
    }
    this.draw(pos, dur);
  }

  draw(pos, dur) {
    const c = this.cv, r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
    if (!r.width) return;
    const W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d'), X = t => (dur ? t / dur : 0) * W, ph = H * 0.52;
    g.fillStyle = '#12121e'; g.fillRect(0, 0, W, H);
    if (!dur) return;
    const letters = {};
    for (const p of (this.map && this.map.parts) || []) {
      const col = PART[(letters[p.letter] ??= Object.keys(letters).length) % PART.length];
      g.fillStyle = col; g.fillRect(X(p.t) + d, 0, X(p.t + p.d) - X(p.t) - 2 * d, ph);
      if (X(p.t + p.d) - X(p.t) > 14 * d) { g.fillStyle = '#e6e6f0'; g.font = `600 ${11 * d}px system-ui`; g.textBaseline = 'middle'; g.fillText(p.letter, X(p.t) + 4 * d, ph / 2); }
    }
    g.globalAlpha = 0.85;
    for (const ch of (this.map && this.map.chords) || []) { g.fillStyle = JOBC[ch.job] || '#888'; g.fillRect(X(ch.t), ph + 3 * d, Math.max(d, X(ch.t + ch.d) - X(ch.t) - d), H - ph - 4 * d); }
    g.globalAlpha = 1;
    if (!this.map) { g.fillStyle = '#1c1c2c'; g.fillRect(0, ph * 0.4, W, ph * 0.4); }
    const s = this.songs;
    if (s.loopA != null && s.loopB != null && s.loopB > s.loopA) {
      g.fillStyle = 'rgba(255,217,138,0.2)'; g.fillRect(X(s.loopA), 0, X(s.loopB) - X(s.loopA), H);
      g.fillStyle = '#ffd98a'; g.fillRect(X(s.loopA), 0, 2 * d, H); g.fillRect(X(s.loopB) - 2 * d, 0, 2 * d, H);
    }
    g.fillStyle = 'rgba(7,7,13,0.45)'; g.fillRect(0, 0, X(pos), H);
    if (this.hoverT != null) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(X(this.hoverT), 0, d, H); }
    g.fillStyle = '#fff'; g.fillRect(X(pos) - d, 0, 2 * d, H); g.beginPath(); g.arc(X(pos), H / 2, 5 * d, 0, 7); g.fill();
  }

  wireSeek() {
    const c = this.cv, s = this.songs;
    const tAt = e => { const r = c.getBoundingClientRect(); return Math.max(0, Math.min(this.dur(), (e.clientX - r.left) / r.width * this.dur())); };
    c.addEventListener('pointerdown', e => {
      if (!this.open) return;
      c.setPointerCapture(e.pointerId);
      const t0 = tAt(e), loop = e.shiftKey, slow = !!s.slow;
      if (slow) s.pause();                       // a slowed clip restarts once, when you let go
      const go = t => { if (slow) s.offset = t; else s.seek(t); };
      if (!loop) go(t0);
      const mv = ev => { const t = tAt(ev); if (loop) { s.loopA = Math.min(t0, t); s.loopB = Math.max(t0, t); s.showLoop(); } else go(t); };
      const up = () => {
        c.removeEventListener('pointermove', mv); c.removeEventListener('pointerup', up);
        if (loop) { if (s.loopB - s.loopA < 0.5) { s.loopA = s.loopB = null; s.showLoop(); } else go(s.loopA); }
        if (slow) this.play();
      };
      c.addEventListener('pointermove', mv); c.addEventListener('pointerup', up);
    });
    c.addEventListener('pointermove', e => {
      if (!this.open) return;
      const t = this.hoverT = tAt(e), r = c.getBoundingClientRect(), p = this.partAt(t), ch = this.map ? this.map.chords[this.chordIdx(t)] : null;
      this.tip.classList.remove('hidden'); this.tip.style.left = `${e.clientX - r.left}px`;
      this.tip.innerHTML = `<b>${mm(t)}</b>${p ? ` · part ${esc(p.letter)}` : ''}${ch ? ` · ${esc(this.chordLabel(ch))} <span style="color:${JOBC[ch.job] || '#aaa'}">${ch.job}</span>` : ''}`;
    });
    c.addEventListener('pointerleave', () => { this.hoverT = null; this.tip.classList.add('hidden'); });
  }
}
