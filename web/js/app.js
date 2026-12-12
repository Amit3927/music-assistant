import { connectLive, loadBands, subscribe } from './bus.js';
import { state, RAGAS, TAALS, WESTERN, setRaga, settingsChanged } from './music.js';
import './notes.js';
import { Spectrogram } from './spectrogram.js';
import { RagaTrail } from './trail.js';
import { Overtones } from './overtones.js';
import { Mandala } from './mandala.js';
import { RhythmSculpture } from './rhythm3d.js';
import { Guide } from './guide.js';
import { SongPanel } from './song.js';
import { ChordView } from './chords.js';

const $ = id => document.getElementById(id);
const api = async (path, body) => {
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || r.statusText);
  return j;
};
const status = msg => ($('status').textContent = msg);

// ---- settings, remembered in this browser only ----
const saved = JSON.parse(localStorage.getItem('ma-settings') || '{}');
Object.assign(state, { saPc: saved.saPc ?? 2, saOctave: saved.saOctave ?? 3, names: saved.names ?? 'swara', reference: saved.reference ?? 'pure', tolerance: saved.tolerance ?? 25 });
const persist = () => localStorage.setItem('ma-settings', JSON.stringify({ saPc: state.saPc, saOctave: state.saOctave, names: state.names, reference: state.reference, tolerance: state.tolerance, raga: state.raga, custom: [...state.allowed], device: $('device').value, chords: $('chords-on').checked }));

async function init() {
  const st = await api('/api/status');
  await loadBands(48000);

  const spec = new Spectrogram($('spec'), $('spec-readout'));
  spec.setRange(60, 5000);
  const trail = new RagaTrail($('trail'), { swara: $('now-swara'), detail: $('now-detail'), needle: $('needle') });
  const ot = new Overtones($('ot'));
  const mandala = new Mandala($('mandala'), () => { $('raga').value = 'Custom'; persist(); });
  const sculpture = new RhythmSculpture($('rhythm3d'), $('rlegend'));
  const guide = new Guide($('guide-feed'), sculpture);
  const chords = new ChordView($('chord'));
  const views = [spec, trail, ot];
  $('chords-on').checked = !!saved.chords;
  chords.setEnabled(!!saved.chords);
  $('chords-on').onchange = e => { chords.setEnabled(e.target.checked); persist(); };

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
  const devs = await api('/api/devices').catch(e => { status(e.message); return { devices: [] }; });
  $('device').add(new Option('default mic', ''));
  for (const d of devs.devices) $('device').add(new Option(`${d.name} (${d.api})`, d.id));
  if (saved.device != null && [...$('device').options].some(o => o.value === String(saved.device))) $('device').value = saved.device;
  $('device').onchange = async () => { persist(); if (listening) { await stopListening(); await startListening(); } };
  $('gate').value = st.gate;
  $('gate').onchange = e => api('/api/gate', { db: +e.target.value });

  const setListenBtn = () => { $('listen').textContent = listening ? 'Stop listening' : 'Start listening'; $('listen').classList.toggle('on', listening); };
  async function startListening() {
    try {
      const dv = $('device').value;
      const r = await api('/api/listen/start', { device: dv === '' ? null : +dv });
      await loadBands(r.sr);
      listening = true;
      status(`Listening on ${r.device} at ${r.sr} Hz. Audio stays on this laptop.`);
    } catch (e) { status(e.message); }
    setListenBtn();
  }
  async function stopListening() {
    await api('/api/listen/stop', {});
    listening = false; setListenBtn(); setRecording(false);
    status('Stopped.');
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
  new SongPanel($('song-panel'), {
    onActive: on => { chords.setSongActive(on); spec.showSong = on; ot.showSong = on; mandala.showSong = on; spec.dirty = true; },
    onSuggestSa: pc => { state.saPc = pc; $('sa').value = pc; settingsChanged(); persist(); },
  });

  if (!listening) status('Press Start listening, then play. The space bar marks sam; F D S or J K L tap low, ring and click.');
}

init().catch(e => status('Startup failed: ' + e.message));
