// Reference songs: load, split into stems on this laptop, play with a
// mixer, and feed the same views from the analysis as the song plays.
import { emit, animate } from './bus.js';
import { WESTERN } from './music.js';

const $ = (sel, el = document) => el.querySelector(sel);

export class SongPanel {
  constructor(root, hooks) {
    this.root = root;
    this.hooks = hooks;            // { onActive(bool), onSuggestSa(pc, from) }
    this.ctx = null;
    this.song = null;
    this.tracks = {};              // name -> { buffer, gain, mute, solo, vol, data }
    this.follow = 'mix';
    this.playing = false;
    this.offset = 0;
    this.startAt = 0;
    this.sources = [];
    this.loopA = null; this.loopB = null;
    this.lastIdx = -1;
    this.render();
    this.refresh();
    setInterval(() => this.refreshIfBusy(), 1500);
    animate(() => this.tick());
  }

  render() {
    this.root.innerHTML = `
      <div class="song-add">
        <label class="btn">Load a song…<input type="file" accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a" hidden></label>
        <label class="chk"><input type="checkbox" class="want-stems" checked> split into stems</label>
        <span class="stem-note muted"></span>
      </div>
      <div class="song-list"></div>
      <div class="player hidden">
        <div class="player-title"></div>
        <div class="player-row">
          <button class="btn play">▶</button>
          <input type="range" class="seek" min="0" max="1000" value="0">
          <span class="time muted">0:00</span>
        </div>
        <div class="player-row">
          <button class="btn small set-a">A</button><button class="btn small set-b">B</button><button class="btn small clear-ab">loop off</button>
          <span class="muted loop-info"></span>
        </div>
        <div class="player-row"><button class="btn small fix-stems" title="the split missed something? mark it on a picture of the sound and move it to the right stem">✂ fix the stems by hand</button><span class="muted small stem-set"></span></div>
        <div class="player-row">views follow <select class="follow"></select> <span class="sa-hint muted"></span></div>
        <div class="mixer"></div>
      </div>`;
    $('input[type=file]', this.root).addEventListener('change', e => this.upload(e.target.files[0]));
    $('.play', this.root).addEventListener('click', () => (this.playing ? this.pause() : this.play()));
    $('.seek', this.root).addEventListener('input', e => this.seek(e.target.value / 1000 * this.duration()));
    $('.set-a', this.root).addEventListener('click', () => { this.loopA = this.position(); this.showLoop(); });
    $('.set-b', this.root).addEventListener('click', () => { this.loopB = this.position(); this.showLoop(); });
    $('.clear-ab', this.root).addEventListener('click', () => { this.loopA = this.loopB = null; this.showLoop(); });
    $('.fix-stems', this.root).addEventListener('click', () => import('./isolate.js?v=22').then(m => m.openWorkbench(this)));
    $('.follow', this.root).addEventListener('change', e => { this.follow = e.target.value; this.lastIdx = -1; this.showSa(); });
  }

  async refresh() {
    let j;
    try {
      const r = await fetch('/api/library');
      j = await r.json();
    } catch {
      // the app may be busy or restarting; say so here instead of raising an error
      const note = $('.stem-note', this.root);
      if (note) note.textContent = 'The app is not answering. Check its PowerShell window, then reopen Songs.';
      return;
    }
    this.list = j.songs;
    const note = $('.stem-note', this.root);
    const chk = $('.want-stems', this.root);
    if (j.ffmpeg === false) note.textContent = 'MP3/M4A decoder missing: close the app, run .venv\\Scripts\\python.exe -m pip install -r requirements.txt, then start it again. WAV and FLAC work now.';
    if (!j.stems_available) {
      chk.checked = false; chk.disabled = true;
      note.textContent = 'Stems need the optional Demucs install (see README). Songs still load as a full mix.';
    }
    const el = $('.song-list', this.root);
    el.innerHTML = '';
    for (const s of this.list) {
      const row = document.createElement('div');
      row.className = 'song-row' + (this.song && this.song.id === s.id ? ' active' : '');
      const busy = s.state !== 'ready' && s.state !== 'error';
      row.innerHTML = `<span class="song-name"></span>
        <span class="song-state ${s.state}">${s.state === 'ready' ? (s.tracks.length > 1 ? s.tracks.length - 1 + ' stems' : 'mix') : s.state === 'error' ? 'error' : Math.round((s.progress || 0) * 100) + '%'}</span>
        <button class="btn small open" ${s.state !== 'ready' ? 'disabled' : ''}>open</button>
        <button class="btn small del" title="delete from this laptop">✕</button>
        ${busy || s.state === 'error' ? `<div class="song-msg muted"></div>` : ''}`;
      $('.song-name', row).textContent = s.title;
      if ($('.song-msg', row)) $('.song-msg', row).textContent = s.message || '';
      $('.open', row).addEventListener('click', () => this.open(s.id));
      $('.del', row).addEventListener('click', async () => {
        if (!confirm(`Delete "${s.title}" and its stems from this laptop?`)) return;
        if (this.song && this.song.id === s.id) this.close();
        await fetch(`/api/library/${s.id}`, { method: 'DELETE' });
        this.refresh();
      });
      el.appendChild(row);
    }
  }

  refreshIfBusy() {
    if (this.list && this.list.some(s => s.state !== 'ready' && s.state !== 'error')) this.refresh();
  }

  async upload(file) {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('want_stems', $('.want-stems', this.root).checked ? 'true' : 'false');
    await fetch('/api/library', { method: 'POST', body: fd });
    $('input[type=file]', this.root).value = '';
    this.refresh();
  }

  async open(id) {
    this.close();
    const meta = await (await fetch(`/api/library/${id}`)).json();
    this.song = meta;
    this.ctx = this.ctx || new AudioContext();
    $('.player', this.root).classList.remove('hidden');
    $('.player-title', this.root).textContent = `${meta.title} · loading…`;
    const names = meta.tracks;
    const stems = names.filter(n => n !== 'mix');
    for (const name of names) {
      const [audio, spec, ot, js, chroma] = await Promise.all([
        fetch(`/api/library/${id}/${name}.ogg`).then(r => r.arrayBuffer()),
        fetch(`/api/library/${id}/${name}.spec`).then(r => r.arrayBuffer()),
        fetch(`/api/library/${id}/${name}.ot`).then(r => r.arrayBuffer()),
        fetch(`/api/library/${id}/${name}.json`).then(r => r.json()),
        // songs analysed before chord support have no chroma file
        fetch(`/api/library/${id}/${name}.chroma`).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null),
      ]);
      const buffer = await this.ctx.decodeAudioData(audio);
      const onsetAt = new Map();
      const fps = meta.analysis.sr / meta.analysis.hop;
      for (const [t, v, s] of js.onsets) onsetAt.set(Math.round(t * fps), { t, voice: v, strength: s });
      const gain = this.ctx.createGain();
      gain.connect(this.ctx.destination);
      this.tracks[name] = {
        buffer, gain, vol: 1, solo: false,
        mute: stems.length ? name === 'mix' : false,
        data: { spec: new Uint8Array(spec), ot: new Uint8Array(ot), js, onsetAt, chroma: chroma ? new Uint8Array(chroma) : null },
      };
    }
    this.follow = this.clearest();
    const hasStems = stems.length > 0;
    $('.fix-stems', this.root).classList.toggle('hidden', !hasStems);
    $('.stem-set', this.root).textContent = hasStems ? (meta.stem_set === 'edit' ? 'playing your hand-fixed stems' : 'playing the machine split') : '';
    this.renderMixer();
    $('.player-title', this.root).textContent = meta.title;
    this.offset = 0; this.loopA = this.loopB = null; this.showLoop();
    this.showSa();
    this.hooks.onActive(true);
    this.refresh();
  }

  // the track whose pitch is easiest to follow: a full mix of a band rarely has one clear pitch
  clearest() {
    let best = 'mix', bestScore = -1;
    this.clarity = {};
    for (const [name, t] of Object.entries(this.tracks)) {
      if (name === 'drums') continue;
      const { conf, rms } = t.data.js;
      let loud = 0, clear = 0;
      for (let i = 0; i < conf.length; i++) if (rms[i] > -45) { loud++; if (conf[i] > 0.75) clear++; }
      const score = conf.length ? clear / conf.length : 0;   // share of the whole song with a clear pitch
      this.clarity[name] = score;
      if (score > bestScore) { bestScore = score; best = name; }
    }
    return best;
  }

  close() {
    this.pause();
    for (const t of Object.values(this.tracks)) t.gain.disconnect();
    this.tracks = {};
    this.song = null;
    $('.player', this.root).classList.add('hidden');
    this.hooks.onActive(false);
  }

  showSa() {
    const hint = $('.sa-hint', this.root);
    const pc = this.song?.sa?.[this.follow];
    hint.innerHTML = '';
    if (pc == null) return;
    hint.append(`Sa sounds like ${WESTERN[pc]} here `);
    const b = document.createElement('button');
    b.className = 'btn small'; b.textContent = 'use it';
    b.onclick = () => this.hooks.onSuggestSa(pc);
    hint.append(b);
  }

  renderMixer() {
    const mix = $('.mixer', this.root);
    mix.innerHTML = '';
    const follow = $('.follow', this.root);
    follow.innerHTML = '';
    for (const [name, t] of Object.entries(this.tracks)) {
      const row = document.createElement('div');
      row.className = 'mix-row';
      row.innerHTML = `<span class="mix-name">${name}</span>
        <button class="btn small m">mute</button><button class="btn small s">solo</button>
        <input type="range" min="0" max="150" value="100" class="vol">`;
      const upd = () => {
        $('.m', row).classList.toggle('on', t.mute);
        $('.s', row).classList.toggle('on', t.solo);
        this.applyGains();
      };
      $('.m', row).onclick = () => { t.mute = !t.mute; upd(); };
      $('.s', row).onclick = () => { t.solo = !t.solo; upd(); };
      $('.vol', row).oninput = e => { t.vol = e.target.value / 100; this.applyGains(); };
      upd();
      mix.appendChild(row);
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name + (this.clarity && this.clarity[name] != null ? ` (clear pitch ${Math.round(this.clarity[name] * 100)}% of the song)` : '');
      follow.appendChild(opt);
    }
    follow.value = this.follow;
  }

  applyGains() {
    const anySolo = Object.values(this.tracks).some(t => t.solo);
    for (const t of Object.values(this.tracks)) {
      const on = anySolo ? t.solo : !t.mute;
      t.gain.gain.value = on ? t.vol : 0;
    }
  }

  duration() {
    const t = Object.values(this.tracks)[0];
    return t ? t.buffer.duration : 0;
  }

  position() {
    if (this.slow) return this.slow.t0 + this.slow.audio.currentTime;
    if (!this.playing) return this.offset;
    return this.offset + (this.ctx.currentTime - this.startAt);
  }

  play() {
    if (!this.song || this.playing) return;
    this.ctx.resume();
    this.startAt = this.ctx.currentTime + 0.05;
    this.sources = [];
    for (const t of Object.values(this.tracks)) {
      const src = this.ctx.createBufferSource();
      src.buffer = t.buffer;
      src.connect(t.gain);
      src.start(this.startAt, Math.min(this.offset, t.buffer.duration - 0.01));
      this.sources.push(src);
    }
    this.playing = true;
    this.lastIdx = -1;
    $('.play', this.root).textContent = '❚❚';
  }

  pause() {
    if (this.slow) { this.offset = this.position(); this.stopSlow(); return; }
    if (!this.playing) return;
    this.offset = this.position();
    for (const s of this.sources) { try { s.stop(); } catch { } }
    this.sources = [];
    this.playing = false;
    $('.play', this.root).textContent = '▶';
  }

  // play t0..t1 slower without changing pitch, looping: the stems you hear
  // (mute, solo, volume) are mixed into one clip and the browser stretches it
  async playSlow(t0, t1, rate) {
    if (!this.song) return;
    this.pause(); this.stopSlow();
    const first = Object.values(this.tracks)[0];
    const sr = first.buffer.sampleRate;
    const a = Math.max(0, Math.floor(t0 * sr)), b = Math.min(first.buffer.length, Math.ceil(t1 * sr));
    if (b - a < sr * 0.2) return;
    const anySolo = Object.values(this.tracks).some(t => t.solo);
    const L = new Float32Array(b - a), R = new Float32Array(b - a);
    for (const t of Object.values(this.tracks)) {
      const on = anySolo ? t.solo : !t.mute;
      if (!on || !t.vol) continue;
      const cl = t.buffer.getChannelData(0), cr = t.buffer.numberOfChannels > 1 ? t.buffer.getChannelData(1) : cl;
      for (let i = 0; i < b - a; i++) { L[i] += cl[a + i] * t.vol; R[i] += cr[a + i] * t.vol; }
    }
    const url = URL.createObjectURL(wavBlob(L, R, sr));
    const audio = new Audio(url);
    audio.preservesPitch = true; audio.loop = true; audio.playbackRate = rate;
    this.slow = { audio, t0: a / sr, t1: b / sr, url, rate };
    this.playing = true; this.lastIdx = -1;
    $('.play', this.root).textContent = '❚❚';
    await audio.play().catch(() => {});
  }

  stopSlow() {
    if (!this.slow) return;
    this.slow.audio.pause();
    URL.revokeObjectURL(this.slow.url);
    this.slow = null;
    this.playing = false;
    $('.play', this.root).textContent = '▶';
  }

  seek(t) {
    const was = this.playing;
    this.pause();
    this.offset = Math.max(0, Math.min(t, this.duration() - 0.05));
    this.lastIdx = -1;
    if (was) this.play();
  }

  showLoop() {
    const f = x => (x == null ? '–' : fmt(x));
    $('.loop-info', this.root).textContent = this.loopA != null || this.loopB != null ? `loop ${f(this.loopA)} → ${f(this.loopB)}` : '';
  }

  tick() {
    if (!this.song || !this.playing) return;
    let pos = this.position();
    if (this.slow) { const idx0 = Math.floor(pos * this.song.analysis.sr / this.song.analysis.hop); if (idx0 < this.lastIdx) this.lastIdx = -1; }
    else if (this.loopA != null && this.loopB != null && this.loopB > this.loopA && pos >= this.loopB) { this.seek(this.loopA); return; }
    if (pos >= this.duration()) { this.pause(); this.offset = 0; return; }
    $('.seek', this.root).value = Math.round(pos / this.duration() * 1000);
    $('.time', this.root).textContent = `${fmt(pos)} / ${fmt(this.duration())}`;

    const tr = this.tracks[this.follow];
    if (!tr || pos < 0) return;
    const { sr, hop, bands } = this.song.analysis;
    const fps = sr / hop;
    const idx = Math.floor(pos * fps);
    let from = this.lastIdx < 0 || idx - this.lastIdx > 12 ? idx : this.lastIdx + 1;
    for (let i = from; i <= idx; i++) this.emitFrame(tr.data, i, bands, fps);
    this.lastIdx = idx;
  }

  emitFrame(d, i, bands, fps) {
    const { js } = d;
    if (i < 0 || i >= js.frames) return;
    const ot = [];
    for (let k = 0; k < 16; k++) {
      const a = d.ot[i * 32 + k];
      if (a > 0) {
        let c = d.ot[i * 32 + 16 + k]; if (c > 127) c -= 256;
        ot.push([k + 1, -100 + a / 255 * 100, c]);
      }
    }
    let chroma = null, bass = null;
    if (d.chroma) {
      const row = d.chroma.subarray(i * 13, i * 13 + 13);
      if (row.some((v, k) => k < 12 && v > 0)) { chroma = Array.from(row.subarray(0, 12), v => v / 255); bass = row[12] === 255 ? null : row[12]; }
    }
    emit({
      src: 'song',
      chroma, bass,
      t: i / fps,
      rms: js.rms[i],
      f0: js.f0[i],
      conf: js.conf[i],
      spec: d.spec.subarray(i * bands, (i + 1) * bands),
      ot,
      onset: d.onsetAt.get(i) || null,
    });
  }
}

function wavBlob(L, R, sr) {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  let peak = 1;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    v.setInt16(o, Math.round(L[i] / peak * 32767), true); v.setInt16(o + 2, Math.round(R[i] / peak * 32767), true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

function fmt(s) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}
