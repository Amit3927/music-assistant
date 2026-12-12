// Pattern analyser in 3D.
//
//  tunnel  every cycle is a ring and the rings run into depth, one after the
//          other. Around each ring are the matras, sam at the top, going
//          clockwise. Every kit piece has its own fixed radius (gong and kick
//          inside, cymbals outside), then each pitched layer in its own band,
//          with the height inside the band following the pitch. A Tool groove
//          that repeats makes a straight tube; a fill or a new layer shows as a
//          ring that breaks the tube.
//  kit     the kit seen from the stool. Each piece lights up when it's struck
//          and glows for as long as it rings. Round it on the floor, the
//          current cycle as a clock: matras round the rim, its hits as beads.
import * as THREE from '../vendor/three.module.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { LANE_COLORS, LAYER_COLORS } from './pattern-model.js';

const DZ = 3.2;                 // depth between cycles
const LANE_R0 = 2.2, LANE_DR = 0.55;
const MAX_BEADS = 20000;

const texCache = new Map();
function sprite(text, color = '#cfcfe0', h = 0.7) {
  const key = text + '|' + color;
  let tex = texCache.get(key);
  if (!tex) {
    const c = document.createElement('canvas');
    const x = c.getContext('2d');
    x.font = '600 44px system-ui';
    c.width = Math.ceil(x.measureText(text).width) + 16; c.height = 60;
    x.font = '600 44px system-ui'; x.fillStyle = color; x.textBaseline = 'middle';
    x.fillText(text, 8, 31);
    tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.aspect = c.width / c.height;
    texCache.set(key, tex);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
  s.renderOrder = 10;
  s.scale.set(h * tex.userData.aspect, h, 1);
  s.center.set(0.5, 0.5);
  return s;
}

function dispose(group) {
  group.traverse(o => { if (o === group) return; o.geometry?.dispose(); o.material?.dispose(); });
  group.clear();
}

// where each piece sits, seen from the stool (x right, y up, z towards you)
const KIT = {
  kick: { p: [0, 1.1, -1.2], kind: 'drum', r: 1.1, h: 1.2, rot: [Math.PI / 2, 0, 0] },
  snare: { p: [-1.9, 1.9, 0.6], kind: 'drum', r: 0.65, h: 0.35, rot: [0.25, 0, 0] },
  tom_hi: { p: [-0.75, 3.1, -1.4], kind: 'drum', r: 0.5, h: 0.5, rot: [0.6, 0, 0.2] },
  tom_lo: { p: [0.75, 3.1, -1.4], kind: 'drum', r: 0.6, h: 0.55, rot: [0.6, 0, -0.2] },
  floor: { p: [2.3, 1.6, 0.4], kind: 'drum', r: 0.8, h: 0.9, rot: [0.15, 0, 0] },
  hihat: { p: [-3.1, 2.6, 0.2], kind: 'cym', r: 0.6, rot: [0.15, 0, 0] },
  crash: { p: [-2.2, 4.6, -1.8], kind: 'cym', r: 1.0, rot: [0.6, 0, 0.3] },
  china: { p: [3.4, 4.4, -1.4], kind: 'cym', r: 1.0, rot: [0.6, 0, -0.4] },
  ride: { p: [3.4, 3.0, 0.2], kind: 'cym', r: 1.2, rot: [0.3, 0, -0.2] },
  bell: { p: [0, 4.6, -2.4], kind: 'bell', r: 0.35, h: 0.7, rot: [0, 0, 0] },
  pad: { p: [-3.3, 1.4, 1.6], kind: 'pad', r: 0.6, rot: [-0.9, 0, 0] },
  gong: { p: [0, 4.2, -5.2], kind: 'cym', r: 2.4, rot: [Math.PI / 2 - 0.1, 0, 0] },
};

export class Pattern3D {
  constructor(el, view) {
    this.el = el;
    this.view = view;            // the PatternView, for marks and picking
    this.mode = 'tunnel';
    const r = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(devicePixelRatio);
    r.setClearColor(0x06060c);
    el.appendChild(r.domElement);
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x06060c, 40, 150);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
    const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(8, 20, 16); this.scene.add(d);
    this.tunnel = new THREE.Group(); this.scene.add(this.tunnel);
    this.kit = new THREE.Group(); this.scene.add(this.kit);
    this.beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX_BEADS);
    this.beads.count = 0; this.beads.frustumCulled = false;
    this.tunnel.add(this.beads);
    this.ph = new THREE.Group(); this.scene.add(this.ph);
    this.buildKit();
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.home();
    // click a bead: show it, and go to its cycle
    const ray = new THREE.Raycaster();
    let down = null;
    r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
      const b = r.domElement.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1), this.camera);
      const objs = this.mode === 'tunnel' ? [this.beads] : [this.clockBeads];
      const hit = ray.intersectObjects(objs.filter(Boolean))[0];
      const ref = hit && hit.instanceId != null && (this.mode === 'tunnel' ? this.beadRefs : this.clockRefs)?.[hit.instanceId];
      if (ref) this.view.pick3d(ref);
    });
  }

  resize() {
    const w = this.el.clientWidth || 10, h = this.el.clientHeight || 10;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setMode(mode) {
    this.mode = mode;
    this.tunnel.visible = mode === 'tunnel';
    this.kit.visible = mode === 'kit';
    this.home();
  }

  home() {
    if (this.mode === 'kit') { this.camera.position.set(0, 10, 17); this.controls.target.set(0, 2.2, -1.5); }
    else {
      // from outside and a little ahead, so the rings read as a tube running away
      const z = -(this.selC || 0) * DZ, o = this.outer || 14;
      this.camera.position.set(o * 2.3, o * 0.9, z + o * 0.6); this.controls.target.set(0, 0, z - 3 * DZ);
    }
    this.camZ = this.mode === 'tunnel' ? -(this.selC || 0) * DZ : 0;
    this.controls.update();
  }

  // ---- the tunnel ----
  laneR(i, n) { return LANE_R0 + (n - 1 - i) * LANE_DR; }

  setModel(m) {
    this.m = m;
    dispose(this.tunnelStatic || (this.tunnelStatic = new THREE.Group()));
    this.tunnel.add(this.tunnelStatic);
    this.beads.count = 0;
    this.beadRefs = [];
    if (!m) return;
    const { L, cycles } = m.grid;
    const nL = m.lanes.length;
    const outerKit = this.laneR(0, nL);
    const bands = m.pitched.map((p, j) => ({ p, r0: outerKit + 1.2 + j * 2.4, r1: outerKit + 1.2 + j * 2.4 + 1.8 }));
    this.outer = bands.length ? bands[bands.length - 1].r1 : outerKit;
    const ang = mm => Math.PI / 2 - 2 * Math.PI * mm / L;
    const pos = (r, w) => new THREE.Vector3(r * Math.cos(ang(w.m)), r * Math.sin(ang(w.m)), -w.c * DZ);
    this.ang = ang;
    const G = this.tunnelStatic;

    // beads for every hit
    const mat = new THREE.Matrix4(), col = new THREE.Color();
    const li = Object.fromEntries(m.lanes.map((l, i) => [l, i]));
    let k = 0;
    for (const h of m.hits) {
      if (k >= MAX_BEADS) break;
      const w = m.grid.where(h.t);
      if (w.c < 0 || w.c >= cycles.length) continue;
      const p = pos(this.laneR(li[h.lane] ?? 0, nL), w);
      const s = 0.09 + 0.2 * h.s;
      mat.makeScale(s, s, s).setPosition(p);
      this.beads.setMatrixAt(k, mat);
      this.beads.setColorAt(k, col.set(LANE_COLORS[h.lane] || '#fff'));
      this.beadRefs[k] = { hit: h, c: w.c, color: LANE_COLORS[h.lane] || '#fff' };
      k++;
    }
    this.beads.count = k;
    this.beads.instanceMatrix.needsUpdate = true;
    if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true;

    // notes: an arc for each, its radius in the layer's band following pitch
    const verts = [], cols = [];
    for (const b of bands) {
      const list = m.notes[b.p] || [];
      if (!list.length) continue;
      const mids = list.map(n => n.midi).sort((a, c) => a - c);
      const lo = mids[Math.floor(mids.length * 0.02)], hi = Math.max(lo + 6, mids[Math.floor(mids.length * 0.98)]);
      const c3 = new THREE.Color(LAYER_COLORS[b.p] || '#ccc');
      for (const n of list) {
        const r = b.r0 + Math.max(0, Math.min(1, (n.midi - lo) / (hi - lo))) * (b.r1 - b.r0);
        const steps = Math.max(2, Math.ceil(n.dur / 0.06));
        let prev = null;
        for (let s = 0; s <= steps; s++) {
          const w = m.grid.where(n.t + n.dur * s / steps);
          if (w.c < 0 || w.c >= cycles.length) { prev = null; continue; }
          const p = pos(r, w);
          if (prev && Math.abs(prev.z - p.z) < DZ / 2) { verts.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); cols.push(c3.r, c3.g, c3.b, c3.r, c3.g, c3.b); }
          prev = p;
        }
      }
      // band edges on the first ring, so you know which layer is which
      const s = sprite(b.p, LAYER_COLORS[b.p] || '#ccc', 0.6);
      s.position.set(b.r1 + 0.5, 0.2, 0.8); G.add(s);
    }
    if (verts.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      G.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, linewidth: 2 })));
    }

    // spine: sam and vibhag lines running into the depth; a faint ring per cycle
    const spine = [], spineC = [];
    let acc = 0;
    const starts = m.vib.groups.map(g => { const a = acc; acc += g; return a; });
    const zEnd = -(cycles.length) * DZ;
    for (let mm = 0; mm < L; mm++) {
      const a = ang(mm), isV = starts.includes(mm);
      const r = this.outer + 0.4;
      spine.push(r * Math.cos(a), r * Math.sin(a), DZ, r * Math.cos(a), r * Math.sin(a), zEnd);
      const c = mm === 0 ? [1, 0.82, 0.4] : isV ? [0.5, 0.5, 0.6] : [0.18, 0.18, 0.24];
      spineC.push(...c, ...c);
      // matra number at the front
      const s = sprite(mm === 0 ? 'X' : String(mm + 1), mm === 0 ? '#ffd166' : isV ? '#c0c0d8' : '#6a6a84', 0.55);
      s.position.set((r + 0.7) * Math.cos(a), (r + 0.7) * Math.sin(a), 0.5); G.add(s);
    }
    const ringSeg = 64;
    for (let c = 0; c < cycles.length; c++) {
      const z = -c * DZ, r = this.outer + 0.4;
      const newSect = c === 0 || m.sect[c].letter !== m.sect[c - 1].letter;
      const cc = newSect ? [0.55, 0.55, 0.7] : [0.12, 0.12, 0.17];
      for (let i = 0; i < ringSeg; i++) {
        const a0 = 2 * Math.PI * i / ringSeg, a1 = 2 * Math.PI * (i + 1) / ringSeg;
        spine.push(r * Math.cos(a0), r * Math.sin(a0), z, r * Math.cos(a1), r * Math.sin(a1), z);
        spineC.push(...cc, ...cc);
      }
      if (newSect) {
        const s = sprite(`${m.sect[c].letter}  ${cycles[c].n}`, '#ffffff', 0.7);
        s.position.set(-(r + 1.4), r * 0.6, z); G.add(s);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(spine, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(spineC, 3));
    G.add(new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })));

    // lane rings at the front, labelled, so the radii read as kit pieces
    const front = [], frontC = [];
    m.lanes.forEach((l, i) => {
      const r = this.laneR(i, nL), c3 = new THREE.Color(LANE_COLORS[l]);
      for (let s = 0; s < ringSeg; s++) {
        const a0 = 2 * Math.PI * s / ringSeg, a1 = 2 * Math.PI * (s + 1) / ringSeg;
        front.push(r * Math.cos(a0), r * Math.sin(a0), DZ * 0.6, r * Math.cos(a1), r * Math.sin(a1), DZ * 0.6);
        frontC.push(c3.r * 0.5, c3.g * 0.5, c3.b * 0.5, c3.r * 0.5, c3.g * 0.5, c3.b * 0.5);
      }
    });
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(front, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(frontC, 3));
    G.add(new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6 })));
    const names = m.d.lanes;
    names.forEach((l, i) => {
      if (!m.hits.some(h => h.lane === l.id)) return;   // label only the pieces that play
      const s = sprite(l.name, LANE_COLORS[l.id], 0.32);
      const r = this.laneR(i, nL);
      s.position.set(r * Math.cos(Math.PI * 0.62), r * Math.sin(Math.PI * 0.62), DZ * 0.6);
      G.add(s);
    });

    this.drawMarks();
    this.buildClock();
  }

  drawMarks() {
    const m = this.m;
    if (this.markGroup) { dispose(this.markGroup); this.tunnel.remove(this.markGroup); }
    this.markGroup = new THREE.Group(); this.tunnel.add(this.markGroup);
    if (!m) return;
    const nL = m.lanes.length;
    for (const mk of this.view.marks()) {
      const idx = (mk.lanes || []).map(l => m.lanes.indexOf(l)).filter(i => i >= 0);
      const r = idx.length ? Math.max(...idx.map(i => this.laneR(i, nL))) + 0.3 : this.outer + 0.8;
      const pts = [];
      const steps = Math.max(4, Math.ceil((mk.t1 - mk.t0) / 0.05));
      for (let s = 0; s <= steps; s++) {
        const w = m.grid.where(mk.t0 + (mk.t1 - mk.t0) * s / steps);
        const a = this.ang(w.m);
        pts.push(new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), -w.c * DZ));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(400, steps * 2), 0.09, 6, false);
      this.markGroup.add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: mk.color, transparent: true, opacity: 0.85 })));
      const s = sprite(mk.label || 'mark', mk.color, 0.45);
      s.position.copy(pts[0]).multiplyScalar(1).add(new THREE.Vector3(0, 0.5, 0)); this.markGroup.add(s);
    }
  }

  // the cycle you look at and the next few stay bright; the rest dim back
  light(selC) {
    this.litFor = this.m;
    const col = new THREE.Color();
    for (let k = 0; k < this.beads.count; k++) {
      const ref = this.beadRefs[k];
      const near = ref.c >= selC - 1 && ref.c <= selC + 4;
      this.beads.setColorAt(k, col.set(ref.color).multiplyScalar(near ? 1 : 0.28));
    }
    if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true;
  }

  // ---- the kit ----
  buildKit() {
    const G = this.kit;
    this.pieces = {};
    const floor = new THREE.Mesh(new THREE.CircleGeometry(10, 64), new THREE.MeshLambertMaterial({ color: 0x0c0c16 }));
    floor.rotation.x = -Math.PI / 2; G.add(floor);
    for (const [id, k] of Object.entries(KIT)) {
      const color = new THREE.Color(LANE_COLORS[id]);
      const mat = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.35), emissive: color, emissiveIntensity: 0.02, metalness: k.kind === 'cym' ? 0.6 : 0.1, roughness: 0.5, side: THREE.DoubleSide });
      let geo;
      if (k.kind === 'drum') geo = new THREE.CylinderGeometry(k.r, k.r, k.h, 32, 1, false);
      else if (k.kind === 'cym') geo = new THREE.CylinderGeometry(k.r * 0.12, k.r, k.r * 0.12, 40, 1, true);
      else if (k.kind === 'bell') geo = new THREE.CylinderGeometry(k.r * 0.6, k.r, k.h, 6);
      else geo = new THREE.BoxGeometry(k.r * 1.6, 0.12, k.r * 1.2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...k.p); mesh.rotation.set(...k.rot);
      G.add(mesh);
      // stand
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, k.p[1], 6), new THREE.MeshLambertMaterial({ color: 0x2a2a38 }));
      stand.position.set(k.p[0], k.p[1] / 2, k.p[2]); if (id !== 'kick') G.add(stand);
      const s = sprite(id === 'tom_hi' ? 'high tom' : id === 'tom_lo' ? 'low tom' : id === 'floor' ? 'floor tom' : id === 'hihat' ? 'hi-hat' : id === 'bell' ? 'bells' : id === 'pad' ? 'pads' : id, LANE_COLORS[id], 0.36);
      s.position.set(k.p[0], k.p[1] - (k.kind === 'cym' ? 0.45 : k.h ? k.h / 2 + 0.4 : 0.45), k.p[2] + 0.6);
      G.add(s);
      this.pieces[id] = { mesh, mat, base: mesh.scale.clone() };
    }
    this.kit.visible = false;
  }

  buildClock() {
    if (this.clock) { dispose(this.clock); this.kit.remove(this.clock); }
    this.clock = new THREE.Group(); this.kit.add(this.clock);
    this.clockBeads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }), 800);
    this.clockBeads.count = 0; this.clockBeads.frustumCulled = false;
    this.clock.add(this.clockBeads);
    this.clockC = -1;
    const m = this.m;
    if (!m) return;
    const { L } = m.grid;
    let acc = 0;
    const starts = m.vib.groups.map(g => { const a = acc; acc += g; return a; });
    for (let mm = 0; mm < L; mm++) {
      const a = Math.PI / 2 - 2 * Math.PI * mm / L;
      const s = sprite(mm === 0 ? 'X' : String(mm + 1), mm === 0 ? '#ffd166' : starts.includes(mm) ? '#c0c0d8' : '#6a6a84', 0.5);
      s.position.set(8.6 * Math.cos(a), 0.3, -8.6 * Math.sin(a) - 1);
      this.clock.add(s);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.2, 8.0, 96), new THREE.MeshBasicMaterial({ color: 0x14142a, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.02, -1); this.clock.add(ring);
    this.hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 3), new THREE.MeshBasicMaterial({ color: 0x47d1c3 }));
    this.clock.add(this.hand);
  }

  // place the current cycle's hits on the floor clock
  fillClock(c) {
    const m = this.m;
    if (!m || !this.clockBeads || c === this.clockC) return;
    this.clockC = c;
    const mat = new THREE.Matrix4(), col = new THREE.Color();
    const nL = m.lanes.length, li = Object.fromEntries(m.lanes.map((l, i) => [l, i]));
    let k = 0;
    this.clockRefs = [];
    const cy = m.grid.cycles[c];
    if (!cy) { this.clockBeads.count = 0; return; }
    for (const h of m.hits) {
      if (h.t < cy.t0 - 0.05 || h.t >= cy.t1) continue;
      const w = m.grid.where(h.t);
      if (w.c !== c || k >= 800) continue;
      const a = Math.PI / 2 - 2 * Math.PI * w.m / m.grid.L;
      const r = 5.4 + (nL - 1 - li[h.lane]) * (2.4 / nL);
      const s = 0.08 + 0.16 * h.s;
      mat.makeScale(s, s, s).setPosition(r * Math.cos(a), 0.15, -r * Math.sin(a) - 1);
      this.clockBeads.setMatrixAt(k, mat);
      this.clockBeads.setColorAt(k, col.set(LANE_COLORS[h.lane]));
      this.clockRefs[k] = { hit: h, c };
      k++;
    }
    this.clockBeads.count = k;
    this.clockBeads.instanceMatrix.needsUpdate = true;
    if (this.clockBeads.instanceColor) this.clockBeads.instanceColor.needsUpdate = true;
  }

  // every animation frame
  frame(now, selC) {
    if (!this.el.getClientRects().length) return;
    const m = this.m;
    dispose(this.ph);
    if (m && this.mode === 'tunnel') {
      // glide along the tunnel to the cycle being looked at
      if (selC !== this.selC || this.litFor !== this.m) {
        this.selC = selC;
        this.light(selC);
        const target = -selC * DZ;
        this.glide = target;
      }
      if (this.glide != null) {
        const dz = (this.glide - this.camZ) * 0.15;
        this.camZ += dz; this.camera.position.z += dz; this.controls.target.z += dz;
        if (Math.abs(this.glide - this.camZ) < 0.01) this.glide = null;
      }
      if (now != null) {
        const w = m.grid.where(now);
        const a = this.ang(w.m), z = -w.c * DZ, r = this.outer + 0.6;
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, z), new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z)]);
        this.ph.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x47d1c3 })));
        const disc = new THREE.Mesh(new THREE.RingGeometry(LANE_R0 - 0.3, r, 64), new THREE.MeshBasicMaterial({ color: 0x47d1c3, transparent: true, opacity: 0.05, side: THREE.DoubleSide, depthWrite: false }));
        disc.position.z = z; this.ph.add(disc);
      }
    }
    if (m && this.mode === 'kit') {
      const c = now != null ? m.grid.where(now).c : selC;
      this.fillClock(c);
      if (now != null) {
        const w = m.grid.where(now);
        const a = Math.PI / 2 - 2 * Math.PI * w.m / m.grid.L;
        this.hand.position.set(6.6 * Math.cos(a), 0.12, -6.6 * Math.sin(a) - 1);
        this.hand.rotation.y = a - Math.PI / 2;
        this.hand.rotation.set(0, Math.atan2(Math.cos(a), -Math.sin(a)), 0);
      }
      // light each piece by its latest hit, for as long as it rings
      const glow = {};
      if (now != null) {
        for (const h of m.hits) {
          if (h.t > now) break;
          if (now - h.t > 3.5) continue;
          const g = h.s * Math.exp(-(now - h.t) / Math.max(0.08, Math.min(2.5, h.dec * 0.6)));
          glow[h.lane] = Math.max(glow[h.lane] || 0, g);
        }
      }
      for (const [id, p] of Object.entries(this.pieces)) {
        const g = glow[id] || 0;
        p.mat.emissiveIntensity = 0.02 + 1.6 * g;
        const s = 1 + 0.12 * g;
        p.mesh.scale.set(p.base.x * s, p.base.y * s, p.base.z * s);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
