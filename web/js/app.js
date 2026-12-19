import { connectLive, reconnectLive, loadBands, subscribe, onError, stats } from './bus.js';
import { state, RAGAS, TAALS, WESTERN, setRaga, settingsChanged, onSettings } from './music.js';
import './notes.js';
import { Spectrogram } from './spectrogram.js';
import { RagaTrail } from './trail.js';
import { Overtones } from './overtones.js';
import { Mandala } from './mandala.js';
import { TrackView } from './track.js';
import { SongShape } from './shape3d.js';
import { RagaChooser } from './ragas.js';
import { RhythmSculpture } from './rhythm3d.js';
import { Guide } from './guide.js';
import { SongPanel } from './song.js';
import { initFeedback } from './feedback.js';
import { Tuner } from './tuner.js';
import { ChordView } from './chords.js';
import { PatternView } from './pattern.js';
import { Fretboard, TUNINGS } from './fretboard.js';
import { Practice } from './practice.js';
import { bindModePicker } from './chordflow.js';
import { initKnowledge } from './map/index.js';

const $ = id => document.getElementById(id);
const api = async (path, body) => {
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || r.statusText);
  return j;
};
const status = msg => ($('status').textContent = msg);
const CHECK = '<code>.\\.venv\\Scripts\\python.exe -m app.miccheck</code>';
const banner = html => { $('banner-text').innerHTML = html; $('banner').classList.remove('hidden'); };
const hideBanner = () => $('banner').classList.add('hidden');

// ---- settings, remembered in this browser only ----
const saved = JSON.parse(localStorage.getItem('ma-settings') || '{}');
Object.assign(state, { saPc: saved.saPc ?? 2, saOctave: saved.saOctave ?? 3, names: saved.names ?? 'swara', reference: saved.reference ?? 'pure', tolerance: saved.tolerance ?? 25 });
const persist = () => localStorage.setItem('ma-settings', JSON.stringify({ saPc: state.saPc, saOctave: state.saOctave, names: state.names, reference: state.reference, tolerance: state.tolerance, raga: state.raga, custom: [...state.allowed], device: $('device').value, wheelChords: $('chords-on').checked, wheelMode: wheelMode }));
let wheelMode = saved.wheelMode || 'live';

onError(msg => {
  const short = msg.split('\n').slice(0, 3).join(' ← ').replace(/http:\/\/127\.0\.0\.1:\d+\//g, '');
  banner(`Something broke in the page (the rest keeps running): <code>${short.replace(/</g, '&lt;')}</code><br>Please send me a screenshot of this.`);
});

async function init() {
  const st = await api('/api/status');
  document.querySelector('.brand').title = st.version;
  document.querySelector('.brand').insertAdjacentHTML('beforeend', ` <span class="muted small">${st.version}</span>`);
  await loadBands(48000);

  const spec = new Spectrogram($('spec'), $('spec-readout'), { live: $('spec-live'), take: $('spec-take'), all: $('spec-all'), clear: $('spec-clear'), scrub: $('spec-scrub'), info: $('spec-info') });
  spec.setRange(60, 5000);
  $('spec-mode').value = spec.mode;
  $('spec-mode').onchange = e => spec.setMode(e.target.value);
  const trail = new RagaTrail($('trail'), { swara: $('now-swara'), detail: $('now-detail'), needle: $('needle') });
  const ot = new Overtones($('ot'));
  const mandala = new Mandala($('mandala'), () => { $('raga').value = 'Custom'; persist(); });
  const sculpture = new RhythmSculpture($('rhythm3d'), $('rlegend'));
  const guide = new Guide($('guide-feed'), sculpture);
  const track = new TrackView({ ladder: $('track-ladder'), chords: $('track-prog'), counts: $('track-counts') });
  $('track-clear').onclick = () => track.clear();
  mandala.nowEl = $('wheel-now');
  mandala.histCanvas = $('wheel-hist');
  let shape = null;
  let practice = null;
  const chords = new ChordView($('chord'), c => { mandala.setChord(c); if (c && c.src === 'you') { track.addChord(c); shape && shape.addChord(c); practice && practice.flow.heard(c); } });
  const views = [spec, trail, ot];
  const chordsOn = saved.wheelChords ?? true;
  $('chords-on').checked = chordsOn;
  chords.setEnabled(chordsOn);
  $('chords-on').onchange = e => { chords.setEnabled(e.target.checked); persist(); };
  const syncWheelMode = () => {
    $('wheel-mode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === wheelMode));
    chords.mode = wheelMode; mandala.setMode(wheelMode);
  };
  $('wheel-mode').onclick = e => { if (!e.target.dataset.v) return; wheelMode = e.target.dataset.v; syncWheelMode(); persist(); };
  syncWheelMode();

  // ---- Sa, raga, names ----
  WESTERN.forEach((n, i) => $('sa').add(new Option(n, i)));
  $('sa').value = state.saPc;
  $('octave').value = state.saOctave;
  for (const name of [...Object.keys(RAGAS), 'Custom']) $('raga').add(new Option(name, name));
  if (saved.raga === 'Custom' && saved.custom) { state.raga = 'Custom'; state.allowed = new Set(saved.custom); }
  else setRaga(saved.raga && RAGAS[saved.raga] ? saved.raga : 'Yaman');
  $('raga').value = state.raga;
  $('sa').onchange = e => { state.saPc = +e.target.value; settingsChanged(); persist(); };
  $('octave').onchange = e => { state.saOctave = +e.target.value; settingsChanged(); persist(); };
  $('raga').onchange = e => { if (e.target.value !== 'Custom') setRaga(e.target.value); else { state.raga = 'Custom'; settingsChanged(); } persist(); };
  // raga chooser
  const chooser = new RagaChooser($('raga-chooser'), name => { setRaga(name); $('raga').value = name; persist(); });
  $('raga-open').onclick = () => { const h = $('ragas').classList.toggle('hidden'); if (!h) chooser.render(); };
  $('ragas-close').onclick = () => $('ragas').classList.add('hidden');
  const showRaga = () => { $('trail-raga').textContent = `${state.raga} · ${[...state.allowed].sort((a, b) => a - b).length} notes · green = play here, ✕ = off-limits`; };
  onSettings(showRaga); showRaga();
  const tr = $('trail-range');
  // raga map: fretboard (default) or the swara lanes
  const fret = new Fretboard($('fret'));
  for (const name of Object.keys(TUNINGS)) $('fret-tuning').add(new Option(name, name));
  $('fret-tuning').value = fret.tuning;
  $('fret-tuning').onchange = e => fret.setTuning(e.target.value);
  let trailKind = localStorage.getItem('trail.kind') || 'fret';
  const syncKind = () => {
    $('trail-kind').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === trailKind));
    $('fret').classList.toggle('hidden', trailKind !== 'fret'); $('fret-tuning').classList.toggle('hidden', trailKind !== 'fret');
    $('trail').classList.toggle('hidden', trailKind === 'fret'); $('trail-range').classList.toggle('hidden', trailKind === 'fret');
    $('trail-raga').classList.toggle('hidden', trailKind === 'fret');
    fret.dirty = true;
  };
  $('trail-kind').onclick = e => { if (!e.target.dataset.v) return; trailKind = e.target.dataset.v; localStorage.setItem('trail.kind', trailKind); syncKind(); window.dispatchEvent(new Event('resize')); };
  syncKind();
  const syncRange = () => tr.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === trail.view));
  tr.onclick = e => { if (!e.target.dataset.v) return; trail.setView(e.target.dataset.v); syncRange(); };
  syncRange();
  const seg = (id, key) => {
    const el = $(id);
    const sync = () => el.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === state[key]));
    el.onclick = e => { if (!e.target.dataset.v) return; state[key] = e.target.dataset.v; sync(); settingsChanged(); persist(); };
    sync();
  };
  seg('names', 'names');
  seg('reference', 'reference');
  $('tol').value = state.tolerance; $('tolv').textContent = state.tolerance + '¢';
  $('tol').oninput = e => { state.tolerance = +e.target.value; $('tolv').textContent = state.tolerance + '¢'; settingsChanged(); persist(); };
  $('range').onchange = e => { const [a, b] = e.target.value.split(',').map(Number); spec.setRange(a, b); };
  $('wheel-reset').onclick = () => mandala.reset();

  // find Sa from the last 30 s of your playing
  const pitchLog = [];
  subscribe(f => { if (f.src === 'you' && f.f0 > 0 && f.conf > 0.8) { pitchLog.push([performance.now(), f.f0, f.rms]); if (pitchLog.length > 3000) pitchLog.shift(); } });
  $('findsa').onclick = () => {
    const cut = performance.now() - 30000;
    const prof = new Array(12).fill(0);
    let n = 0;
    for (const [t, f, rms] of pitchLog) if (t > cut) { prof[((Math.round(69 + 12 * Math.log2(f / 440)) % 12) + 12) % 12] += Math.max(0.05, (rms + 60) / 40); n++; }
    if (n < 30) { status('Play for a bit longer, then press find Sa.'); return; }
    const score = prof.map((_, t) => prof[t] + 0.6 * prof[(t + 7) % 12] + 0.25 * prof[(t + 5) % 12]);
    state.saPc = score.indexOf(Math.max(...score));
    $('sa').value = state.saPc; settingsChanged(); persist();
    status(`Sa set to ${WESTERN[state.saPc]} from your last 30 seconds.`);
  };

  // ---- mic ----
  let listening = st.listening;
  $('banner-close').onclick = hideBanner;
  const devs = await api('/api/devices').catch(e => { banner(`${e.message}<br>Close the app's PowerShell window, then run ${CHECK} in the same folder and send the result.`); return { devices: [] }; });
  if (!devs.devices.length && $('banner').classList.contains('hidden')) banner(`No microphone found. Check Settings → Privacy &amp; security → Microphone → "Let desktop apps access your microphone", then restart the app.`);

  // input level meter and a watchdog for a silent or missing mic
  let lastFrame = 0, loudSeen = 0, startedAt = 0;
  const sec = { n: 0, peak: -240, gated: 0, pitched: 0 };
  subscribe(f => {
    if (f.src !== 'you') return;
    sec.n++; sec.peak = Math.max(sec.peak, f.rms); sec.gated += f.rms > +$('gate').value; sec.pitched += f.f0 > 0;
    lastFrame = performance.now();
    if (f.rms > -70) loudSeen = lastFrame;
    $('meter-fill').style.width = Math.max(0, Math.min(100, (f.rms + 80) / 70 * 100)) + '%';
  });
  // health: frames per second in the status line, and reconnect if frames stop arriving
  let lastCount = 0, lastBlocks = null, stalls = 0;
  setInterval(async () => {
    const fps = Math.round((stats.frames - lastCount) / 2); lastCount = stats.frames;
    if (!listening) return;
    let st2 = null;
    try { st2 = await api('/api/status'); } catch { }
    const blocks = st2 ? st2.blocks_in : null;
    const engineAlive = blocks != null && lastBlocks != null && blocks > lastBlocks;
    lastBlocks = blocks;
    if (st2 && st2.device != null && String(st2.device) !== $('device').value && [...$('device').options].some(o => o.value === String(st2.device))) { $('device').value = String(st2.device); persist(); }
    // signal check: every stage from mic channel to page, in one line
    const pct = v => (sec.n ? Math.round(100 * v / sec.n) : 0) + '%';
    const chans = st2 && st2.chan_db && st2.chan_db.length ? st2.chan_db.map((d, i) => (i === st2.chosen ? `[${Math.round(d)}]` : Math.round(d))).join(' ') : '–';
    $('status').innerHTML = `<b>signal</b> mic channels dB: ${chans} · mic ${st2 ? st2.blocks_per_s : '?'} blocks/s · page ${fps} frames/s, loudest ${sec.n ? Math.round(sec.peak) : '–'} dB, above gate ${pct(sec.gated)}, with pitch ${pct(sec.pitched)} · gate ${$('gate').value} dB${st2 && st2.mode ? ' · ' + st2.mode + ' mode' : ''}${st2 && st2.health && st2.health !== 'ok' ? ' · ' + st2.health : ''}${st2 && st2.errors ? ` · engine errors ${st2.errors}` : ''}`;
    sec.n = 0; sec.peak = -240; sec.gated = 0; sec.pitched = 0;
    if (fps === 0 && engineAlive && performance.now() - startedAt > 3000) {
      stalls++;
      reconnectLive();
      if (stalls >= 3) banner(`The engine hears audio but frames stopped reaching the page, even after reconnecting. Please send me a screenshot of the PowerShell window.`);
    } else if (fps > 0) stalls = 0;
  }, 2000);

  setInterval(() => {
    if (!listening) return;
    const now = performance.now();
    if (now - startedAt < 3000) return;
    if (now - lastFrame > 2500) banner(`Listening, but no sound is reaching the app from <b>${$('device').selectedOptions[0]?.text || 'the mic'}</b>. Try another entry in the mic list. If none work, stop the app and run ${CHECK}.`);
    else if (now - loudSeen > 8000) banner(`The mic is almost silent. Check that it isn't muted (Settings → System → Sound → Input, and any mic-mute key), that desktop apps may use it, or pick another entry in the mic list. ${CHECK} tests each one.`);
    else if (!$('banner').classList.contains('hidden') && /no sound|almost silent/.test($('banner-text').textContent)) hideBanner();
  }, 1000);
  $('device').add(new Option('default mic', ''));
  for (const d of devs.devices) $('device').add(new Option(`${d.id}: ${d.name} (${d.api})${d.default ? " · default" : ""}`, d.id));
  if (saved.device != null && [...$('device').options].some(o => o.value === String(saved.device))) $('device').value = saved.device;
  $('device').onchange = async () => { persist(); if (listening) { await stopListening(); await startListening(); } };
  $('gate').value = st.gate;
  $('gate').onchange = e => api('/api/gate', { db: +e.target.value });

  const setListenBtn = () => { $('listen').textContent = listening ? '■ Stop listening' : '▶ Start listening'; $('listen').classList.toggle('on', listening); };
  window.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.repeat || (e.target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(e.target.tagName))) return;
    if (document.body.classList.contains('fb-mode')) return;
    e.preventDefault(); $('listen').click();
  });
  async function startListening() {
    try {
      const dv = $('device').value;
      const r = await api('/api/listen/start', { device: dv === '' ? null : +dv });
      await loadBands(r.sr);
      listening = true;
      startedAt = performance.now(); loudSeen = startedAt; hideBanner();
      status(`Listening on ${r.device} at ${r.sr} Hz. Audio stays on this laptop.`);
    } catch (e) { banner(`${e.message}<br>Pick another entry in the mic list and press Start listening again. If none work, stop the app and run ${CHECK}.`); }
    setListenBtn();
  }
  async function stopListening() {
    await api('/api/listen/stop', {});
    listening = false; setListenBtn(); setRecording(false);
    spec.showLastTake();
    status('Stopped. The spectrogram now shows your whole take: wheel to zoom, drag to move, "live" to go back.');
  }
  $('listen').onclick = () => (listening ? stopListening() : startListening());
  setListenBtn();
  if (listening) { await loadBands(st.sr); }
  $('calibrate').onclick = async () => {
    status('Stay quiet for a moment…');
    try { const r = await api('/api/gate/calibrate', {}); $('gate').value = Math.round(r.gate); status(`Gate set to ${r.gate.toFixed(0)} dB, just above the room.`); }
    catch (e) { status(e.message); }
  };
  connectLive(s => s === 'closed' && status('Lost the engine. Is the server window still open?'));

  // ---- record: one quiet toggle, no prompts ----
  let recStart = null, recTimer = null;
  function setRecording(on, file) {
    $('record').classList.toggle('on', on);
    clearInterval(recTimer);
    if (on) {
      recStart = Date.now();
      recTimer = setInterval(() => { const s = Math.floor((Date.now() - recStart) / 1000); $('rectime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 500);
    } else {
      $('rectime').textContent = '';
      if (file) status(`Saved ${file} in the sessions folder.`);
    }
  }
  $('record').onclick = async () => {
    try {
      if ($('record').classList.contains('on')) { const r = await api('/api/record/stop', {}); setRecording(false, r.file); }
      else { if (!listening) await startListening(); await api('/api/record/start', {}); setRecording(true); }
    } catch (e) { status(e.message); }
  };

  // ---- freeze ----
  $('freeze').onclick = () => {
    const on = !$('freeze').classList.contains('on');
    $('freeze').classList.toggle('on', on);
    for (const v of views) v.frozen = on;
    trail.frozen = on;
  };

  // ---- rhythm controls ----
  for (const name of Object.keys(TAALS)) $('taal').add(new Option(name, name));
  $('taal').onchange = e => sculpture.setTaal(e.target.value);
  $('hold').onclick = () => { const on = !$('hold').classList.contains('on'); $('hold').classList.toggle('on', on); sculpture.hold(on); };
  $('sam').onclick = () => sculpture.markSam();
  $('rclear').onclick = () => sculpture.clear();
  const rsrc = $('rsrc');
  rsrc.onclick = e => { const v = e.target.dataset.v; if (!v) return; rsrc.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); sculpture.setSource(v); };
  const rview = $('rview');
  rview.onclick = e => { const v = e.target.dataset.v; if (!v) return; rview.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); sculpture.view(v); };
  $('guide-on').onchange = e => (guide.enabled = e.target.checked);

  // ---- songs ----
  $('songs-toggle').onclick = () => $('songs').classList.toggle('hidden');
  $('songs-close').onclick = () => $('songs').classList.add('hidden');
  const songPanel = new SongPanel($('song-panel'), {
    onActive: on => { chords.setSongActive(on); spec.showSong = on; ot.showSong = on; mandala.showSong = on; spec.dirty = true; shape && shape.songLoaded(); },
    onSuggestSa: pc => { state.saPc = pc; $('sa').value = pc; settingsChanged(); persist(); },
  });

  // ---- song shape (3D) and the cycle tower share one panel ----
  shape = new SongShape($('shape3d'), $('shape-legend'), songPanel, $('shape2d'), $('shape-layers'));
  const rkind = $('rkind');
  const setKind = v => {
    rkind.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    const cyc = v === 'cycle';
    $('shape3d').classList.toggle('hidden', v !== '3d'); $('shape2d').classList.toggle('hidden', v !== 'tracks');
    $('shape-layers').classList.toggle('hidden', cyc); $('shape-legend').classList.toggle('hidden', cyc);
    $('rhythm3d').classList.toggle('hidden', !cyc); $('rlegend').classList.toggle('hidden', !cyc);
    document.querySelector('.shape-ctl').classList.toggle('hidden', cyc); document.querySelector('.cycle-ctl').classList.toggle('hidden', !cyc);
    if (!cyc) shape.setView(v);
    window.dispatchEvent(new Event('resize'));
  };
  rkind.onclick = e => { if (e.target.dataset.v) setKind(e.target.dataset.v); };
  setKind(shape.view === '3d' ? '3d' : 'tracks');
  const ssrc = $('shape-src');
  ssrc.onclick = e => { const v = e.target.dataset.v; if (!v) return; ssrc.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); shape.setMode(v); };
  $('shape-fit').onclick = () => { shape.fit(); if (shape.flat) { const whole = shape.mode === 'song' && songPanel.song; shape.flat.start = whole ? 0 : null; shape.flat.win = whole ? songPanel.song.duration || 30 : 30; shape.flat.dirty = true; } };
  $('shape-clear').onclick = () => shape.clear();

  // ---- pattern analyser ----
  new PatternView($('pattern'), songPanel);

  // ---- every panel can grow to fill the window ----
  for (const p of document.querySelectorAll('main .panel')) {
    const b = document.createElement('button');
    b.className = 'btn small expand'; b.textContent = '⤢'; b.title = 'make this panel fill the window (Esc to go back)';
    b.onclick = () => { const on = !p.classList.contains('max'); document.querySelectorAll('.panel.max').forEach(x => x.classList.remove('max')); p.classList.toggle('max', on); document.body.classList.toggle('has-max', on); b.textContent = on ? '✕' : '⤢'; };
    p.querySelector('.panel-head').appendChild(b);
  }
  window.addEventListener('keydown', e => { if (e.key === 'Escape') { document.querySelectorAll('.panel.max').forEach(x => { x.classList.remove('max'); x.querySelector('.expand').textContent = '⤢'; }); document.body.classList.remove('has-max'); } });

  // ---- tuner and feedback ----
  new Tuner($('tuner-panel'));
  $('tuner-toggle').onclick = () => $('tuner').classList.toggle('hidden');
  $('tuner-close').onclick = () => $('tuner').classList.add('hidden');
  initFeedback();

  // ---- practice: a clickable neck and keyboard with questions ----
  practice = new Practice($('practice'));
  bindModePicker($('mode-pick'), practice.flow, $('raga'));
  // choosing a mode shows it: open Practice on chord flow
  $('mode-pick').addEventListener('change', () => { if (!practice.isOpen()) practice.open(true); if (practice.mode !== 'chords') practice.setMode('chords'); });
  $('practice-toggle').onclick = () => practice.open(!practice.isOpen());
  // ---- knowledge map: its own screen, and ◆ Map on every screen ----
  const km = initKnowledge({ songPanel });
  $('map-toggle').onclick = () => (km.map.isOpen() ? km.map.close() : km.map.open().catch(e => status('The map could not open: ' + e.message)));
  $('map-capture').onclick = () => km.capture.open();
  practice.flow.setKnowledge(km);

  if (!listening) status('Press Start listening, then play. The space bar marks sam; F D S or J K L tap low, ring and click.');
}

init().catch(e => status('Startup failed: ' + e.message));
