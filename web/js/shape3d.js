// Song shape. One fixed template for every piece of music, so shapes can be
// compared:  x = time (left to right), y = pitch on the swara lanes,
// z = layer (you, vocals, guitar, piano, bass, other, drums, mix, always in
// that order). Notes are blocks, chords ride on top in gold, beats are
// vertical lines on the floor with sam (start of the cycle) brighter, and
// lines across layers show layers sounding the same note (teal) or a fifth
// / fourth apart (gold) at the same moment.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { subscribe, animate } from './bus.js';
import { state, onSettings, centsFromSa, nearest, swaraCents, label } from './music.js';
import { analysePeriods } from './periodicity.js';
import { matchChord } from './chords.js';

export const LAYERS = ['you', 'vocals', 'guitar', 'piano', 'bass', 'other', 'drums', 'mix'];
const SX = 1.0;          // units per second
const SY = 0.32;         // units per semitone
const DZ = 2.8;          // units between layers
const LO = -1900, HI = 3100;   // cents from Sa shown (about mandra Pa to taar-taar Re)
const LIVE_S = 40;
const MAX_NOTES = 6000;

const zOf = name => -LAYERS.indexOf(name) * DZ;
const yOf = c => (c / 100) * SY;

// frames -> notes, the same rule for live playing and for songs
export function segmentNotes(frames, minDur = 0.1) {
  const out = [];
  let cur = null;
  const close = () => { if (cur && cur.t1 - cur.t0 >= minDur) out.push(cur); cur = null; };
  for (const f of frames) {
    if (f.f0 > 0 && f.conf > 0.75 && f.rms > -55) {
      const n = nearest(centsFromSa(f.f0));
      if (Math.abs(n.bend) > 45) { close(); continue; }
      if (cur && cur.idx === n.idx && cur.oct === n.octave && f.t - cur.t1 < 0.08) { cur.t1 = f.t; cur.loud = Math.max(cur.loud, f.rms); }
      else { close(); cur = { idx: n.idx, oct: n.octave, inRaga: n.inRaga, t0: f.t, t1: f.t, loud: f.rms }; }
    } else if (cur && f.t - cur.t1 > 0.08) close();
  }
  close();
  return out;
}

// beat grid from strikes, worked out in 20 s pieces so tempo can drift
export function beatGrid(onsets, t0, t1, piece = 20) {
  const beats = [];
  for (let a = t0; a < t1; a += piece) {
    const b = Math.min(t1, a + piece);
    const seg = onsets.filter(o => o.t >= a && o.t < b);
    const r = seg.length >= 6 ? analysePeriods(seg, b, Math.max(8, b - a), 8) : null;
    if (!r || !r.pulse) continue;
    const P = r.pulse;
    let sx = 0, sy = 0;
    for (const o of seg) { const w = 0.3 + o.strength; const ang = 2 * Math.PI * o.t / P; sx += w * Math.cos(ang); sy += w * Math.sin(ang); }
    const phase = (Math.atan2(sy, sx) / (2 * Math.PI)) * P;
    const k = r.cycle ? Math.max(1, Math.round(r.cycle / P)) : 0;
    // sam: the beat position in the cycle with the strongest strikes
    const acc = new Array(Math.max(1, k)).fill(0);
    const idx = t => Math.round((t - phase) / P);
    if (k) for (const o of seg) acc[((idx(o.t) % k) + k) % k] += o.strength;
    const samAt = k ? acc.indexOf(Math.max(...acc)) : -1;
    for (let i = Math.ceil((a - phase) / P); phase + i * P < b; i++) {
      beats.push({ t: phase + i * P, sam: k > 1 && ((i % k) + k) % k === samAt });
    }
  }
  return beats;
}

// chords along a track from its pitch-class energy
export function chordTrack(chromaRows, fps, win = 0.5) {
  const step = Math.max(1, Math.round(fps * win));
  const out = [];
  for (let i = 0; i + step <= chromaRows.length; i += step) {
    const avg = new Array(12).fill(0); let n = 0;
    const bass = [];
    for (let j = i; j < i + step; j++) { const r = chromaRows[j]; if (!r) continue; n++; for (let k = 0; k < 12; k++) avg[k] += r.c[k]; if (r.bass != null) bass.push(r.bass); }
    if (n < step / 2) continue;
    const m = matchChord(avg.map(v => v / n), bass.length ? bass.sort((a, b) => a - b)[bass.length >> 1] : null, 1)[0];
    if (!m || m.score < 0.62) continue;
    const t = i / fps;
    const last = out[out.length - 1];
    if (last && last.name === m.name && t - last.t1 <= win * 1.5) last.t1 = t + win;
    else out.push({ name: m.name + (m.slash ? '/' + m.slash : ''), pcs: m.pcs, root: m.root, t0: t, t1: t + win });
  }
  return out.filter(c => c.t1 - c.t0 >= 1);
}

const texCache = new Map();
function textSprite(text, color = '#cfcfe0', h = 0.9) {
  const key = text + '|' + color;
  let tex = texCache.get(key);
  if (!tex) { tex = makeTex(text, color); texCache.set(key, tex); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set(h * tex.userData.aspect, h, 1);
  s.center.set(0, 0.5);
  return s;
}
function makeTex(text, color) {
  const c = document.createElement('canvas');
  const x = c.getContext('2d');
  x.font = '600 44px system-ui';
  c.width = Math.ceil(x.measureText(text).width) + 16; c.height = 60;
  x.font = '600 44px system-ui'; x.fillStyle = color; x.textBaseline = 'middle';
  x.fillText(text, 8, 31);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.userData.aspect = c.width / c.height;
  return tex;
}

function dispose(group) {
  group.traverse(o => { if (o === group) return; o.geometry?.dispose(); o.material?.dispose(); });
  group.clear();
}

export class SongShape {
  constructor(container, legend, song) {
    this.el = container;
    this.legend = legend;
    this.song = song;               // the SongPanel, for its position and tracks
    this.mode = 'live';             // 'live' | 'song'
    this.live = { frames: [], onsets: [], chords: [] };
    this.overSong = { frames: [], onsets: [] };  // your playing placed on the song's clock
    this.songData = null;
    this.curChord = null;
    this.fitNext = true;
    this.initScene();
    subscribe(f => this.onFrame(f));
    onSettings(() => { this.songBuilt = null; this.songCache = null; this.dirty = true; });
    setInterval(() => this.tick(), 250);
    animate(() => this.render());
    this.showLegend();
  }

  initScene() {
    const r = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(devicePixelRatio);
    r.setClearColor(0x06060c);
    this.el.appendChild(r.domElement);
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x06060c, 60, 260);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const d = new THREE.DirectionalLight(0xffffff, 0.9); d.position.set(10, 30, 20); this.scene.add(d);
    this.frame = new THREE.Group(); this.scene.add(this.frame);
    this.content = new THREE.Group(); this.scene.add(this.content);
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.notes = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_NOTES);
    this.notes.count = 0;
    this.notes.frustumCulled = false;
    this.notes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.notes);
    this.playhead = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
    this.playhead.visible = false;
    this.scene.add(this.playhead);
    new ResizeObserver(() => this.resize()).observe(this.el);
    this.resize();
    this.fit();
  }

  resize() {
    const w = this.el.clientWidth || 10, h = this.el.clientHeight || 10;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setMode(m) { this.mode = m; this.songBuilt = null; this.dirty = true; this.fitNext = true; this.showLegend(); }
  clear() { this.live = { frames: [], onsets: [], chords: [] }; this.overSong = { frames: [], onsets: [] }; this.dirty = true; }
  songLoaded() { this.songData = null; this.songBuilt = null; this.songCache = null; this.overSong = { frames: [], onsets: [] }; if (this.mode === 'song') { this.dirty = true; this.fitNext = true; } this.showLegend(); }

  addChord(c) {
    if (!c) { this.curChord = null; return; }
    const t = this.lastT ?? 0;
    const prev = this.live.chords[this.live.chords.length - 1];
    if (prev && prev.t1 == null) prev.t1 = t;
    this.live.chords.push({ name: c.name + (c.slash ? '/' + c.slash : ''), pcs: c.pcs, root: c.root, t0: t, t1: null });
  }

  onFrame(f) {
    if (f.src !== 'you') return;
    this.lastT = f.t;
    const fr = { t: f.t, f0: f.f0, conf: f.conf, rms: f.rms };
    this.live.frames.push(fr);
    if (f.onset) this.live.onsets.push({ t: f.onset.t, strength: f.onset.strength, voice: f.onset.voice });
    const cut = f.t - LIVE_S - 5;
    while (this.live.frames.length && this.live.frames[0].t < cut) this.live.frames.shift();
    while (this.live.onsets.length && this.live.onsets[0].t < cut - 30) this.live.onsets.shift();
    while (this.live.chords.length > 1 && (this.live.chords[0].t1 ?? Infinity) < cut) this.live.chords.shift();
    // while a reference song plays, your playing also lands on the song's clock
    if (this.song && this.song.playing) {
      const ts = this.song.position();
      this.overSong.frames.push({ ...fr, t: ts });
      if (f.onset) this.overSong.onsets.push({ t: ts, strength: f.onset.strength });
      if (this.mode === 'song') this.dirty = true;
    }
    if (this.mode === 'live') this.dirty = true;
  }

  // ---------- data from a loaded reference song ----------
  songLayers() {
    const s = this.song;
    if (!s || !s.song || !Object.keys(s.tracks || {}).length) return null;
    if (this.songData) return this.songData;
    const fps = s.song.analysis.sr / s.song.analysis.hop;
    const layers = {};
    let dur = 0;
    for (const [name, tr] of Object.entries(s.tracks)) {
      const js = tr.data.js;
      const frames = js.f0.map((f0, i) => ({ t: i / fps, f0, conf: js.conf[i], rms: js.rms[i] }));
      dur = Math.max(dur, frames.length / fps);
      const onsets = js.onsets.map(([t, voice, strength]) => ({ t, voice, strength }));
      let chroma = null;
      if (tr.data.chroma) {
        chroma = [];
        const c = tr.data.chroma;
        for (let i = 0; i * 13 + 13 <= c.length; i++) {
          const row = c.subarray(i * 13, i * 13 + 13);
          chroma.push(row.some((v, k) => k < 12 && v > 0) ? { c: Array.from(row.subarray(0, 12), v => v / 255), bass: row[12] === 255 ? null : row[12] } : null);
        }
      }
      layers[LAYERS.includes(name) ? name : 'other'] = { frames, onsets, chroma };
    }
    this.songData = { layers, fps, dur, stems: Object.keys(layers).some(n => n !== 'mix') };
    return this.songData;
  }

  // ---------- build the shape ----------
  tick() {
    if (!this.dirty || !this.el.offsetParent) return;
    const now = performance.now();
    if (this.mode === 'song' && this.songBuilt && now - (this.builtAt || 0) < 1500) return;
    this.builtAt = now;
    this.dirty = false;
    try { this.build(); } catch (e) { console.error(e); }
  }

  build() {
    let layers = {}, t0, t1, chords = [], beats = [];
    if (this.mode === 'live') {
      const now = this.lastT ?? 0;
      t0 = now - LIVE_S; t1 = now;
      layers.you = { notes: segmentNotes(this.live.frames), onsets: this.live.onsets.filter(o => o.t > t0) };
      chords = this.live.chords.map(c => ({ ...c, t1: c.t1 ?? now })).filter(c => c.t1 > t0);
      beats = beatGrid(this.live.onsets, now - 30, now, 30).filter(b => b.t > t0);
      this.origin = now;   // x = t - origin, so now sits at x = 0
    } else {
      const sd = this.songLayers();
      this.origin = 0;
      if (!sd) { this.clearContent('Open a song in Songs, then choose "reference song" here.'); return; }
      if (!this.songCache || this.songCache.sd !== sd) {
        const L2 = {};
        for (const [name, L] of Object.entries(sd.layers)) {
          if (name === 'mix' && sd.stems) { L2.mix = { notes: [], onsets: [] }; continue; }
          L2[name] = { notes: name === 'drums' ? [] : segmentNotes(L.frames, 0.12), onsets: L.onsets };
        }
        const harm = sd.layers.mix?.chroma || Object.values(sd.layers).find(l => l.chroma)?.chroma;
        const beatSrc = sd.layers.drums?.onsets?.length > 20 ? sd.layers.drums.onsets : (sd.layers.mix || Object.values(sd.layers)[0]).onsets;
        this.songCache = { sd, layers: L2, chords: harm ? chordTrack(harm, sd.fps) : [], beats: beatGrid(beatSrc, 0, sd.dur) };
      }
      t0 = 0; t1 = sd.dur;
      layers = { ...this.songCache.layers, you: { notes: segmentNotes(this.overSong.frames), onsets: this.overSong.onsets } };
      chords = this.songCache.chords; beats = this.songCache.beats;
      this.songBuilt = true;
    }
    this.draw(layers, t0, t1, chords, beats);
    if (this.fitNext) { this.fitNext = false; this.fit(); }
  }

  clearContent(msg) {
    dispose(this.content); dispose(this.frame);
    this.notes.count = 0; this.notes.instanceMatrix.needsUpdate = true;
    if (msg) { const s = textSprite(msg, '#8a8aa6', 1.2); s.position.set(-20, 4, 0); this.content.add(s); }
  }

  x(t) { return (t - this.origin) * SX; }

  // pitch span that fits the notes (at least an octave and a fifth), eased so it doesn't jump
  pitchRange(layers) {
    const cs = [];
    for (const L of Object.values(layers)) for (const n of L.notes) cs.push(n.oct * 1200 + swaraCents(n.idx));
    let lo = -300, hi = 1500;
    if (cs.length > 3) {
      cs.sort((a, b) => a - b);
      lo = cs[Math.floor(cs.length * 0.02)] - 250; hi = cs[Math.ceil(cs.length * 0.98) - 1] + 250;
      if (hi - lo < 1900) { const m = (hi + lo) / 2; lo = m - 950; hi = m + 950; }
    }
    lo = Math.max(LO, lo); hi = Math.min(HI, hi);
    if (this.mode === 'live' && this.lo != null) { lo = this.lo + (lo - this.lo) * 0.3; hi = this.hi + (hi - this.hi) * 0.3; }
    this.lo = lo; this.hi = hi;
    this.floor = yOf(lo) - 0.8; this.top = yOf(hi) + 0.8;
  }

  draw(layers, t0, t1, chords, beats) {
    this.clearContent();
    this.pitchRange(layers);
    const FLOOR = this.floor, TOP = this.top, LO = this.lo, HI = this.hi;
    const x0 = this.x(t0), x1 = this.x(t1);
    const used = LAYERS.filter(n => layers[n] && (layers[n].notes.length || layers[n].onsets.length || n === 'you'));
    const zFront = 0, zBack = zOf(LAYERS[LAYERS.length - 1]);

    // ---- frame: layer floors, names, swara lanes on the back wall ----
    const lines = [], lineCols = [];
    const seg = (a, b, col) => { lines.push(...a, ...b); lineCols.push(...col, ...col); };
    for (const name of LAYERS) {
      const z = zOf(name), on = used.includes(name);
      seg([x0, FLOOR, z], [x1, FLOOR, z], on ? [0.35, 0.35, 0.5] : [0.13, 0.13, 0.18]);
      const s = textSprite(name, on ? '#e0e0f0' : '#4a4a60', 0.9);
      s.position.set(x0 - 0.5, FLOOR + 0.2, z); s.center.set(1, 0.5);
      this.frame.add(s);
    }
    for (let c = Math.ceil(LO / 1200) * 1200 - 1200; c <= HI; c += 1200) {
      for (let i = 0; i < 12; i++) {
        const cc = c + swaraCents(i);
        if (cc < LO || cc > HI) continue;
        const inside = state.allowed.has(i);
        const col = i === 0 ? [0.75, 0.75, 0.8] : inside ? [0.15, 0.45, 0.42] : [0.28, 0.1, 0.13];
        const y = yOf(cc);
        seg([x0, y, zBack - 1], [x1, y, zBack - 1], col);
        // Sa also runs along the left side, so the octaves read in depth
        if (i === 0) seg([x0, y, zBack - 1], [x0, y, zFront + 1], [0.4, 0.4, 0.45]);
        if (i === 0 || inside) {
          const s = textSprite(label(i, Math.round(c / 1200)), i === 0 ? '#ffffff' : '#7fe3d8', 0.55);
          s.position.set(x1 + 0.4, y, zBack - 1); this.frame.add(s);
        }
      }
    }
    // beats: across all layers on the floor; sam taller and brighter
    for (const b of beats) {
      const x = this.x(b.t);
      if (x < x0 || x > x1) continue;
      seg([x, FLOOR, zFront + 0.8], [x, FLOOR, zBack - 0.8], b.sam ? [0.9, 0.7, 0.3] : [0.25, 0.25, 0.35]);
      if (b.sam) seg([x, FLOOR, zBack - 1], [x, TOP, zBack - 1], [0.45, 0.35, 0.15]);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(lineCols, 3));
    this.frame.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })));

    // ---- notes ----
    const m = new THREE.Matrix4(), col = new THREE.Color();
    let k = 0;
    const all = [];
    for (const name of used) {
      const z = zOf(name);
      for (const n of layers[name].notes) {
        if (k >= MAX_NOTES) break;
        if (n.t1 < t0 || n.t0 > t1) continue;
        const cc = n.oct * 1200 + swaraCents(n.idx);
        if (cc < LO || cc > HI) continue;
        const w = Math.max(0.08, (n.t1 - n.t0) * SX);
        m.makeScale(w, 0.26, 1.8);
        m.setPosition(this.x((n.t0 + n.t1) / 2), yOf(cc), z);
        this.notes.setMatrixAt(k, m);
        const a = Math.max(0.35, Math.min(1, (n.loud + 60) / 45));
        if (n.idx === 0) col.setRGB(a, a, a);
        else if (n.inRaga) col.setRGB(0.28 * a, 0.82 * a, 0.76 * a);
        else col.setRGB(1 * a, 0.3 * a, 0.39 * a);
        this.notes.setColorAt(k, col);
        all.push({ name, z, y: yOf(cc), t0: n.t0, t1: n.t1, pc: (n.idx + 120) % 12, idx: n.idx });
        k++;
      }
      // strikes: short posts on the layer's floor
      const posts = [], pc2 = [];
      for (const o of layers[name].onsets) {
        if (o.t < t0 || o.t > t1) continue;
        const x = this.x(o.t), h = 0.3 + 2.2 * Math.min(1, o.strength);
        posts.push(x, FLOOR, z, x, FLOOR + h, z);
        const c = name === 'drums' ? [1, 0.6, 0.25] : [0.6, 0.6, 0.75];
        pc2.push(...c, ...c);
      }
      if (posts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(posts, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(pc2, 3));
        this.content.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
      }
    }
    this.notes.count = k;
    this.notes.instanceMatrix.needsUpdate = true;
    if (this.notes.instanceColor) this.notes.instanceColor.needsUpdate = true;

    // ---- links between layers sounding together ----
    const links = [], linkCols = [];
    if (used.length > 1) {
      const byLayer = {};
      for (const n of all) (byLayer[n.name] ||= []).push(n);
      const names = Object.keys(byLayer);
      for (let t = t0; t <= t1; t += 0.5) {
        const now = names.map(nm => byLayer[nm].find(n => n.t0 <= t && n.t1 >= t)).filter(Boolean);
        for (let a = 0; a < now.length; a++) for (let b = a + 1; b < now.length; b++) {
          const iv = ((now[a].idx - now[b].idx) % 12 + 12) % 12;
          const c = iv === 0 ? [0.3, 0.85, 0.78] : iv === 7 || iv === 5 ? [0.85, 0.65, 0.25] : null;
          if (!c) continue;
          links.push(this.x(t), now[a].y, now[a].z, this.x(t), now[b].y, now[b].z);
          linkCols.push(...c, ...c);
        }
        if (links.length > 60000) break;
      }
    }
    if (links.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(links, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(linkCols, 3));
      this.content.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45 })));
    }

    // ---- chords: a gold band on top, named where each one starts ----
    for (const c of chords) {
      const a = Math.max(this.x(c.t0), x0), b = Math.min(this.x(c.t1), x1);
      if (b <= a) continue;
      // each root gets its own colour, in circle-of-fifths order, so chord changes stand out
      const hue = ((c.root * 7) % 12) / 12;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.1, b - a - 0.08), 0.5, 1.4),
        new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(hue, 0.65, 0.55), transparent: true, opacity: 0.75 }));
      bar.position.set((a + b) / 2, TOP + 0.4, zFront + 1.4);
      this.content.add(bar);
      if (b - a > 0.6) { const s = textSprite(c.name, '#ffd98a', 1.0); s.position.set(a + 0.05, TOP + 1.2, zFront + 1.4); this.content.add(s); }
    }
    this.span = [x0, x1];
  }

  fit() {
    const [x0, x1] = this.span || [-LIVE_S, 0];
    const FLOOR = this.floor ?? -2, TOP = this.top ?? 6;
    const cx = (x0 + x1) / 2, w = Math.max(20, x1 - x0);
    const yMid = (FLOOR + TOP) / 2, zMid = zOf(LAYERS[LAYERS.length - 1]) / 2;
    const depth = DZ * (LAYERS.length - 1), height = TOP - FLOOR;
    const dist = Math.min(220, Math.max(w * 0.62 + 10, depth * 1.5, height * 1.8));
    this.camera.position.set(cx - w * 0.1, yMid + dist * 0.35, zMid + dist * 0.8);
    this.controls.target.set(cx, yMid - 1, zMid);
    this.controls.update();
  }

  showLegend() {
    if (!this.legend) return;
    const s = this.song && this.song.song;
    this.legend.innerHTML = `<b>time</b> runs left → right · <b>height</b> = swara (white Sa, teal in the raga, red outside) · <b>depth</b> = layers in fixed order: ${LAYERS.join(', ')} · <b>coloured bar</b> on top = chords (one colour per root) · floor posts = strikes, floor lines = beats, gold = sam · lines between layers = same note (teal) or a fifth/fourth apart (gold)${this.mode === 'song' ? (s ? ` · song: ${s.title}` : ' · open a song in Songs') : ' · last 40 s'} · drag to turn, wheel to zoom, right-drag to move`;
  }

  render() {
    if (!this.el.offsetParent) return;
    const FLOOR = this.floor ?? -2, TOP = this.top ?? 6;
    if (this.mode === 'song' && this.song && this.song.song && this.span) {
      const x = this.x(this.song.position());
      this.playhead.visible = true;
      const zb = zOf(LAYERS[LAYERS.length - 1]);
      this.playhead.scale.set(1, TOP - FLOOR + 2, 1);
      this.playhead.rotation.y = Math.PI / 2;
      this.playhead.scale.set(-zb + 4, TOP - FLOOR + 2, 1);
      this.playhead.position.set(x, (TOP + FLOOR) / 2, zb / 2);
      // follow the playhead while playing, keeping your viewing angle
      if (this.song.playing) {
        const dx = x - (this._lastPh ?? x);
        this.camera.position.x += dx; this.controls.target.x += dx;
      }
      this._lastPh = x;
    } else this.playhead.visible = false;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
