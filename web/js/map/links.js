// How a link looks: its feeling is in its shape and its motion (spec §3.4).
// Motion only while the link is touched (hovered or selected); a resting map is calm.
import * as THREE from '../../vendor/three.module.js';
import { RASA } from './glossary.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function pointAt(pts, t, out = new THREE.Vector3()) {
  const f = clamp(t, 0, 1) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f));
  return out.copy(pts[i]).lerp(pts[i + 1], f - i);
}
export class PolyCurve extends THREE.Curve {
  constructor(pts) { super(); this.pts = pts; }
  getPoint(t, out = new THREE.Vector3()) { return pointAt(this.pts, t, out); }
}

// the path of a link from A to B, bent by its feeling
export function linkPath(f, A, B, time = 0) {
  const dir = B.clone().sub(A), len = dir.length() || 1, nd = dir.clone().normalize();
  let u = new THREE.Vector3().crossVectors(nd, new THREE.Vector3(0, 1, 0));
  if (u.lengthSq() < 1e-3) u.set(1, 0, 0); u.normalize();
  const w = new THREE.Vector3().crossVectors(nd, u).normalize();
  const N = f === 'raudra' ? 14 : 48, pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, s = Math.sin(Math.PI * t), p = A.clone().addScaledVector(dir, t);
    if (f === 'shringara') p.addScaledVector(u, s * len * .16);
    else if (f === 'hasya') p.addScaledVector(u, Math.sin(t * Math.PI * 7) * .55 * s).addScaledVector(w, s * len * .05);
    else if (f === 'karuna') p.y -= s * len * .22;
    else if (f === 'raudra' && i > 0 && i < N) p.addScaledVector(u, (i % 2 ? 1 : -1) * .95);
    else if (f === 'bhayanaka') { const k = Math.sin(i * 12.9898 + time * 37) * 43758.5453; p.addScaledVector(u, ((k - Math.floor(k)) - .5) * .7 * s).addScaledVector(w, Math.sin(i * 7 + time * 29) * .25 * s); }
    else if (f === 'bibhatsa') { p.addScaledVector(u, Math.sin(t * Math.PI * 3) * .7 * s); if (t > .42 && t < .58) { const a = (t - .42) / .16 * Math.PI * 2; p.addScaledVector(u, Math.cos(a) * 1.1 - 1.1).addScaledVector(w, Math.sin(a) * 1.1); } }
    else if (f === 'adbhuta') p.addScaledVector(u, Math.cos(t * Math.PI * 9) * s).addScaledVector(w, Math.sin(t * Math.PI * 9) * s);
    pts.push(p);
  }
  return pts;
}

export function linkMesh(l, pts) {
  const g = new THREE.Group();
  const col = new THREE.Color(l.f ? RASA[l.f].col : '#7c8598');
  if (l.sug) { // suggested: a dotted line until you accept it
    const n = Math.max(3, Math.round(pts[0].distanceTo(pts[pts.length - 1]) / 2.2));
    const geo = new THREE.SphereGeometry(.22, 8, 6), mat = new THREE.MeshBasicMaterial({ color: '#9aa3b6', transparent: true, opacity: .7 });
    for (let i = 1; i < n; i++) { const d = new THREE.Mesh(geo, mat); d.position.copy(pointAt(pts, i / n)); g.add(d); }
    return { g, tube: null };
  }
  const rad = (l.f === 'shanta' ? .05 : .06) + (l.s || 3) * .045;
  const tube = new THREE.Mesh(new THREE.TubeGeometry(new PolyCurve(pts), l.f === 'raudra' ? 28 : 64, rad, 6, false),
    new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .35, transparent: true, opacity: l.f === 'shanta' ? .55 : .85 }));
  g.add(tube);
  return { g, tube };
}

export function makeBeads(l, parent) {
  const col = new THREE.Color(RASA[l.f].col).lerp(new THREE.Color('#fff'), .45);
  const cnt = l.f === 'shringara' ? 2 : 3, out = [];
  for (let i = 0; i < cnt; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(.3 + (l.s || 3) * .04, 10, 8), new THREE.MeshBasicMaterial({ color: col }));
    m.userData.t = i / cnt; parent.add(m); out.push(m);
  }
  return out;
}

const SPEED = { raudra: (t) => (Math.sin(t * 7) > 0 ? .035 : .002), karuna: () => .0025, hasya: () => .009, bibhatsa: (t) => (Math.floor(t * 1.4) % 2 ? .012 : 0), adbhuta: () => .005, bhayanaka: () => .007 };
const tmp = new THREE.Vector3();
export function moveBeads(l, beads, pts, time) {
  const f = l.f;
  beads.forEach((m, i) => {
    const sp = (SPEED[f] || (() => .006))(time);
    const t = (m.userData.t = (m.userData.t + sp) % 1);
    const tt = f === 'shringara' && i === 1 ? 1 - t : t;
    m.position.copy(pointAt(pts, tt, tmp));
    if (f === 'karuna') m.position.y -= ((t * 7) % 1) * 1.2;
    if (f === 'hasya') m.position.y += Math.abs(Math.sin(t * 60)) * .9;
    if (f === 'bhayanaka') { m.position.x += (Math.random() - .5) * .4; m.position.y += (Math.random() - .5) * .4; }
    let sc = 1;
    if (f === 'adbhuta') sc = .6 + Math.abs(Math.sin(time * 9 + i * 2)) * .9;
    if (f === 'shringara') sc = .8 + Math.sin(time * 2 + i) * .3;
    if (f === 'karuna') sc = 1 - ((t * 7) % 1) * .6;
    m.scale.setScalar(sc);
  });
}
