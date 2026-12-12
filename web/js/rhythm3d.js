// Rhythm sculpture. No click, no score: it finds the cycle in your own
// playing and wraps time around it. Each strike becomes a point on a ring,
// cycles stack into a tower, and strikes that land in the same place cycle
// after cycle join into glowing pillars. Other periodicities hidden in the
// groove orbit outside the tower as separate rings (layers / polyrhythm).
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { subscribe } from './bus.js';
import { TAALS, VOICES } from './music.js';
import { analysePeriods } from './periodicity.js';

const MAX_PTS = 3000;
const MAX_SEG = 6000;
const DY = 0.32;           // tower height per cycle
const RADII = [3.0, 4.2, 5.4];
const KEEP_CYCLES = 48;
const WINDOW_S = 30;

function disposeChildren(group) {
  group.traverse(o => {
    if (o === group) return;
    o.geometry?.dispose();
    o.material?.map?.dispose();
    o.material?.dispose();
  });
  group.clear();
}

export class RhythmSculpture {
  constructor(container, legend) {
    this.container = container;
    this.legend = legend;
    this.onsets = [];          // {t, voice, strength, src}
    this.source = 'you';       // 'you' | 'song' | 'both'
    this.taal = null;          // TAALS entry or null (discover)
    this.L = 0;                // cycle length (s)
    this.P = 0;                // pulse (s)
    this.held = false;
    this.t0 = null;            // sam anchor
    this.layers = [];          // [{period, presence}]
    this.offset = {};          // per-source clock offset to performance.now
    this.pending = 0;

    this.initScene();
    subscribe(f => this.onFrame(f));
    window.addEventListener('keydown', e => this.onKey(e));
    setInterval(() => this.analyse(), 300);
    const loop = () => { this.render(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  // ---------- input ----------
  now() { return performance.now() / 1000; }

  onFrame(f) {
    // map the source's own clock to wall time; the smallest offset is the least delayed
    const wall = this.now();
    const off = wall - f.t;
    const o = this.offset[f.src];
    if (o === undefined || off < o || Math.abs(off - o) > 1.0) this.offset[f.src] = off;
    else this.offset[f.src] = o + 0.0003;  // drift allowance
    if (f.onset) this.addOnset(f.onset.t + this.offset[f.src], f.onset.voice, f.onset.strength, f.src);
  }

  onKey(e) {
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    const map = { f: 0, j: 0, d: 1, k: 1, s: 2, l: 2 };
    if (k in map) { this.addOnset(this.now(), map[k], 0.8, 'you'); e.preventDefault(); }
    if (k === ' ') { this.markSam(); e.preventDefault(); }
  }

  markSam() {
    const last = this.onsets[this.onsets.length - 1];
    this.t0 = last && this.now() - last.t < 0.3 ? last.t : this.now();
    this.rebuild();
  }

  addOnset(t, voice, strength, src) {
    if (this.source !== 'both' && src !== this.source) return;
    const o = { t, voice, strength, src, glow: 0 };
    this.onsets.push(o);
    if (this.t0 == null) this.t0 = t;
    const cutoff = t - Math.max(WINDOW_S, this.L * KEEP_CYCLES);
    while (this.onsets.length && this.onsets[0].t < cutoff) this.onsets.shift();
    if (this.onsets.length > MAX_PTS) this.onsets.splice(0, this.onsets.length - MAX_PTS);
    if (this.L > 0) this.linkAndPlace(o, true);
  }

  setSource(s) { this.source = s; this.onsets = []; this.t0 = null; this.L = 0; this.rebuild(); }
  setTaal(name) { this.taal = TAALS[name] || null; this.held = false; this.analyse(true); }
  hold(on) { this.held = on; }
  clear() { this.onsets = []; this.t0 = null; this.L = 0; this.layers = []; this.rebuild(); }

  // ---------- finding cycles in the groove ----------
  analyse(force = false) {
    const r = analysePeriods(this.onsets, this.now(), WINDOW_S);
    if (!r) { this.updateLegend(); return; }
    if (r.pulse) this.P = this.P && Math.abs(r.pulse - this.P) / this.P < 0.1 ? this.P * 0.8 + r.pulse * 0.2 : r.pulse;
    const target = this.taal && this.P ? this.taal.matras * this.P : r.cycle;
    if (!this.held && target > 0) {
      if (!this.L || Math.abs(target - this.L) / this.L > 0.06) {
        // a new cycle length has to show up a few times in a row before the sculpture re-folds
        this.candidate = this.candidate && Math.abs(this.candidate.p - target) / target < 0.04 ? { p: target, n: this.candidate.n + 1 } : { p: target, n: 1 };
        if (!this.L || this.candidate.n >= 3 || force) { this.L = target; this.rebuild(); }
      } else this.L = this.L * 0.9 + target * 0.1;
    }
    const sig = ls => ls.map(l => l.period.toFixed(1)).join();
    if (sig(r.layers) !== sig(this.layers)) { this.layers = r.layers; this.updateLayers(); }
    else this.layers = r.layers;
    this.updateLegend();
  }

  // ---------- scene ----------
  initScene() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(devicePixelRatio);
    this.container.appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#05050b');
    this.scene.fog = new THREE.FogExp2('#05050b', 0.035);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
    this.camera.position.set(8.5, 7, 8.5);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.35;

    const sphere = new THREE.SphereGeometry(0.11, 12, 10);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.points = new THREE.InstancedMesh(sphere, mat, MAX_PTS);
    this.points.count = 0;
    this.points.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.points.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PTS * 3), 3);
    this.scene.add(this.points);

    const segGeo = new THREE.BufferGeometry();
    segGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_SEG * 6), 3).setUsage(THREE.DynamicDrawUsage));
    segGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_SEG * 6), 3).setUsage(THREE.DynamicDrawUsage));
    segGeo.setDrawRange(0, 0);
    this.pillars = new THREE.LineSegments(segGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.scene.add(this.pillars);
    this.segCount = 0;

    this.rings = new THREE.Group(); this.scene.add(this.rings);
    this.ticks = new THREE.Group(); this.scene.add(this.ticks);
    this.orbitGroup = new THREE.Group(); this.scene.add(this.orbitGroup);

    const hand = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(RADII[2] + 0.8, 0, 0)]);
    this.hand = new THREE.Line(hand, new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 }));
    this.scene.add(this.hand);

    new ResizeObserver(() => this.resize()).observe(this.container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || 300, h = this.container.clientHeight || 300;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  view(kind) {
    const top = this.topY();
    if (kind === 'top') { this.camera.position.set(0.01, top + 16, 0); this.controls.autoRotate = false; }
    else { this.camera.position.set(8.5, top + 5, 8.5); this.controls.autoRotate = true; }
    this.controls.target.set(0, top - 2, 0);
  }

  cyclePos(t) {
    const x = (t - this.t0) / this.L;
    const c = Math.floor(x);
    return { cycle: c, phase: x - c };
  }

  place(o) {
    const { cycle, phase } = this.cyclePos(o.t);
    const a = phase * Math.PI * 2;
    const r = RADII[o.voice] ?? RADII[1];
    o.cycle = cycle; o.phase = phase;
    o.pos = new THREE.Vector3(r * Math.sin(a), cycle * DY, -r * Math.cos(a));
  }

  linkAndPlace(o, incremental) {
    this.place(o);
    // same voice, about the same place, one cycle earlier -> a pillar
    const tol = 0.035;
    for (let i = this.onsets.length - 2; i >= 0; i--) {
      const p = this.onsets[i];
      if (p === o || p.cycle === undefined) continue;
      if (p.cycle < o.cycle - 1) break;
      if (p.cycle !== o.cycle - 1 || p.voice !== o.voice) continue;
      let d = Math.abs(p.phase - o.phase); d = Math.min(d, 1 - d);
      if (d < tol) {
        o.glow = Math.min(8, (p.glow || 0) + 1);
        p.linked = true;
        this.addSeg(p.pos, o.pos, o.voice, o.glow);
        break;
      }
    }
    if (incremental) this.writePoint(this.points.count++, o);
    this.points.instanceMatrix.needsUpdate = true;
    this.points.instanceColor.needsUpdate = true;
  }

  colorFor(o) {
    const c = new THREE.Color(o.src === 'song' ? '#6fb6ff' : VOICES[o.voice]?.color || '#fff');
    const k = 0.35 + 0.12 * Math.min(6, o.glow || 0) + 0.3 * o.strength;
    return c.multiplyScalar(Math.min(1.6, k));
  }

  writePoint(i, o) {
    if (i >= MAX_PTS) { this.rebuild(); return; }
    const s = 0.7 + o.strength * 0.9 + Math.min(6, o.glow || 0) * 0.15;
    const m = new THREE.Matrix4().compose(o.pos, new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    this.points.setMatrixAt(i, m);
    this.points.setColorAt(i, this.colorFor(o));
  }

  addSeg(a, b, voice, glow) {
    if (this.segCount >= MAX_SEG) return;
    const pos = this.pillars.geometry.attributes.position, col = this.pillars.geometry.attributes.color;
    const i = this.segCount++;
    pos.setXYZ(i * 2, a.x, a.y, a.z); pos.setXYZ(i * 2 + 1, b.x, b.y, b.z);
    const c = new THREE.Color(VOICES[voice]?.color || '#fff').multiplyScalar(0.3 + 0.12 * glow);
    col.setXYZ(i * 2, c.r, c.g, c.b); col.setXYZ(i * 2 + 1, c.r, c.g, c.b);
    pos.needsUpdate = true; col.needsUpdate = true;
    this.pillars.geometry.setDrawRange(0, this.segCount * 2);
  }

  rebuild() {
    this.points.count = 0;
    this.segCount = 0;
    this.pillars.geometry.setDrawRange(0, 0);
    for (const o of this.onsets) { o.glow = 0; o.cycle = undefined; }
    if (!(this.L > 0) || this.t0 == null) { this.points.instanceMatrix.needsUpdate = true; this.buildRings(); return; }
    for (const o of this.onsets) this.linkAndPlace(o, false);
    this.onsets.forEach((o, i) => this.writePoint(i, o));
    this.points.count = Math.min(this.onsets.length, MAX_PTS);
    this.points.instanceMatrix.needsUpdate = true;
    if (this.points.instanceColor) this.points.instanceColor.needsUpdate = true;
    this.buildRings();
  }

  buildRings() {
    disposeChildren(this.rings);
    disposeChildren(this.ticks);
    if (!(this.L > 0)) return;
    const top = this.cyclePos(this.now()).cycle;
    const lo = Math.max(top - KEEP_CYCLES, this.onsets.length ? this.cyclePos(this.onsets[0].t).cycle : top);
    for (let c = lo; c <= top + 1; c++) {
      const pts = [];
      for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; pts.push(new THREE.Vector3(RADII[2] * Math.sin(a), c * DY, -RADII[2] * Math.cos(a))); }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      this.rings.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#2a2a44', transparent: true, opacity: 0.5 })));
    }
    // matra marks on a floor disc that rides with the top of the tower
    const matras = this.taal ? this.taal.matras : (this.P ? Math.round(this.L / this.P) : 0);
    if (matras > 1 && matras <= 32) {
      const samIdx = new Set([0]);
      const vibhag = new Map();
      if (this.taal) { let acc = 0; this.taal.groups.forEach((g, i) => { vibhag.set(acc, this.taal.marks[i]); acc += g; }); }
      for (let m = 0; m < matras; m++) {
        const a = m / matras * Math.PI * 2;
        const strong = samIdx.has(m) || vibhag.has(m);
        const r0 = RADII[2] + 0.3, r1 = RADII[2] + (strong ? 1.1 : 0.6);
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(r0 * Math.sin(a), 0, -r0 * Math.cos(a)), new THREE.Vector3(r1 * Math.sin(a), 0, -r1 * Math.cos(a))]);
        const mark = vibhag.get(m);
        const color = m === 0 ? '#ffffff' : mark === '0' ? '#5c7cff' : strong ? '#c9c9ff' : '#555577';
        this.ticks.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color })));
        if (mark || m === 0) this.ticks.add(this.textSprite(mark || 'X', r1 + 0.5, a, color));
      }
    }
  }

  textSprite(text, r, a, color) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const x = c.getContext('2d'); x.fillStyle = color; x.font = 'bold 40px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 32, 34);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    s.position.set(r * Math.sin(a), 0, -r * Math.cos(a)); s.scale.set(0.7, 0.7, 0.7);
    return s;
  }

  updateLayers() {
    disposeChildren(this.orbitGroup);
    this.moons = [];
    this.layers.forEach((l, i) => {
      const R = 6.6 + i * 1.1;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.025 + 0.05 * l.presence, 6, 128),
        new THREE.MeshBasicMaterial({ color: ['#ffd166', '#ef476f', '#06d6a0'][i], transparent: true, opacity: 0.2 + 0.6 * l.presence }));
      ring.rotation.x = Math.PI / 2 + (i - 1) * 0.25;
      ring.rotation.y = (i - 1) * 0.3;
      const moon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshBasicMaterial({ color: ['#ffd166', '#ef476f', '#06d6a0'][i] }));
      ring.add(moon);
      this.orbitGroup.add(ring);
      this.moons.push({ moon, ring, R, period: l.period });
    });
  }

  topY() { return this.L > 0 && this.t0 != null ? this.cyclePos(this.now()).cycle * DY : 0; }

  render() {
    const now = this.now();
    if (this.L > 0 && this.t0 != null) {
      const { cycle, phase } = this.cyclePos(now);
      if (cycle !== this.lastCycle) { this.lastCycle = cycle; this.buildRings(); }
      const y = cycle * DY;
      this.ticks.position.y = y;
      this.hand.position.y = y;
      this.hand.rotation.y = -phase * Math.PI * 2 + Math.PI / 2;
      this.hand.visible = true;
      this.orbitGroup.position.y = y;
      this.controls.target.y += (y - 2 - this.controls.target.y) * 0.05;
      this.camera.position.y += (y + 5 - this.camera.position.y) * (this.controls.autoRotate ? 0.03 : 0);
      for (const m of this.moons || []) {
        const ph = ((now - this.t0) / m.period) % 1;
        const a = ph * Math.PI * 2;
        m.moon.position.set(m.R * Math.sin(a), m.R * Math.cos(a), 0);
      }
    } else this.hand.visible = false;
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  updateLegend() {
    if (!this.legend) return;
    const parts = [];
    if (this.L > 0) {
      const matras = this.taal ? this.taal.matras : (this.P ? Math.round(this.L / this.P) : null);
      parts.push(`<b>cycle</b> ${this.L.toFixed(2)} s${matras ? ` · ${matras} pulses` : ''}${this.held ? ' · held' : ''}`);
    } else parts.push('play, tap the table, say bols, or use the keys F D S / J K L');
    if (this.P) parts.push(`<b>pulse</b> ${this.P.toFixed(2)} s`);
    const cols = ['#ffd166', '#ef476f', '#06d6a0'];
    this.layers.forEach((l, i) => {
      const inP = l.k ? `${l.k}-pulse shape` : `cross-rhythm ${l.period.toFixed(2)} s`;
      parts.push(`<span style="color:${cols[i]}">● ${inP} across it (${l.period.toFixed(2)} s), presence ${(l.presence * 100).toFixed(0)}%</span>`);
    });
    this.legend.innerHTML = parts.join(' &nbsp; ');
  }
}
