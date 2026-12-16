import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RASAS, RASA, KINDS, LINK_KINDS, DIMS, NODES, LINKS, BHAVAS, WORDS } from './data.js';
import { initRaga } from './raga.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- state ----------
const dims = DIMS.map((d) => ({ ...d }));
dims.push({ id: 'kind', name: 'kind', kind: 'cat', min: 0, max: 9 });
const dimById = () => Object.fromEntries(dims.map((d) => [d.id, d]));
let D = dimById();

const PRESETS = {
  'Default: time · pitch · rasa': { x: 'time', y: 'pitch', z: 'rasa', colour: 'rasa', size: 'intensity', slice: null },
  'Raga by feeling': { x: 'raga', y: 'pitch', z: 'rasa', colour: 'rasa', size: 'intensity', slice: null },
  'Rhythm over time': { x: 'time', y: 'cycle', z: 'layers', colour: 'kind', size: 'loud', slice: null },
  'Tool-ness vs tension': { x: 'toolish', y: 'tension', z: 'rasa', colour: 'rasa', size: 'intensity', slice: null },
};
let lens = { ...PRESETS['Default: time · pitch · rasa'] };
const SLOTS = [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['colour', 'colour'], ['size', 'size'], ['slice', 'slice']];
const AX = { x: [-60, 60], y: [-26, 26], z: [-40, 40] };

const nodes = NODES.map((n) => ({ ...n, v: { ...n.v, r: { ...(n.v.r || {}) } } }));
let byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
const links = LINKS.map((l, i) => ({ ...l, id: 'l' + i }));
const shownKinds = new Set(Object.keys(KINDS));
const expanded = new Set();
const selected = new Set();
let hover = null, showAll = false, reach = 1, sliceAt = 50, sliceW = 30;
const undo = [];
const pushUndo = (fn) => { undo.push(fn); if (undo.length > 60) undo.shift(); };

// ---------- values ----------
function compileFormula(src) {
  const ids = dims.filter((d) => d.kind !== 'formula' && d.kind !== 'cat').map((d) => d.id);
  if (!/^[\w\s.+\-*/()]*$/.test(src)) return null;
  const words = src.match(/[A-Za-z_]\w*/g) || [];
  if (words.some((w) => !ids.includes(w))) return null;
  try { const f = new Function(...ids, 'return (' + src + ');'); f(...ids.map(() => 1)); return { f, ids, uses: [...new Set(words)] }; } catch { return null; }
}
function val(n, id) {
  const d = D[id];
  if (!d) return undefined;
  if (id === 'rasa') {
    let best = -1, bv = 0;
    for (const [k, w] of Object.entries(n.v.r || {})) if (w > bv) { bv = w; best = RASA[k].i; }
    return best < 0 ? undefined : best;
  }
  if (id === 'kind') return Object.keys(KINDS).indexOf(n.kind);
  if (d.kind === 'rasaw') return Object.keys(n.v.r || {}).length ? (n.v.r[d.rasa] || 0) : undefined;
  if (d.kind === 'formula') {
    d._c = d._c && d._c.src === d.formula ? d._c : { src: d.formula, c: compileFormula(d.formula) };
    const c = d._c.c; if (!c) return undefined;
    const args = c.ids.map((k) => val(n, k));
    if (c.uses.some((u) => args[c.ids.indexOf(u)] === undefined)) return undefined;
    const r = c.f(...args.map((a) => a ?? 0));
    return Number.isFinite(r) ? r : undefined;
  }
  if (d.kind === 'axis') return poleVal(n, d);
  return n.v[id];
}
const norm = (n, id) => { const v = val(n, id), d = D[id]; if (v === undefined || !d) return undefined; return clamp((v - d.min) / ((d.max - d.min) || 1), 0, 1); };
const MEAS = ['pitch', 'raga', 'cycle', 'layers', 'bright', 'loud', 'intensity', 'prahar'];
function vec(n) { return [...MEAS.map((k) => norm(n, k) ?? 0.5), ...RASAS.map((r) => n.v.r?.[r.id] || 0)]; }
function poleVal(n, d) {
  const a = byId[d.a], b = byId[d.b]; if (!a || !b) return undefined;
  const v = vec(n), va = vec(a), vb = vec(b);
  const da = Math.hypot(...v.map((x, i) => x - va[i])), db = Math.hypot(...v.map((x, i) => x - vb[i]));
  return da + db === 0 ? 0.5 : db / (da + db);
}

// ---------- three ----------
const canvas = $('#gl'), stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#06080d');
scene.fog = new THREE.Fog('#06080d', 160, 320);
const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 1000);
camera.position.set(30, 75, 175);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.target.set(0, -6, 0);
scene.add(new THREE.HemisphereLight('#c9d6ff', '#1a1410', 1.4));
const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(60, 120, 80); scene.add(sun);

// frame box + floor grid
const frame = new THREE.Group(); scene.add(frame);
{
  const g = new THREE.BoxGeometry(AX.x[1] - AX.x[0], AX.y[1] - AX.y[0], AX.z[1] - AX.z[0]);
  frame.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: '#2a3348', transparent: true, opacity: .7 })));
  const grid = new THREE.GridHelper(120, 12, '#1d2436', '#141a28'); grid.position.y = AX.y[0]; grid.scale.z = 80 / 120; frame.add(grid);
}
// "no value" planes
const novalMat = new THREE.MeshBasicMaterial({ color: '#2a2030', transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false });
const noval = { x: new THREE.Mesh(new THREE.PlaneGeometry(80, 52), novalMat), y: new THREE.Mesh(new THREE.PlaneGeometry(120, 80), novalMat), z: new THREE.Mesh(new THREE.PlaneGeometry(120, 52), novalMat) };
noval.x.rotation.y = Math.PI / 2; noval.x.position.x = AX.x[0] - 10;
noval.y.rotation.x = Math.PI / 2; noval.y.position.y = AX.y[0] - 10;
noval.z.position.z = AX.z[0] - 10;
Object.values(noval).forEach((m) => { m.visible = false; scene.add(m); });

const GEO = {
  moment: new THREE.SphereGeometry(1.15, 24, 16), song: new THREE.BoxGeometry(1.9, 1.9, 1.9),
  pattern: new THREE.TorusGeometry(1.15, .38, 12, 28), swara: new THREE.OctahedronGeometry(1.25),
  raga: new THREE.IcosahedronGeometry(2.3, 1), taal: new THREE.DodecahedronGeometry(2.1),
  concept: new THREE.TetrahedronGeometry(1.6), feeling: new THREE.SphereGeometry(1.35, 24, 16),
  note: new THREE.PlaneGeometry(2.1, 2.7), sitting: new THREE.SphereGeometry(2.6, 24, 16),
};
const BASE_R = { moment: 1.15, song: 1.4, pattern: 1.5, swara: 1.25, raga: 2.3, taal: 2.1, concept: 1.4, feeling: 1.35, note: 1.6, sitting: 2.6 };
const nodeGroup = new THREE.Group(); scene.add(nodeGroup);

function makeMesh(n) {
  const g = new THREE.Group(); g.userData.node = n;
  const col = new THREE.Color('#ffffff');
  if (n.kind === 'raga' || n.kind === 'taal') {
    const m = new THREE.Mesh(GEO[n.kind], new THREE.MeshStandardMaterial({ color: col, wireframe: true, transparent: true }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(.8, 16, 12), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .35, transparent: true }));
    g.add(m, core); g.userData.mats = [m.material, core.material];
  } else if (n.kind === 'sitting') {
    const m = new THREE.Mesh(GEO.sitting, new THREE.MeshStandardMaterial({ color: col, transparent: true, opacity: .25, depthWrite: false }));
    g.add(m); g.userData.mats = [m.material];
    (n.children || []).forEach((_, i) => { const d = new THREE.Mesh(new THREE.SphereGeometry(.55, 12, 8), new THREE.MeshStandardMaterial({ color: '#dfe6f5', transparent: true })); d.position.set(Math.cos(i * 2.1) * 1.1, Math.sin(i * 2.1) * 1.1, 0); g.add(d); g.userData.mats.push(d.material); });
  } else {
    const mat = new THREE.MeshStandardMaterial({ color: col, transparent: true, side: n.kind === 'note' ? THREE.DoubleSide : THREE.FrontSide, roughness: .55, metalness: .05 });
    if (n.kind === 'feeling') { mat.emissive = col.clone(); mat.emissiveIntensity = .9; }
    const m = new THREE.Mesh(GEO[n.kind], mat); g.add(m); g.userData.mats = [mat];
    if (n.kind === 'feeling') { const halo = new THREE.Mesh(new THREE.SphereGeometry(2.2, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .12, depthWrite: false })); g.add(halo); g.userData.halo = halo; }
  }
  nodeGroup.add(g); n.mesh = g;
  n.pos = n.pos || new THREE.Vector3(); n.vel = new THREE.Vector3(); n.target = new THREE.Vector3();
}
nodes.forEach(makeMesh);

// stems from a node to its true place
const stemGeo = new THREE.BufferGeometry(); let stemPos;
const stems = new THREE.LineSegments(stemGeo, new THREE.LineBasicMaterial({ color: '#8a7b55', transparent: true, opacity: .75 }));
const tdotGeo = new THREE.BufferGeometry(); let tdotPos;
const tdots = new THREE.Points(tdotGeo, new THREE.PointsMaterial({ color: '#d9c89c', size: .7 }));
scene.add(stems, tdots);
function allocStems() {
  stemPos = new Float32Array(nodes.length * 6); stemGeo.setAttribute('position', new THREE.BufferAttribute(stemPos, 3));
  tdotPos = new Float32Array(nodes.length * 3); tdotGeo.setAttribute('position', new THREE.BufferAttribute(tdotPos, 3));
}
allocStems();

// ---------- layout ----------
function axisPos(axis, id, n) {
  const [a, b] = AX[axis]; const d = D[id];
  if (!id || !d) return (a + b) / 2;
  const t = norm(n, id);
  if (t === undefined) return a - 10;
  return a + t * (b - a);
}
function visibleNode(n) {
  if (!shownKinds.has(n.kind)) return false;
  if (n.parent && !expanded.has(n.parent)) return false;
  return true;
}
function relayout(spawnFrom) {
  D = dimById();
  for (const n of nodes) {
    if (n.pinned) continue;
    n.target.set(axisPos('x', lens.x, n), axisPos('y', lens.y, n), axisPos('z', lens.z, n));
    if (n.kind === 'feeling' && val(n, lens.x) === undefined) n.target.x = AX.x[0] - 10;
  }
  for (const n of nodes) if (n.mesh) {
    const s = lens.size ? norm(n, lens.size) : undefined;
    n.scale = s === undefined ? .85 : .7 + s * .95;
    n.mesh.scale.setScalar(n.scale);
    n.r = BASE_R[n.kind] * n.scale;
  }
  for (const n of nodes) if (!n.placed) { n.pos.copy(spawnFrom || n.target); n.placed = true; }
  for (const k of ['x', 'y', 'z']) noval[k].visible = nodes.some((n) => visibleNode(n) && val(n, lens[k]) === undefined);
  wake(); paint(); buildAxisLabels(); renderSlots();
}
let settleFrames = 0, settled = false;
const wake = () => { settled = false; settleFrames = 0; };

function physics() {
  if (settled) return;
  const vis = nodes.filter(visibleNode);
  for (const n of vis) {
    if (n === dragNode) continue;
    const f = n.target.clone().sub(n.pos).multiplyScalar(n.pinned ? 0 : 0.045);
    n.vel.add(f);
  }
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i], b = vis[j];
    const d = b.pos.clone().sub(a.pos); let len = d.length();
    const min = a.r + b.r + 0.6;
    if (len < min) {
      if (len < 1e-4) { d.set(Math.random() - .5, Math.random() - .5, Math.random() - .5); len = d.length(); }
      d.multiplyScalar((min - len) / len * 0.5);
      if (a !== dragNode && !a.pinned) a.pos.sub(d);
      if (b !== dragNode && !b.pinned) b.pos.add(d);
    }
  }
  let e = 0;
  for (const n of vis) { if (n === dragNode) continue; n.vel.multiplyScalar(0.8); n.pos.add(n.vel); e += n.vel.lengthSq(); }
  if (e < 2e-4) { if (++settleFrames > 20) settled = true; } else settleFrames = 0;
  linksDirty = true;
}

// ---------- appearance ----------
const COLD = new THREE.Color('#3b5b8c'), WARM = new THREE.Color('#ffb347'), NONE = new THREE.Color('#4f5666');
function nodeColour(n) {
  const id = lens.colour;
  if (!id) return new THREE.Color(KINDS[n.kind].col);
  if (id === 'rasa') { const r = val(n, 'rasa'); return r === undefined ? NONE.clone() : new THREE.Color(RASAS[r].col); }
  if (id === 'kind') return new THREE.Color(KINDS[n.kind].col);
  const t = norm(n, id); return t === undefined ? NONE.clone() : COLD.clone().lerp(WARM, t);
}
let lit = new Set(), litLinks = new Set(), movingLinks = new Set();
function inSlice(n) {
  if (!lens.slice) return true;
  const t = norm(n, lens.slice); if (t === undefined) return false;
  return Math.abs(t * 100 - sliceAt) <= sliceW / 2;
}
function paint() {
  for (const n of nodes) {
    const g = n.mesh; if (!g) continue;
    g.visible = visibleNode(n);
    const c = nodeColour(n);
    let op = 1;
    if (selected.size && !lit.has(n.id)) op = .22;
    if (!inSlice(n)) op = Math.min(op, .1);
    g.userData.mats.forEach((m, i) => {
      if (n.kind === 'sitting' && i === 0) { m.color.copy(c); m.opacity = .25 * op; return; }
      m.color.copy(c); if (m.emissive && (n.kind === 'feeling' || n.kind === 'raga' || n.kind === 'taal')) m.emissive.copy(c);
      m.opacity = op; m.depthWrite = op > .5;
    });
    if (g.userData.halo) { g.userData.halo.material.color.copy(c); g.userData.halo.material.opacity = .12 * op; }
  }
  updateLabels(true);
}

// ---------- links ----------
const linkGroup = new THREE.Group(); scene.add(linkGroup);
let linksDirty = true;
class PolyCurve extends THREE.Curve {
  constructor(pts) { super(); this.pts = pts; }
  getPoint(t, out = new THREE.Vector3()) { return pointAt(this.pts, t, out); }
}
function pointAt(pts, t, out = new THREE.Vector3()) {
  const f = clamp(t, 0, 1) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
  return out.copy(pts[i]).lerp(pts[i + 1], f - i);
}
function shape(l, A, B, time = 0) {
  const dir = B.clone().sub(A), len = dir.length() || 1;
  const nd = dir.clone().normalize();
  let u = new THREE.Vector3().crossVectors(nd, new THREE.Vector3(0, 1, 0));
  if (u.lengthSq() < 1e-3) u.set(1, 0, 0); u.normalize();
  const w = new THREE.Vector3().crossVectors(nd, u).normalize();
  const f = l.f, N = f === 'raudra' ? 14 : 48, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, s = Math.sin(Math.PI * t), p = A.clone().addScaledVector(dir, t);
    if (f === 'shringara') p.addScaledVector(u, s * len * .16);
    else if (f === 'hasya') p.addScaledVector(u, Math.sin(t * Math.PI * 7) * .55 * s).addScaledVector(w, s * len * .05);
    else if (f === 'karuna') p.y -= s * len * .22;
    else if (f === 'raudra' && i > 0 && i < N) p.addScaledVector(u, (i % 2 ? 1 : -1) * .95);
    else if (f === 'bhayanaka') { const k = Math.sin(i * 12.9898 + time * 37) * 43758.5453; p.addScaledVector(u, ((k - Math.floor(k)) - .5) * .7 * s).addScaledVector(w, (Math.sin(i * 7 + time * 29)) * .25 * s); }
    else if (f === 'bibhatsa') { p.addScaledVector(u, Math.sin(t * Math.PI * 3) * .7 * s); if (t > .42 && t < .58) { const a = (t - .42) / .16 * Math.PI * 2; p.addScaledVector(u, Math.cos(a) * 1.1 - 1.1).addScaledVector(w, Math.sin(a) * 1.1); } }
    else if (f === 'adbhuta') p.addScaledVector(u, Math.cos(t * Math.PI * 9) * 1.0 * s).addScaledVector(w, Math.sin(t * Math.PI * 9) * 1.0 * s);
    pts.push(p);
  }
  return pts;
}
function edgePoint(n, toward) { const d = toward.clone().sub(n.pos).normalize(); return n.pos.clone().addScaledVector(d, n.r * .9); }
function linkVisible(l) {
  const a = byId[l.a], b = byId[l.b];
  if (!a || !b || !visibleNode(a) || !visibleNode(b)) return false;
  if (l.sug) return selected.has(l.a) || selected.has(l.b);
  return showAll || litLinks.has(l.id);
}
function rebuildLinks(time) {
  for (const l of links) {
    const vis = linkVisible(l);
    if (!vis) { if (l.obj) { l.obj.visible = false; } continue; }
    const a = byId[l.a], b = byId[l.b];
    const moving = movingLinks.has(l.id);
    const needs = !l.obj || linksDirty || (moving && l.f === 'bhayanaka');
    if (!l.obj) { l.obj = new THREE.Group(); linkGroup.add(l.obj); }
    l.obj.visible = true;
    if (needs) {
      const A = edgePoint(a, b.pos), B = edgePoint(b, a.pos);
      l.pts = shape(l, A, B, moving ? time : 0);
      l.obj.clear();
      const col = new THREE.Color(l.f ? RASA[l.f].col : '#7c8598');
      if (l.sug) {
        const n = Math.max(3, Math.round(A.distanceTo(B) / 2.2));
        for (let i = 1; i < n; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: '#9aa3b6', transparent: true, opacity: .7 })); d.position.copy(pointAt(l.pts, i / n)); l.obj.add(d); }
      } else {
        const rad = (l.f === 'shanta' ? .05 : .06) + l.s * .045;
        const tube = new THREE.Mesh(new THREE.TubeGeometry(new PolyCurve(l.pts), l.f === 'raudra' ? 28 : 64, rad, 6, false),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .35, transparent: true, opacity: l.f === 'shanta' ? .55 : .85 }));
        l.obj.add(tube); l.tube = tube;
      }
    }
    // beads: only while touched, and never for shanta or a plain link
    const wantBeads = moving && !l.sug && l.f && l.f !== 'shanta';
    if (wantBeads && !l.beads) {
      l.beads = [];
      const col = new THREE.Color(RASA[l.f].col);
      const cnt = l.f === 'shringara' ? 2 : 3;
      for (let i = 0; i < cnt; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(.3 + l.s * .04, 10, 8), new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color('#fff'), .45) })); m.userData.t = i / cnt; linkGroup.add(m); l.beads.push(m); }
    }
    if (!wantBeads && l.beads) { l.beads.forEach((m) => linkGroup.remove(m)); l.beads = null; }
    if (l.beads) moveBeads(l, time);
    if (l.tube) l.tube.material.opacity = l.f === 'bhayanaka' && moving ? .5 + Math.random() * .45 : (l.f === 'shanta' ? .55 : .85);
  }
  for (const l of links) if (l.beads && !linkVisible(l)) { l.beads.forEach((m) => linkGroup.remove(m)); l.beads = null; }
  linksDirty = false;
}
function moveBeads(l, time) {
  const f = l.f, back = byId[l.a];
  l.beads.forEach((m, i) => {
    let t = m.userData.t, sp = .006, extra = new THREE.Vector3();
    if (f === 'raudra') sp = Math.sin(time * 7) > 0 ? .035 : .002;
    if (f === 'karuna') sp = .0025;
    if (f === 'hasya') sp = .009;
    if (f === 'bibhatsa') sp = Math.floor(time * 1.4) % 2 ? .012 : 0;
    if (f === 'adbhuta') sp = .005;
    if (f === 'bhayanaka') sp = .007;
    t = (t + sp) % 1; m.userData.t = t;
    let tt = t;
    if (f === 'shringara' && i === 1) tt = 1 - t;
    const p = pointAt(l.pts, tt);
    if (f === 'karuna') extra.y = -((t * 7) % 1) * 1.2;
    if (f === 'hasya') extra.y = Math.abs(Math.sin(t * 60)) * .9;
    if (f === 'bhayanaka') extra.set(Math.random() - .5, Math.random() - .5, 0).multiplyScalar(.4);
    m.position.copy(p).add(extra);
    let sc = 1;
    if (f === 'adbhuta') sc = .6 + Math.abs(Math.sin(time * 9 + i * 2)) * .9;
    if (f === 'shringara') sc = .8 + Math.sin(time * 2 + i) * .3;
    if (f === 'karuna') sc = 1 - ((t * 7) % 1) * .6;
    m.scale.setScalar(sc);
  });
  void back;
}

// ---------- selection / lit sets ----------
function computeLit() {
  lit = new Set(); litLinks = new Set(); movingLinks = new Set();
  const adj = {};
  for (const l of links) { if (l.sug) continue; (adj[l.a] ||= []).push(l); (adj[l.b] ||= []).push(l); }
  if (selected.size === 1) {
    const start = [...selected][0]; let front = [start]; lit.add(start);
    for (let s = 0; s < reach; s++) {
      const next = [];
      for (const id of front) for (const l of adj[id] || []) { const o = l.a === id ? l.b : l.a; litLinks.add(l.id); movingLinks.add(l.id); if (!lit.has(o)) { lit.add(o); next.push(o); } }
      front = next;
    }
  } else if (selected.size > 1) {
    selected.forEach((id) => lit.add(id));
    for (const l of links) if (!l.sug && selected.has(l.a) && selected.has(l.b)) { litLinks.add(l.id); movingLinks.add(l.id); }
  }
  for (const l of links) if (l.sug && (selected.has(l.a) || selected.has(l.b))) { lit.add(l.a); lit.add(l.b); }
  if (hover) for (const l of adj[hover.id] || []) { litLinks.add(l.id); movingLinks.add(l.id); }
  linksDirty = true; paint();
}

// ---------- labels ----------
const labelsEl = $('#labels');
let axisLabels = [];
function buildAxisLabels() {
  axisLabels = [];
  const mk = (text, pos, cls) => axisLabels.push({ text, pos, cls });
  const [x0, x1] = AX.x, [y0, y1] = AX.y, [z0, z1] = AX.z;
  const addAxis = (axis) => {
    const id = lens[axis]; const d = D[id]; if (!d) return;
    const along = (t) => axis === 'x' ? new THREE.Vector3(x0 + t * (x1 - x0), y0, z1 + 4) : axis === 'y' ? new THREE.Vector3(x0 - 4, y0 + t * (y1 - y0), z1) : new THREE.Vector3(x1 + 5, y0, z0 + t * (z1 - z0));
    const tp = axis === 'y' ? along(1.1) : along(.5).add(axis === 'x' ? new THREE.Vector3(0, -6, 4) : new THREE.Vector3(26, -6, 0));
    mk((axis.toUpperCase()) + ' · ' + d.name + ' →', tp, 'axis');
    if (id === 'rasa') { RASAS.forEach((r, i) => mk(r.id, along(i / 8), '')); }
    else if (id === 'kind') { Object.values(KINDS).forEach((k, i) => mk(k.name, along(i / 9), '')); }
    else for (let i = 0; i <= 4; i++) { const v = d.min + (d.max - d.min) * i / 4; mk(d.tick ? d.tick(v) : (Math.abs(v) < 10 ? +v.toFixed(2) : Math.round(v)) + (d.unit && i === 4 ? ' ' + d.unit : ''), along(i / 4), ''); }
    if (noval[axis].visible) mk('no value', axis === 'x' ? new THREE.Vector3(x0 - 10, y1 + 4, z0) : axis === 'y' ? new THREE.Vector3(x0, y0 - 10, z1 + 6) : new THREE.Vector3(x0, y1 + 4, z0 - 10), '');
  };
  ['x', 'y', 'z'].forEach(addAxis);
}
const v3 = new THREE.Vector3();
function project(p) {
  v3.copy(p).project(camera);
  const r = canvas.getBoundingClientRect();
  return { x: (v3.x + 1) / 2 * r.width, y: (1 - v3.y) / 2 * r.height, ok: v3.z < 1 };
}
function updateLabels() {
  const out = [];
  for (const a of axisLabels) { const p = project(a.pos); if (p.ok) out.push(`<div class="lab ${a.cls}" style="left:${p.x}px;top:${p.y}px">${esc(a.text)}</div>`); }
  const named = new Set(selected); if (selected.size === 1) lit.forEach((id) => named.add(id));
  for (const id of named) {
    const n = byId[id]; if (!n || !n.mesh?.visible) continue;
    const p = project(n.pos.clone().add(new THREE.Vector3(0, n.r + 1.6, 0)));
    if (p.ok) out.push(`<div class="lab" style="left:${p.x}px;top:${p.y}px;color:${selected.has(id) ? '#fff' : '#c6cbd6'}">${esc(n.title)}</div>`);
  }
  labelsEl.innerHTML = out.join('');
  placeHandle();
}

// ---------- picking ----------
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hits = ray.intersectObjects(nodes.filter((n) => n.mesh?.visible).map((n) => n.mesh), true);
  for (const h of hits) { let o = h.object; while (o && !o.userData.node) o = o.parent; if (o) return o.userData.node; }
  return null;
}
const tip = $('#tip');
let dragNode = null, downAt = null, downNode = null, dragPlane = new THREE.Plane(), dragFrom = null;
canvas.addEventListener('pointermove', (ev) => {
  if (linking) return;
  if (downNode && !dragNode && downAt && Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 5) {
    dragNode = downNode; controls.enabled = false; dragFrom = dragNode.pos.clone();
    dragPlane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), dragNode.pos);
  }
  if (dragNode) {
    const r = canvas.getBoundingClientRect();
    mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const p = new THREE.Vector3(); if (ray.ray.intersectPlane(dragPlane, p)) { dragNode.pos.copy(p); dragNode.vel.set(0, 0, 0); wake(); }
    return;
  }
  const n = pick(ev);
  if (n !== hover) { hover = n; computeLit(); }
  if (n) { tip.style.display = 'block'; tip.style.left = ev.offsetX + 14 + 'px'; tip.style.top = ev.offsetY + 10 + 'px'; tip.innerHTML = `${esc(n.title)}<small>${KINDS[n.kind].name}${n.word ? ' · your word' : ''}${n.pinned ? ' · pinned' : ''}</small>`; canvas.style.cursor = 'pointer'; }
  else { tip.style.display = 'none'; canvas.style.cursor = ''; }
});
canvas.addEventListener('pointerleave', () => { if (!dragNode) { hover = null; tip.style.display = 'none'; computeLit(); } });
canvas.addEventListener('pointerdown', (ev) => { downAt = { x: ev.clientX, y: ev.clientY }; downNode = pick(ev); });
window.addEventListener('pointerup', (ev) => {
  if (dragNode) {
    const n = dragNode, from = dragFrom.clone(), wasPinned = n.pinned;
    if (n.pinned) n.target.copy(n.pos);
    pushUndo(() => { n.pos.copy(from); if (wasPinned) n.target.copy(from); wake(); });
    dragNode = null; controls.enabled = true; wake();
  } else if (downAt && ev.target === canvas && Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) <= 5) {
    const n = downNode;
    if (!n) { if (selected.size) { selected.clear(); afterSelect(); } }
    else if (ev.shiftKey) { selected.has(n.id) ? selected.delete(n.id) : selected.add(n.id); afterSelect(); }
    else { selected.clear(); selected.add(n.id); afterSelect(); }
  }
  downAt = null; downNode = null;
});
canvas.addEventListener('dblclick', (ev) => {
  const n = pick(ev); if (!n) return;
  if (n.kind === 'raga') openRagaFor(n);
  if (n.kind === 'sitting') toggleSitting(n);
});
function afterSelect() { computeLit(); renderSide(); renderRail(); }

// ---------- linking by handle ----------
const handle = $('#handle'), ring = $('#ring');
let linking = null, linkLine = null;
function placeHandle() {
  if (selected.size !== 1 || linking) { handle.style.display = 'none'; return; }
  const n = byId[[...selected][0]]; if (!n?.mesh?.visible) { handle.style.display = 'none'; return; }
  const c = project(n.pos), e = project(n.pos.clone().add(camera.up.clone().multiplyScalar(n.r)));
  const rad = Math.max(14, Math.abs(c.y - e.y));
  handle.style.display = 'flex'; handle.style.left = c.x + rad + 6 + 'px'; handle.style.top = c.y - rad - 34 + 'px';
}
handle.addEventListener('pointerdown', (ev) => {
  ev.preventDefault(); handle.setPointerCapture(ev.pointerId);
  linking = byId[[...selected][0]]; controls.enabled = false;
  linkLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([linking.pos, linking.pos]), new THREE.LineDashedMaterial({ color: '#f0b54a', dashSize: 1, gapSize: .6 }));
  scene.add(linkLine);
});
handle.addEventListener('pointermove', (ev) => {
  if (!linking) return;
  const r = canvas.getBoundingClientRect();
  mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), linking.pos);
  const p = new THREE.Vector3(); ray.ray.intersectPlane(pl, p);
  const t = pick(ev); if (t && t !== linking) p.copy(t.pos);
  linkLine.geometry.setFromPoints([linking.pos, p]); linkLine.computeLineDistances();
});
handle.addEventListener('pointerup', (ev) => {
  if (!linking) return;
  const t = pick(ev); const from = linking;
  scene.remove(linkLine); linkLine = null; linking = null; controls.enabled = true;
  if (t && t !== from) openRing(from, t, ev.clientX - stage.getBoundingClientRect().left, ev.clientY - stage.getBoundingClientRect().top);
});
function openRing(a, b, x, y) {
  ring.style.left = x + 'px'; ring.style.top = y + 'px'; ring.style.display = 'block';
  ring.innerHTML = LINK_KINDS.map((k, i) => { const ang = i / LINK_KINDS.length * Math.PI * 2 - Math.PI / 2; return `<button data-k="${k}" style="left:${125 + Math.cos(ang) * 98}px;top:${125 + Math.sin(ang) * 98}px">${k}</button>`; }).join('') + `<button data-x style="left:125px;top:125px" aria-label="Cancel">✕</button>`;
  ring.onclick = (e) => {
    const k = e.target.closest('button'); if (!k) return;
    if (k.dataset.x !== undefined) { ring.style.display = 'none'; return; }
    const kind = k.dataset.k;
    ring.innerHTML = RASAS.map((r, i) => { const ang = i / 9 * Math.PI * 2 - Math.PI / 2; return `<button class="dot" data-f="${r.id}" title="${r.id}" aria-label="${r.id}" style="left:${125 + Math.cos(ang) * 70}px;top:${125 + Math.sin(ang) * 70}px;background:${r.col}"></button>`; }).join('') + `<button data-f="" style="left:125px;top:125px;font-size:12px">no feeling</button>`;
    ring.onclick = (e2) => {
      const d = e2.target.closest('button'); if (!d) return;
      const l = { a: a.id, b: b.id, kind, s: 3, f: d.dataset.f || null, sug: false, id: 'l' + links.length + '_' + Date.now() };
      links.push(l); pushUndo(() => { removeLink(l); });
      ring.style.display = 'none'; selected.clear(); selected.add(a.id); selected.add(b.id); afterSelect();
    };
  };
}
function removeLink(l) { if (l.obj) linkGroup.remove(l.obj); if (l.beads) l.beads.forEach((m) => linkGroup.remove(m)); links.splice(links.indexOf(l), 1); computeLit(); renderSide(); }

// ---------- sittings ----------
function toggleSitting(n) {
  if (expanded.has(n.id)) expanded.delete(n.id);
  else { expanded.add(n.id); (n.children || []).forEach((c) => { byId[c].pos.copy(n.pos); byId[c].vel.set(0, 0, 0); }); }
  pushUndo(() => toggleSitting(n));
  relayout(); computeLit(); renderSide();
}

// ---------- rail ----------
const rail = $('#rail');
function chip(d, hot) {
  const used = Object.values(lens).includes(d.id);
  const sw = d.kind === 'rasaw' ? `<span class="sw" style="background:${RASA[d.rasa].col}"></span>` : '';
  const tag = d.kind === 'formula' ? '<i>ƒ</i>' : d.kind === 'set' ? '<i>yours</i>' : d.kind === 'axis' ? '<i>poles</i>' : '';
  return `<span class="chip${hot ? ' hot' : ''}${used ? ' used' : ''}" draggable="true" data-d="${d.id}" tabindex="0" role="button">${sw}${esc(d.name)} ${tag}</span>`;
}
function spreadFor(ids) {
  const out = [];
  for (const d of dims) {
    if (d.kind === 'cat') continue;
    const vs = ids.map((id) => norm(byId[id], d.id)).filter((v) => v !== undefined);
    if (vs.length < 2) continue;
    out.push([d, Math.max(...vs) - Math.min(...vs)]);
  }
  return out.sort((a, b) => b[1] - a[1]).slice(0, 4).filter((x) => x[1] > .15);
}
function renderRail() {
  let h = `<h2>Lens</h2><div style="display:flex;gap:6px;margin-bottom:4px"><select id="lens" aria-label="Lens" style="flex:1;min-height:34px"></select><button id="saveLens">Save</button></div>`;
  if (selected.size >= 2) {
    const top = spreadFor([...selected]);
    if (top.length) h += `<h2>Pulls your selection apart</h2>${top.map(([d]) => chip(d, true)).join('')}`;
  }
  const grp = (t, f) => { const ds = dims.filter(f); if (ds.length) h += `<h2>${t}</h2>` + ds.map((d) => chip(d)).join(''); };
  grp('Measured from the sound', (d) => d.kind === 'measured' || d.id === 'rasa');
  grp('Yours', (d) => d.kind === 'set' || d.kind === 'formula' || d.kind === 'axis');
  h += `<button id="addDim" style="margin:2px 0 4px">+ dimension</button>`;
  grp('Feelings, one per rasa', (d) => d.kind === 'rasaw');
  grp('Other', (d) => d.kind === 'cat');
  rail.innerHTML = h;
  $('#addDim').onclick = addDimension;
  wireLens();
}
rail.addEventListener('dragstart', (e) => { const c = e.target.closest('.chip'); if (c) e.dataTransfer.setData('text/plain', c.dataset.d); });
rail.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) editDimension(D[c.dataset.d]); });
rail.addEventListener('keydown', (e) => { const c = e.target.closest('.chip'); if (c && e.key === 'Enter') editDimension(D[c.dataset.d]); });

// ---------- slots ----------
const slotsEl = $('#slots');
function renderSlots() {
  slotsEl.innerHTML = SLOTS.map(([k, lab]) => {
    const d = D[lens[k]];
    return `<div class="slot" data-s="${k}"><b>${lab}</b>${d ? `<span class="chip" draggable="true" data-d="${d.id}">${esc(d.name)}</span>` : '<span style="color:var(--dim);font-size:13px">drop here</span>'}${k === 'slice' || k === 'colour' || k === 'size' ? (d ? `<button data-clear="${k}" aria-label="Clear ${lab}" style="min-height:26px;padding:0 7px">✕</button>` : '') : ''}</div>`;
  }).join('');
  $('#sliceName').textContent = lens.slice ? D[lens.slice].name : 'none (drop a dimension on the slice slot)';
}
slotsEl.addEventListener('dragover', (e) => { const s = e.target.closest('.slot'); if (s) { e.preventDefault(); s.classList.add('over'); } });
slotsEl.addEventListener('dragleave', (e) => { const s = e.target.closest('.slot'); if (s) s.classList.remove('over'); });
slotsEl.addEventListener('dragstart', (e) => { const c = e.target.closest('.chip'); if (c) e.dataTransfer.setData('text/plain', c.dataset.d); });
slotsEl.addEventListener('drop', (e) => {
  const s = e.target.closest('.slot'); if (!s) return; e.preventDefault();
  const id = e.dataTransfer.getData('text/plain'); if (!D[id]) return;
  setLens({ ...lens, [s.dataset.s]: id });
});
slotsEl.addEventListener('click', (e) => { const b = e.target.closest('[data-clear]'); if (b) setLens({ ...lens, [b.dataset.clear]: null }); });
function setLens(nl) { const old = { ...lens }; pushUndo(() => { lens = old; relayout(); renderRail(); }); lens = nl; relayout(); renderRail(); }

let lensName = 'Default: time · pitch · rasa';
function wireLens() {
  const lensSel = $('#lens');
  lensSel.innerHTML = Object.keys(PRESETS).map((k) => `<option${k === lensName ? ' selected' : ''}>${esc(k)}</option>`).join('') + (PRESETS[lensName] && JSON.stringify(PRESETS[lensName]) === JSON.stringify(lens) ? '' : '<option selected>(changed)</option>');
  lensSel.onchange = () => { if (PRESETS[lensSel.value]) { lensName = lensSel.value; setLens({ ...PRESETS[lensSel.value] }); } };
  $('#saveLens').onclick = saveLensPop;
}
const renderLensSel = () => renderRail();
const saveLensPop = () => popup(`<h3>Save this lens</h3><div class="f"><label for="lnName">name</label><input type="text" id="lnName" value="My lens ${Object.keys(PRESETS).length - 3}"></div><div class="acts2"><button data-close>Cancel</button><button class="primary" id="lnOk">Save</button></div>`, () => {
  $('#lnOk').onclick = () => { lensName = $('#lnName').value || 'My lens'; PRESETS[lensName] = { ...lens }; renderLensSel(); closePop(); };
});

// ---------- popups (dimension editor) ----------
const pop = $('#pop');
function popup(html, wire) { $('#popCard').innerHTML = html; pop.style.display = 'flex'; pop.querySelectorAll('[data-close]').forEach((b) => b.onclick = closePop); wire && wire(); }
function closePop() { pop.style.display = 'none'; }
pop.addEventListener('click', (e) => { if (e.target === pop) closePop(); });
function editDimension(d) {
  if (!d) return;
  const isF = d.kind === 'formula';
  const own = d.kind === 'set' || isF || d.kind === 'axis';
  const names = dims.filter((x) => x.kind !== 'formula' && x.kind !== 'cat').map((x) => x.id).join(', ');
  popup(`<h3>${esc(d.name)}</h3><div class="from">${d.kind === 'measured' ? 'measured from the sound' : d.kind === 'rasaw' ? 'how much of this rasa a node carries' : d.kind === 'set' ? 'a slider you set on each node' : d.kind === 'axis' ? `closeness to “${esc(byId[d.a]?.title)}” vs “${esc(byId[d.b]?.title)}”` : d.kind === 'cat' ? 'a category' : 'built from others'}</div>
   ${own ? `<div class="f"><label for="dmName">name</label><input type="text" id="dmName" value="${esc(d.name)}"></div>` : ''}
   ${isF ? `<div class="f"><label for="dmF">formula</label><input type="text" id="dmF" value="${esc(d.formula)}" spellcheck="false"></div><div class="from" id="dmMsg">Use + − × ÷ and brackets with: ${esc(names)}</div>` : ''}
   ${d.kind !== 'cat' && d.kind !== 'rasa' ? `<div class="f"><label>range</label><div style="display:flex;gap:8px"><input type="text" id="dmMin" value="${d.min}" aria-label="minimum" style="width:80px"><input type="text" id="dmMax" value="${d.max}" aria-label="maximum" style="width:80px"></div></div>` : ''}
   <div class="f"><label>put on</label><div style="display:flex;flex-wrap:wrap;gap:6px">${SLOTS.map(([k, l]) => `<button data-put="${k}"${lens[k] === d.id ? ' class="on"' : ''}>${l}</button>`).join('')}</div></div>
   <div class="acts2">${own ? '<button id="dmDel">Delete dimension</button>' : ''}<button data-close class="primary">Done</button></div>`, () => {
    const live = () => {
      if ($('#dmName')) d.name = $('#dmName').value || d.name;
      if ($('#dmMin')) { const a = parseFloat($('#dmMin').value), b = parseFloat($('#dmMax').value); if (Number.isFinite(a) && Number.isFinite(b) && b > a) { d.min = a; d.max = b; } }
      if (isF) { const c = compileFormula($('#dmF').value); $('#dmMsg').textContent = c ? 'The map follows as you type.' : 'Not readable yet. Use + − * / ( ) and names: ' + names; if (c) d.formula = $('#dmF').value; }
      relayout(); renderRail(); renderSide();
    };
    $('#popCard').querySelectorAll('input').forEach((i) => i.addEventListener('input', live));
    $('#popCard').querySelectorAll('[data-put]').forEach((b) => b.onclick = () => { setLens({ ...lens, [b.dataset.put]: d.id }); closePop(); });
    if ($('#dmDel')) $('#dmDel').onclick = () => {
      const i = dims.indexOf(d); dims.splice(i, 1);
      const old = { ...lens }; for (const k in lens) if (lens[k] === d.id) lens[k] = k === 'x' ? 'time' : k === 'y' ? 'pitch' : k === 'z' ? 'rasa' : null;
      pushUndo(() => { dims.splice(i, 0, d); lens = old; relayout(); renderRail(); });
      closePop(); relayout(); renderRail(); renderSide();
    };
  });
}
function addDimension() {
  const opts = nodes.filter(visibleNode).map((n) => `<option value="${n.id}">${esc(n.title)}</option>`).join('');
  popup(`<h3>New dimension</h3>
   <div class="f"><label for="ndName">name</label><input type="text" id="ndName" value="darkness"></div>
   <div class="f"><label>kind</label><div style="display:flex;flex-wrap:wrap;gap:6px"><button data-t="set" class="on">hand-set slider</button><button data-t="formula">formula</button><button data-t="axis">axis between two nodes</button></div></div>
   <div id="ndMore"></div>
   <div class="acts2"><button data-close>Cancel</button><button class="primary" id="ndOk">Add and put on Z</button></div>`, () => {
    let t = 'set';
    const more = () => {
      $('#ndMore').innerHTML = t === 'formula' ? `<div class="f"><label for="ndF">formula</label><input type="text" id="ndF" value="loud * (1 - bright) * 10" spellcheck="false"></div>`
        : t === 'axis' ? `<div class="f"><label>pole A</label><select id="ndA">${opts}</select></div><div class="f"><label>pole B</label><select id="ndB">${opts}</select></div>`
          : `<p class="from">Every node starts with no value. Select a node and drag its slider in the side panel.</p>`;
      if (t === 'axis') { $('#ndA').value = 'm2'; $('#ndB').value = 'schism'; }
    };
    more();
    $('#popCard').querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { t = b.dataset.t; $('#popCard').querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === b)); $('#ndName').value = t === 'axis' ? 'calm ↔ heavy' : t === 'formula' ? 'weight' : 'darkness'; more(); });
    $('#ndOk').onclick = () => {
      const id = 'u' + Date.now(); const name = $('#ndName').value || 'new';
      let d;
      if (t === 'formula') { if (!compileFormula($('#ndF').value)) { $('#ndF').style.borderColor = '#e5484d'; return; } d = { id, name, kind: 'formula', formula: $('#ndF').value, min: 0, max: 10 }; }
      else if (t === 'axis') d = { id, name, kind: 'axis', a: $('#ndA').value, b: $('#ndB').value, min: 0, max: 1 };
      else d = { id, name, kind: 'set', min: 0, max: 10 };
      dims.splice(dims.findIndex((x) => x.kind === 'rasaw'), 0, d);
      pushUndo(() => { dims.splice(dims.indexOf(d), 1); });
      closePop(); D = dimById(); setLens({ ...lens, z: id });
    };
  });
}

// ---------- side panel ----------
const side = $('#side');
function renderSide() {
  if (!selected.size) { side.innerHTML = '<p class="empty">Select a node to see what it holds. Shift-click a second one to see what joins them.</p>'; return; }
  if (selected.size > 1) {
    const ns = [...selected].map((id) => byId[id]);
    const between = links.filter((l) => selected.has(l.a) && selected.has(l.b));
    side.innerHTML = `<div class="kind">${ns.length} selected</div>${ns.map((n) => `<div class="lk"><span class="sw" style="background:${KINDS[n.kind].col}"></span>${esc(n.title)}</div>`).join('')}
      <h2>Joined by</h2>${between.length ? between.map(linkRow).join('') : '<p class="empty">Nothing yet. Drag the + handle from one onto another, or press K.</p>'}
      <h2>Pulls them apart</h2><p class="empty">${spreadFor([...selected]).map(([d]) => esc(d.name)).join(', ') || 'they are alike on every dimension'}</p>`;
    wireSide(); return;
  }
  const n = byId[[...selected][0]];
  const rows = dims.filter((d) => d.kind !== 'rasaw' && d.kind !== 'cat' && d.id !== 'rasa').map((d) => {
    const v = val(n, d.id), t = norm(n, d.id);
    if (d.kind === 'set') return `<div class="row"><span>${esc(d.name)}</span><input type="range" min="${d.min}" max="${d.max}" step="0.5" value="${v ?? d.min}" data-set="${d.id}" aria-label="${esc(d.name)}"><span>${v === undefined ? '–' : +(+v).toFixed(1)}</span></div>`;
    if (v === undefined) return '';
    return `<div class="row"><span>${esc(d.name)}</span><div class="bar"><span style="width:${(t * 100).toFixed(0)}%"></span></div><span>${d.tick ? d.tick(v) : +(+v).toFixed(2)}</span></div>`;
  }).join('');
  const feel = Object.entries(n.v.r || {}).filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).map(([k, w]) => `<div class="row"><span>${k}</span><div class="bar"><span style="width:${w * 100}%;background:${RASA[k].col}"></span></div><span>${w.toFixed(1)}</span></div>`).join('');
  const ls = links.filter((l) => l.a === n.id || l.b === n.id);
  side.innerHTML = `<div class="kind">${KINDS[n.kind].name}${n.word ? ' · your word' + (n.bhava ? `, linked to <b>${n.bhava}</b> (${BHAVAS[n.bhava]?.[0] || ''})` : '') : ''}${n.pinned ? ' · pinned' : ''}</div>
   <div class="title">${esc(n.title)}</div>
   <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">
    ${n.kind === 'raga' ? '<button id="openRaga" class="primary">Open raga body</button>' : ''}
    ${n.kind === 'sitting' ? `<button id="openSit">${expanded.has(n.id) ? 'Close sitting' : 'Open sitting (' + (n.children || []).length + ')'}</button>` : ''}
    ${n.parent ? `<button id="toParent">In: ${esc(byId[n.parent].title)}</button>` : ''}
    <button id="pin">${n.pinned ? 'Unpin' : 'Pin here'} (P)</button></div>
   ${feel ? '<h2>Feelings</h2>' + feel : ''}
   <h2>Values</h2>${rows}
   <h2>Links (${ls.length})</h2>${ls.map(linkRow).join('') || '<p class="empty">None. Drag the + handle onto another node.</p>'}`;
  wireSide(n);
}
function linkRow(l) {
  const sel = [...selected][0]; const other = byId[l.a === sel ? l.b : l.a];
  const arrow = l.a === sel ? '→' : '←';
  const col = l.f ? RASA[l.f].col : '#7c8598';
  return `<div class="lk"><span class="sw" style="background:${col}"></span><span style="flex:1">${l.sug ? '<i style="color:var(--dim)">suggested</i> ' : ''}${esc(l.kind)} ${arrow} ${esc(other?.title || '')}</span>${l.sug ? `<button data-acc="${l.id}" aria-label="Accept">✓</button><button data-rej="${l.id}" aria-label="Dismiss">✕</button>` : `<button data-del="${l.id}" aria-label="Remove link">✕</button>`}</div>`;
}
function wireSide(n) {
  side.querySelectorAll('[data-acc]').forEach((b) => b.onclick = () => { const l = links.find((x) => x.id === b.dataset.acc); l.sug = false; if (l.obj) { linkGroup.remove(l.obj); l.obj = null; } pushUndo(() => { l.sug = true; computeLit(); renderSide(); }); computeLit(); renderSide(); });
  side.querySelectorAll('[data-rej],[data-del]').forEach((b) => b.onclick = () => { const l = links.find((x) => x.id === (b.dataset.rej || b.dataset.del)); removeLink(l); pushUndo(() => { links.push(l); l.obj = null; computeLit(); renderSide(); }); });
  side.querySelectorAll('[data-set]').forEach((r) => {
    let before;
    r.addEventListener('pointerdown', () => { before = n.v[r.dataset.set]; });
    r.addEventListener('input', () => { n.v[r.dataset.set] = +r.value; r.nextElementSibling.textContent = r.value; relayout(); });
    r.addEventListener('change', () => { const k = r.dataset.set, b = before; pushUndo(() => { if (b === undefined) delete n.v[k]; else n.v[k] = b; relayout(); renderSide(); }); });
  });
  if (!n) return;
  const o = $('#openRaga'); if (o) o.onclick = () => openRagaFor(n);
  const s = $('#openSit'); if (s) s.onclick = () => toggleSitting(n);
  const p = $('#toParent'); if (p) p.onclick = () => { selected.clear(); selected.add(n.parent); afterSelect(); };
  $('#pin').onclick = () => togglePin(n);
}
function togglePin(n) { n.pinned = !n.pinned; if (n.pinned) n.target.copy(n.pos); pushUndo(() => togglePin(n)); relayout(); renderSide(); }

// ---------- footer ----------
$('#sliceAt').oninput = (e) => { sliceAt = +e.target.value; paint(); };
$('#sliceW').oninput = (e) => { sliceW = +e.target.value; paint(); };
$('#kinds').innerHTML = Object.entries(KINDS).map(([k, v]) => `<button class="on" data-kind="${k}" style="min-height:30px;padding:2px 8px;font-size:12.5px">${v.name}</button>`).join('');
$('#kinds').onclick = (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; const k = b.dataset.kind; shownKinds.has(k) ? shownKinds.delete(k) : shownKinds.add(k); b.classList.toggle('on'); relayout(); computeLit(); };
$('#allLinks').onclick = () => { showAll = !showAll; $('#allLinks').classList.toggle('on', showAll); linksDirty = true; };
$('#reach').onchange = (e) => { reach = +e.target.value; computeLit(); };

// ---------- keys ----------
window.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea') || pop.style.display === 'flex') return;
  if ($('#capture').style.display === 'flex') { if (e.key === 'Escape') closeCapture(); return; }
  if (ragaOpen) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); const f = undo.pop(); f && f(); return; }
  if (k === 'l') $('#allLinks').click();
  else if (k === 'p' && selected.size === 1) togglePin(byId[[...selected][0]]);
  else if (k === 'm') { e.preventDefault(); openCapture(); }
  else if (k === 'k' && selected.size === 2) { const [a, b] = [...selected].map((id) => byId[id]); const c = project(a.pos.clone().lerp(b.pos, .5)); openRing(a, b, c.x, c.y); }
  else if (k === 'escape') { selected.clear(); ring.style.display = 'none'; afterSelect(); }
});

// ---------- capture card ----------
const cap = $('#capture');
const capState = { rasas: new Set(['shringara']), intensity: 6, word: null, bhava: null, mode: null, sugg: true, trimL: .06, trimR: .97, box: null, out: [] };
const learned = {};
$('#mapBtn').onclick = openCapture;
function openCapture() {
  cap.style.display = 'flex';
  capState.rasas = new Set(['shringara']); capState.intensity = 6; capState.word = null; capState.bhava = null; capState.mode = null; capState.box = null; capState.out = []; capState.sugg = true;
  $('#cTitle').value = 'tivra Ma kept pulling up'; $('#cWord').value = ''; $('#cNote').value = ''; $('#sugg').style.display = 'none'; $('#len').value = 8; $('#lenV').textContent = '8 s';
  renderCapRasa(); renderInt(); renderCapLinks(); drawSpec(); placeTrim(); $('#cTitle').focus();
}
function closeCapture() { cap.style.display = 'none'; stopRec(); }
$('#cCancel').onclick = closeCapture;
cap.addEventListener('click', (e) => { if (e.target === cap) closeCapture(); });
function renderCapRasa() {
  $('#cRasa').innerHTML = RASAS.map((r) => `<button data-r="${r.id}" class="${capState.rasas.has(r.id) ? 'on' : ''}" title="${r.id} · ${r.en}" aria-label="${r.id}" style="background:${r.col}"></button>`).join('') + `<span id="mis" style="font-size:13px;color:#f3c77b;flex-basis:100%"></span>`;
  mismatch();
}
$('#cRasa').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; const r = b.dataset.r; capState.rasas.has(r) ? capState.rasas.delete(r) : capState.rasas.add(r); renderCapRasa(); };
function mismatch() {
  // §5.3: does this moment sound like your other moments of that rasa?
  const me = { loud: .4, bright: .5 }, el = $('#mis'); if (!el) return;
  for (const r of capState.rasas) {
    const same = nodes.filter((n) => n.kind === 'moment' && val(n, 'rasa') === RASA[r].i && n.v.loud !== undefined);
    if (same.length < 1) continue;
    const L = same.reduce((a, n) => a + n.v.loud, 0) / same.length, B = same.reduce((a, n) => a + n.v.bright, 0) / same.length;
    if (Math.abs(L - me.loud) > .3 || Math.abs(B - me.bright) > .3) {
      const near = RASAS.map((x) => { const s = nodes.filter((n) => n.kind === 'moment' && val(n, 'rasa') === x.i); if (!s.length) return [x.id, 9]; return [x.id, Math.hypot(s.reduce((a, n) => a + n.v.loud, 0) / s.length - me.loud, s.reduce((a, n) => a + n.v.bright, 0) / s.length - me.bright)]; }).sort((a, b) => a[1] - b[1]).slice(0, 2).map((x) => x[0]);
      el.textContent = `Your other ${r} moments are ${L > me.loud ? 'louder' : 'softer'} and ${B > me.bright ? 'brighter' : 'darker'} than this one. By sound it sits nearer ${near.join(' and ')}. Your call.`;
      return;
    }
  }
  el.textContent = '';
}
function renderInt() { $('#cInt').innerHTML = Array.from({ length: 10 }, (_, i) => `<button data-i="${i + 1}" class="${i < capState.intensity ? 'on' : ''}" aria-label="intensity ${i + 1}"></button>`).join(''); }
$('#cInt').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { capState.intensity = +b.dataset.i; renderInt(); } };
function renderCapLinks() {
  $('#cLinks').innerHTML = `${capState.sugg ? `<span class="tag">Yaman <i style="color:var(--dim)">suggested</i><button id="unsug" aria-label="Remove suggestion" style="min-height:24px;padding:0 6px">✕</button></span>` : ''}
   <select id="cLinkTo" aria-label="Link to a node"><option value="">+ search the map</option>${nodes.filter((n) => !n.word).map((n) => `<option value="${n.id}">${esc(n.title)}</option>`).join('')}</select>`;
  if ($('#unsug')) $('#unsug').onclick = () => { capState.sugg = false; renderCapLinks(); };
}
// suggestions (§5.2)
function lev(a, b) { const m = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; }
function suggestFor(w) {
  w = w.trim().toLowerCase(); if (w.length < 3) return [];
  let out = [];
  if (learned[w]) out.push(learned[w]);
  if (BHAVAS[w]) out.push(w);
  for (const [k, list] of Object.entries(WORDS)) if (k === w || k.startsWith(w) || (w.length > 4 && lev(k, w) <= 2)) out.push(...list);
  for (const [k, [gloss]] of Object.entries(BHAVAS)) if (gloss.includes(w)) out.push(k);
  return [...new Set(out)].slice(0, 3);
}
$('#cWord').addEventListener('input', () => {
  const w = $('#cWord').value, s = suggestFor(w), box = $('#sugg');
  capState.word = w.trim() || null; capState.bhava = s[0] || null; capState.mode = null;
  if (!s.length) { box.style.display = w.trim().length >= 3 ? 'block' : 'none'; box.innerHTML = `<div class="src">No close match in the Natyashastra list. “${esc(w)}” stays your own word.</div>`; return; }
  box.style.display = 'block';
  const lean = [...new Set(s.map((b) => BHAVAS[b][1]))];
  box.innerHTML = s.map((b, i) => `<span class="opt${i === 0 ? ' on' : ''}" data-b="${b}"><span class="sw" style="width:9px;height:9px;border-radius:50%;background:${RASA[BHAVAS[b][1]].col}"></span><b>${b}</b> (${BHAVAS[b][0]})</span>`).join('')
    + `<div class="src">Natyashastra bhavas${learned[w.trim().toLowerCase()] ? ' · first one is your earlier choice' : ''}. Leans to: ${lean.join(', ')}.</div>
    <div class="acts"><button data-m="keep">keep my word</button><button data-m="link" class="primary">link to one</button><button data-m="replace">replace with one</button></div><div class="src" id="suggRes"></div>`;
});
$('#sugg').addEventListener('click', (e) => {
  const o = e.target.closest('.opt'); if (o) { capState.bhava = o.dataset.b; $('#sugg').querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x === o)); return; }
  const m = e.target.closest('[data-m]'); if (!m) return;
  capState.mode = m.dataset.m;
  const w = capState.word.toLowerCase();
  if (capState.mode !== 'keep') learned[w] = capState.bhava;
  $('#sugg').querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === m));
  $('#suggRes').textContent = capState.mode === 'keep' ? `“${capState.word}” stays as it is, unlinked.` : capState.mode === 'link' ? `“${capState.word}” stays, joined to ${capState.bhava} by a resembles link.` : `Saved as ${capState.bhava}.`;
  const r = BHAVAS[capState.bhava][1]; if (capState.mode !== 'keep' && !capState.rasas.has(r)) { capState.rasas.add(r); renderCapRasa(); }
});
// spectrogram strip
const spec = $('#spec'), sctx = spec.getContext('2d');
const MEL = [[0, -1], [1.2, 2], [2, 4], [3.4, 6], [4.2, 7], [5.6, 6], [6.3, 4], [7.5, 2], [8.4, 4], [9.6, 6], [10.4, 9], [11.6, 11], [12.5, 12]];
function pitchAt(t) { t = ((t % 13) + 13) % 13; let p = MEL[0][1]; for (const [s, v] of MEL) if (t >= s) p = v; return p; }
function drawSpec() {
  const W = spec.width, H = spec.height, len = +$('#len').value, tEnd = 120;
  const img = sctx.createImageData(W, H);
  for (let x = 0; x < W; x++) {
    const t = tEnd - len + x / W * len, p = pitchAt(t), f0 = 146.8 * 2 ** (p / 12);
    const onset = (t % 1.1) < .08 ? 1 : 0;
    for (let y = 0; y < H; y++) {
      const f = 90 * 2 ** ((1 - y / H) * 4.6);
      let e = .04 + Math.random() * .05;
      for (let h = 1; h <= 8; h++) { const d = Math.abs(Math.log2(f / (f0 * h))) * 40; e += Math.exp(-d * d * .35) * (1.1 / Math.sqrt(h)); }
      if (f < 112 && f > 100) e += .3; // fan hum
      if (Math.abs(t - (tEnd - 3.2)) < .05) e += .6; // chair creak
      e += onset * .15;
      for (const b of capState.out) if (x / W >= b.x0 && x / W <= b.x1 && y / H >= b.y0 && y / H <= b.y1) e *= .08;
      e = Math.min(1, e);
      const i = (y * W + x) * 4;
      img.data[i] = 10 + Math.min(1, e * 1.6) * 230; img.data[i + 1] = 8 + e * e * 235; img.data[i + 2] = 30 + Math.sin(e * 3.1) * 110; img.data[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
  renderBoxes();
}
const strip = $('#strip');
function placeTrim() {
  strip.querySelectorAll('.trim,.shade').forEach((e) => e.remove());
  const add = (cls, css) => { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, css); strip.appendChild(d); return d; };
  add('shade', { left: 0, width: capState.trimL * 100 + '%' }); add('shade', { left: capState.trimR * 100 + '%', right: 0 });
  const L = add('trim', { left: `calc(${capState.trimL * 100}% - 6px)` }); L.dataset.side = 'L';
  const R = add('trim', { left: `calc(${capState.trimR * 100}% - 6px)` }); R.dataset.side = 'R';
}
function renderBoxes() {
  strip.querySelectorAll('.nbox').forEach((e) => e.remove());
  const all = [...capState.out.map((b) => ({ ...b, o: 1 })), ...(capState.box ? [capState.box] : [])];
  for (const b of all) { const d = document.createElement('div'); d.className = 'nbox' + (b.o ? ' out' : ''); Object.assign(d.style, { left: b.x0 * 100 + '%', width: (b.x1 - b.x0) * 100 + '%', top: b.y0 * 100 + '%', height: (b.y1 - b.y0) * 100 + '%' }); strip.appendChild(d); }
  $('#takeOut').disabled = !capState.box;
}
let sDrag = null;
strip.addEventListener('pointerdown', (e) => {
  const r = strip.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  strip.setPointerCapture(e.pointerId);
  const t = e.target.closest('.trim'); sDrag = t ? { side: t.dataset.side } : { x, y };
});
strip.addEventListener('pointermove', (e) => {
  if (!sDrag) return;
  const r = strip.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width, 0, 1), y = clamp((e.clientY - r.top) / r.height, 0, 1);
  if (sDrag.side === 'L') { capState.trimL = Math.min(x, capState.trimR - .05); placeTrim(); renderBoxes(); }
  else if (sDrag.side === 'R') { capState.trimR = Math.max(x, capState.trimL + .05); placeTrim(); renderBoxes(); }
  else { capState.box = { x0: Math.min(x, sDrag.x), x1: Math.max(x, sDrag.x), y0: Math.min(y, sDrag.y), y1: Math.max(y, sDrag.y) }; renderBoxes(); }
});
strip.addEventListener('pointerup', () => { if (sDrag && !sDrag.side && capState.box && (capState.box.x1 - capState.box.x0) < .01) capState.box = null; sDrag = null; renderBoxes(); });
$('#takeOut').onclick = () => { if (capState.box) { capState.out.push(capState.box); capState.box = null; drawSpec(); } };
$('#len').oninput = () => { $('#lenV').textContent = $('#len').value + ' s'; capState.out = []; capState.box = null; drawSpec(); };
let recT = null, recS = 0;
function stopRec() { if (recT) { clearInterval(recT); recT = null; $('#rec').textContent = '● Start'; $('#rec').classList.remove('on'); } }
$('#rec').onclick = () => {
  if (recT) { stopRec(); $('#len').value = Math.max(2, recS); $('#lenV').textContent = Math.max(2, recS) + ' s, start to stop'; capState.out = []; drawSpec(); return; }
  recS = 0; $('#rec').classList.add('on'); $('#rec').textContent = '■ Stop · 0 s';
  recT = setInterval(() => { recS++; $('#rec').textContent = `■ Stop · ${recS} s`; }, 1000);
};
function saveCapture(show) {
  stopRec();
  const id = 'new' + Date.now();
  const r = {}; const rs = [...capState.rasas]; rs.forEach((k, i) => { r[k] = +(1 - i * .25).toFixed(2); });
  const n = { id, kind: 'moment', title: $('#cTitle').value || 'untitled moment', v: { time: 30, pitch: 6, raga: .9, bright: .5, loud: .4, intensity: capState.intensity, prahar: 5, toolish: 3, r } };
  nodes.push(n); byId[id] = n; makeMesh(n); allocStems();
  const added = [n]; const newLinks = [];
  if (capState.sugg) newLinks.push({ a: id, b: 'yaman', kind: 'uses', s: 3, f: null, sug: true });
  const to = $('#cLinkTo').value; if (to) newLinks.push({ a: id, b: to, kind: 'resembles', s: 3, f: rs[0] || null, sug: false });
  if (capState.word) {
    const word = capState.mode === 'replace' ? capState.bhava : capState.word;
    let f = nodes.find((x) => x.kind === 'feeling' && x.title.toLowerCase() === word.toLowerCase());
    if (!f) {
      const lean = capState.bhava ? BHAVAS[capState.bhava][1] : rs[0];
      f = { id: id + 'f', kind: 'feeling', title: word, v: { r: lean ? { [lean]: 1 } : {}, intensity: capState.intensity, time: 30 }, word: capState.mode !== 'replace', bhava: capState.mode === 'link' ? capState.bhava : null };
      nodes.push(f); byId[f.id] = f; makeMesh(f); allocStems(); added.push(f);
    }
    newLinks.push({ a: id, b: f.id, kind: 'evokes', s: 4, f: rs[0] || null, sug: false });
  }
  newLinks.forEach((l, i) => { l.id = id + 'l' + i; links.push(l); });
  const front = camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(30));
  relayout(front);
  pushUndo(() => { for (const x of added) { nodeGroup.remove(x.mesh); nodes.splice(nodes.indexOf(x), 1); delete byId[x.id]; } newLinks.forEach((l) => { if (links.includes(l)) removeLink(l); }); allocStems(); selected.clear(); afterSelect(); relayout(); });
  cap.style.display = 'none';
  selected.clear(); if (show) selected.add(id); afterSelect();
}
$('#cSave').onclick = () => saveCapture(false);
$('#cSaveOpen').onclick = () => saveCapture(true);

// ---------- raga body ----------
let ragaOpen = false;
const raga = initRaga({
  THREE, OrbitControls,
  onClose: () => { ragaOpen = false; $('#raga').style.display = 'none'; },
  onSave: (def, fromNode) => {
    const id = 'rg' + Date.now();
    const n = { id, kind: 'raga', title: def.name, raga: def.name, def, v: { pitch: def.vadi, raga: 1, prahar: def.prah || 5, intensity: 6, r: { adbhuta: .6, shanta: .2 } } };
    nodes.push(n); byId[id] = n; makeMesh(n); allocStems();
    const l = { id: id + 'l', a: id, b: fromNode.id, kind: 'grew from', s: 4, f: 'adbhuta', sug: false }; links.push(l);
    pushUndo(() => { nodeGroup.remove(n.mesh); nodes.splice(nodes.indexOf(n), 1); delete byId[id]; removeLink(l); allocStems(); relayout(); });
    relayout(fromNode.pos.clone()); selected.clear(); selected.add(id); afterSelect();
  },
});
function openRagaFor(n) { ragaOpen = true; $('#raga').style.display = 'grid'; raga.open(n); }

// ---------- loop ----------
function resize() {
  const r = stage.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(stage);
const clock = new THREE.Clock();
function frameLoop() {
  requestAnimationFrame(frameLoop);
  if (ragaOpen) { raga.tick(); return; }
  const time = clock.getElapsedTime();
  controls.update();
  physics();
  for (const n of nodes) if (n.mesh) {
    n.mesh.position.copy(n.pos);
    if (n.kind === 'note') n.mesh.quaternion.copy(camera.quaternion);
    if (n.kind === 'pattern') n.mesh.rotation.x = .9;
  }
  let i = 0;
  for (const n of nodes) {
    const on = n.mesh?.visible && n.pos.distanceTo(n.target) > .6;
    const t = on ? n.target : n.pos;
    stemPos.set([n.pos.x, n.pos.y, n.pos.z, t.x, t.y, t.z], i * 6);
    tdotPos.set(on ? [t.x, t.y, t.z] : [1e5, 1e5, 1e5], i * 3); i++;
  }
  stemGeo.attributes.position.needsUpdate = true; tdotGeo.attributes.position.needsUpdate = true;
  stemGeo.computeBoundingSphere(); tdotGeo.computeBoundingSphere();
  rebuildLinks(time);
  renderer.render(scene, camera);
  updateLabels();
}
relayout(); renderRail(); renderSide(); computeLit(); resize(); frameLoop();
$('#hintX').onclick = () => { $('#hint').style.display = 'none'; };
window.__km = { nodes, links, selected, lens, afterSelect, setLens, openCapture, openRagaFor, byId, camera, controls, computeLit, toggleSitting };
