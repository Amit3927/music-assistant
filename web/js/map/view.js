// The knowledge map screen (spec §2 to §4, §7): a 3D space of nodes drawn from
// their own sound, quiet links that show their feeling, solid bodies that settle
// and stop, and dimensions you drag onto the axes. Draws only when something changes.
import * as THREE from '../../vendor/three.module.js';
import { OrbitControls } from '../../vendor/OrbitControls.js';
import { RAGAS } from '../music.js';
import { reportError } from '../bus.js';
import { RASAS, RASA, KINDS, LINK_KINDS, BHAVAS } from './glossary.js';
import { makeDims, createValues, compileFormula, STARTER_DIMS } from './values.js';
import { Physics } from './physics.js';
import { buildNode } from './shapes.js';
import { linkPath, linkMesh, makeBeads, moveBeads } from './links.js';
import { initRaga, ragaDef } from './raga-body.js';
import { newId } from './store.js';
import { MAP_HTML } from './markup.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const AX = { x: [-60, 60], y: [-26, 26], z: [-40, 40] };
const SLOTS = [['x', 'X'], ['y', 'Y'], ['z', 'Z'], ['colour', 'colour'], ['size', 'size'], ['slice', 'slice']];
const PRESETS = {
  'Default: time · pitch · rasa': { x: 'time', y: 'pitch', z: 'rasa', colour: 'rasa', size: 'intensity', slice: null },
  'Raga by feeling': { x: 'raga', y: 'pitch', z: 'rasa', colour: 'rasa', size: 'intensity', slice: null },
  'Rhythm over time': { x: 'time', y: 'cycle', z: 'layers', colour: 'kind', size: 'loud', slice: null },
};

// glyph size against the 120-wide box: big enough to read a shape when the map opens
const GLYPH = 1.8;

export class KnowledgeMap {
  constructor(root, data, { onCapture } = {}) {
    this.root = root; this.data = data; this.onCapture = onCapture;
    root.innerHTML = MAP_HTML;
    this.$ = (s) => root.querySelector(s.replace(/#([A-Za-z])/g, '#km-$1'));
    this.lens = { ...PRESETS['Default: time · pitch · rasa'] }; this.lensName = 'Default: time · pitch · rasa';
    this.selected = new Set(); this.expanded = new Set(); this.shown = new Set(Object.keys(KINDS));
    this.hover = null; this.showAll = false; this.reach = 1; this.sliceAt = 50; this.sliceW = 30;
    this.lit = new Set(); this.litLinks = new Set(); this.moving = new Set();
    this.linkObjs = new Map(); this.physics = new Physics(); this.dirty = true; this.seq = 0;
    this.stats = { frameMs: 0, frames: 0, drawn: 0, physicsSteps: 0 };
    this.openState = false; this.ragaOpen = false;
    this.initThree(); this.initUi();
    data.onChange((what) => this.onData(what));
  }

  // ---------- open / close ----------
  async open() {
    if (!this.loaded) {
      await this.data.ensure();
      if (!this.data.dims.length && !localStorage.getItem('km-starter')) { STARTER_DIMS.forEach((d) => this.data.putDim(d, { undo: false })); try { localStorage.setItem('km-starter', '1'); } catch { /* private mode */ } }
      this.loaded = true; this.rebuildAll();
    }
    this.openState = true; this.root.classList.remove('hidden');
    this.resize(); this.dirty = true; this.loop();
  }
  close() { this.openState = false; this.root.classList.add('hidden'); if (this.ragaOpen) this.closeRaga(); }
  isOpen() { return this.openState; }
  select(id) { this.selected.clear(); if (id) this.selected.add(id); this.afterSelect(); }

  // ---------- data ----------
  onData(what) {
    if (!this.loaded) return;
    if (what === 'nodes') { this.syncMeshes(); this.relayout(); }
    else if (what === 'dims') { this.relayout(); this.renderRail(); }
    else this.computeLit();
    this.renderSide();
  }
  rebuildAll() { this.syncMeshes(); this.relayout(); this.renderRail(); this.renderSide(); this.computeLit(); }
  syncMeshes(spawnAt) {
    const alive = new Set(this.data.nodes.map((n) => n.id));
    for (const g of [...this.nodeGroup.children]) if (!alive.has(g.userData.node.id)) this.nodeGroup.remove(g);
    for (const n of this.data.nodes) {
      if (n.mesh && n.mesh.parent) continue;
      if (n.kind === 'raga') { const d = n.def || ragaDef(n.raga || n.title); n._sw = d.sw; n._vadi = d.vadi; n._samvadi = d.samvadi; }
      const { g, R } = buildNode(THREE, n);
      g.userData.node = n; g.userData.mats = [];
      g.traverse((o) => { if (o.material) { o.material.userData.base = o.material.opacity; g.userData.mats.push(o.material); } });
      n.mesh = g; n.baseR = R; n._id = n._id ?? this.seq++;
      n.pos = n.pos || new THREE.Vector3(); n.vel = new THREE.Vector3(); n.target = n.target || new THREE.Vector3();
      if (spawnAt || this.spawnAt) { n.pos.copy(spawnAt || this.spawnAt); n.placed = true; }
      this.nodeGroup.add(g);
    }
    this.spawnAt = null;
    this.$('#empty').style.display = this.data.nodes.length ? 'none' : 'block';
  }
  get nodes() { return this.data.nodes; }
  visibleNode(n) { return this.shown.has(n.kind) && (!n.parent || this.expanded.has(n.parent)); }

  // ---------- three ----------
  initThree() {
    const canvas = this.canvas = this.$('#gl');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio));
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#06080d'); scene.fog = new THREE.Fog('#06080d', 170, 330);
    const cam = this.camera = new THREE.PerspectiveCamera(45, 1, .5, 1000);
    cam.position.set(30, 75, 175);
    const c = this.controls = new OrbitControls(cam, canvas);
    c.enableDamping = true; c.dampingFactor = .08; c.target.set(0, -6, 0);
    c.addEventListener('change', () => { this.dirty = true; });
    scene.add(new THREE.HemisphereLight('#c9d6ff', '#1a1410', 1.4));
    const sun = new THREE.DirectionalLight('#fff4e0', 1.6); sun.position.set(60, 120, 80); scene.add(sun);
    const box = new THREE.BoxGeometry(AX.x[1] - AX.x[0], AX.y[1] - AX.y[0], AX.z[1] - AX.z[0]);
    scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: '#2a3348', transparent: true, opacity: .7 })));
    const grid = new THREE.GridHelper(120, 12, '#1d2436', '#141a28'); grid.position.y = AX.y[0]; grid.scale.z = 80 / 120; scene.add(grid);
    const nm = new THREE.MeshBasicMaterial({ color: '#2a2030', transparent: true, opacity: .16, side: THREE.DoubleSide, depthWrite: false });
    this.noval = { x: new THREE.Mesh(new THREE.PlaneGeometry(80, 52), nm), y: new THREE.Mesh(new THREE.PlaneGeometry(120, 80), nm), z: new THREE.Mesh(new THREE.PlaneGeometry(120, 52), nm) };
    this.noval.x.rotation.y = Math.PI / 2; this.noval.x.position.x = AX.x[0] - 10;
    this.noval.y.rotation.x = Math.PI / 2; this.noval.y.position.y = AX.y[0] - 10;
    this.noval.z.position.z = AX.z[0] - 10;
    Object.values(this.noval).forEach((m) => { m.visible = false; scene.add(m); });
    this.nodeGroup = new THREE.Group(); this.linkGroup = new THREE.Group(); scene.add(this.nodeGroup, this.linkGroup);
    this.stemGeo = new THREE.BufferGeometry(); this.dotGeo = new THREE.BufferGeometry();
    scene.add(new THREE.LineSegments(this.stemGeo, new THREE.LineBasicMaterial({ color: '#8a7b55', transparent: true, opacity: .75 })));
    scene.add(new THREE.Points(this.dotGeo, new THREE.PointsMaterial({ color: '#d9c89c', size: .7 })));
    new ResizeObserver(() => this.resize()).observe(this.$('#stage'));
    this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2(); this.clock = new THREE.Clock();
    this.raga = initRaga({ THREE, OrbitControls, root: this.root, onClose: () => this.closeRaga(), onSave: (def, from) => this.saveRaga(def, from) });
  }
  resize() {
    const r = this.$('#stage').getBoundingClientRect();
    if (!r.width) return;
    this.renderer.setSize(r.width, r.height, false); this.camera.aspect = r.width / Math.max(1, r.height); this.camera.updateProjectionMatrix(); this.dirty = true;
  }

  // ---------- layout ----------
  relayout() {
    this.dims = makeDims(this.data.dims, this.nodes);
    this.V = createValues(this.dims, this.data.byId);
    for (const k of ['x', 'y', 'z', 'colour', 'size', 'slice']) if (this.lens[k] && !this.V.D[this.lens[k]]) this.lens[k] = k === 'x' ? 'time' : k === 'y' ? 'pitch' : k === 'z' ? 'rasa' : null;
    for (const n of this.nodes) {
      if (!n.mesh) continue;
      if (n.pinned) n.target.set(...n.pinned);
      else n.target.set(this.axisPos('x', n), this.axisPos('y', n), this.axisPos('z', n));
      const s = this.lens.size ? this.V.norm(n, this.lens.size) : undefined;
      n.scale = s === undefined ? .85 : .7 + s * .95; n.mesh.scale.setScalar(n.scale * GLYPH); n.r = n.baseR * n.scale * GLYPH;
      if (!n.placed) { n.pos.copy(n.target); n.placed = true; }
    }
    for (const k of ['x', 'y', 'z']) this.noval[k].visible = this.nodes.some((n) => this.visibleNode(n) && this.V.val(n, this.lens[k]) === undefined);
    this.stemPos = new Float32Array(this.nodes.length * 6); this.stemGeo.setAttribute('position', new THREE.BufferAttribute(this.stemPos, 3));
    this.dotPos = new Float32Array(this.nodes.length * 3); this.dotGeo.setAttribute('position', new THREE.BufferAttribute(this.dotPos, 3));
    this.physics.wake(); this.paint(); this.buildAxisLabels(); this.renderSlots(); this.dirty = true;
    this.$('#note').textContent = `${this.nodes.length} nodes · ${this.data.links.length} links · saved on this laptop`;
  }
  axisPos(axis, n) {
    const [a, b] = AX[axis], id = this.lens[axis];
    if (!id) return (a + b) / 2;
    const t = this.V.norm(n, id);
    return t === undefined ? a - 10 : a + t * (b - a);
  }

  // ---------- appearance ----------
  colourOf(n) {
    const id = this.lens.colour;
    if (!id || id === 'kind') return new THREE.Color(KINDS[n.kind].col);
    if (id === 'rasa') { const r = this.V.val(n, 'rasa'); return new THREE.Color(r === undefined ? '#6b7385' : RASAS[r].col); }
    const t = this.V.norm(n, id);
    return t === undefined ? new THREE.Color('#4f5666') : new THREE.Color('#3b5b8c').lerp(new THREE.Color('#ffb347'), t);
  }
  inSlice(n) {
    if (!this.lens.slice) return true;
    const t = this.V.norm(n, this.lens.slice);
    return t !== undefined && Math.abs(t * 100 - this.sliceAt) <= this.sliceW / 2;
  }
  paint() {
    for (const n of this.nodes) {
      const g = n.mesh; if (!g) continue;
      g.visible = this.visibleNode(n);
      const c = this.colourOf(n);
      let op = 1;
      if (this.selected.size && !this.lit.has(n.id)) op = .22;
      if (!this.inSlice(n)) op = Math.min(op, .1);
      for (const m of g.userData.mats) { m.color.copy(c); if (m.emissive) m.emissive.copy(c); m.opacity = (m.userData.base ?? 1) * op; m.depthWrite = op > .5 && (m.userData.base ?? 1) > .5; }
    }
    this.dirty = true;
  }

  // ---------- links ----------
  computeLit() {
    const lit = new Set(), litLinks = new Set(), moving = new Set(), adj = {};
    for (const l of this.data.links) { if (l.sug) continue; (adj[l.a] ||= []).push(l); (adj[l.b] ||= []).push(l); }
    if (this.selected.size === 1) {
      const start = [...this.selected][0]; let front = [start]; lit.add(start);
      for (let s = 0; s < this.reach; s++) {
        const next = [];
        for (const id of front) for (const l of adj[id] || []) { const o = l.a === id ? l.b : l.a; litLinks.add(l.id); moving.add(l.id); if (!lit.has(o)) { lit.add(o); next.push(o); } }
        front = next;
      }
    } else if (this.selected.size > 1) {
      this.selected.forEach((id) => lit.add(id));
      for (const l of this.data.links) if (!l.sug && this.selected.has(l.a) && this.selected.has(l.b)) { litLinks.add(l.id); moving.add(l.id); }
    }
    for (const l of this.data.links) if (l.sug && (this.selected.has(l.a) || this.selected.has(l.b))) { lit.add(l.a); lit.add(l.b); }
    if (this.hover) for (const l of adj[this.hover.id] || []) { litLinks.add(l.id); moving.add(l.id); }
    Object.assign(this, { lit, litLinks, moving });
    this.linksDirty = true; this.paint();
  }
  linkVisible(l) {
    const a = this.data.byId[l.a], b = this.data.byId[l.b];
    if (!a || !b || !this.visibleNode(a) || !this.visibleNode(b)) return false;
    if (l.sug) return this.selected.has(l.a) || this.selected.has(l.b);
    return this.showAll || this.litLinks.has(l.id);
  }
  drawLinks(time) {
    let animating = false;
    const live = new Set();
    for (const l of this.data.links) {
      let o = this.linkObjs.get(l.id);
      if (!this.linkVisible(l)) { if (o) { this.linkGroup.remove(o.g); o.beads?.forEach((m) => this.linkGroup.remove(m)); this.linkObjs.delete(l.id); } continue; }
      live.add(l.id);
      const a = this.data.byId[l.a], b = this.data.byId[l.b], moving = this.moving.has(l.id) && !this.showAllOnly(l);
      const key = `${l.f}|${l.sug}|${l.s}`;
      if (!o || this.linksDirty || o.key !== key || (moving && l.f === 'bhayanaka')) {
        const A = edge(a, b.pos), B = edge(b, a.pos);
        const pts = linkPath(l.f, A, B, moving ? time : 0);
        if (o) this.linkGroup.remove(o.g);
        const { g, tube } = linkMesh(l, pts);
        o = { ...(o || {}), g, tube, pts, key }; this.linkObjs.set(l.id, o); this.linkGroup.add(g);
      }
      const wantBeads = moving && !l.sug && l.f && l.f !== 'shanta';
      if (wantBeads && !o.beads) o.beads = makeBeads(l, this.linkGroup);
      if (!wantBeads && o.beads) { o.beads.forEach((m) => this.linkGroup.remove(m)); o.beads = null; }
      if (o.beads) { moveBeads(l, o.beads, o.pts, time); animating = true; }
      if (o.tube) o.tube.material.opacity = l.f === 'bhayanaka' && moving ? .5 + Math.random() * .45 : (l.f === 'shanta' ? .55 : .85);
      if (moving && l.f === 'bhayanaka') animating = true;
    }
    for (const [id, o] of this.linkObjs) if (!live.has(id)) { this.linkGroup.remove(o.g); o.beads?.forEach((m) => this.linkGroup.remove(m)); this.linkObjs.delete(id); }
    this.linksDirty = false;
    return animating;
  }
  showAllOnly(l) { return this.showAll && !this.litLinks.has(l.id); }

  // ---------- loop: draw only when something changed ----------
  loop() {
    if (this.looping) return;
    this.looping = true;
    const tick = () => {
      if (!this.openState) { this.looping = false; return; }
      requestAnimationFrame(tick);
      try { this.frame(); } catch (e) { reportError(e); }
    };
    requestAnimationFrame(tick);
  }
  frame() {
    const t0 = performance.now();
    if (this.ragaOpen) { this.raga.tick(); return; }
    this.controls.update();
    const vis = this.nodes.filter((n) => n.mesh && this.visibleNode(n));
    const moved = this.physics.step(vis, this.dragNode);
    if (moved) { this.linksDirty = true; this.stats.physicsSteps++; }
    const time = this.clock.getElapsedTime();
    const animating = this.drawLinks(time);
    if (!moved && !animating && !this.dirty) return;     // nothing changed: skip drawing
    let i = 0;
    for (const n of this.nodes) {
      if (!n.mesh) continue;
      n.mesh.position.copy(n.pos);
      if (n.mesh.userData.billboard) n.mesh.quaternion.copy(this.camera.quaternion);
      const on = n.mesh.visible && n.pos.distanceTo(n.target) > .6, t = on ? n.target : n.pos;
      this.stemPos.set([n.pos.x, n.pos.y, n.pos.z, t.x, t.y, t.z], i * 6);
      this.dotPos.set(on ? [t.x, t.y, t.z] : [1e5, 1e5, 1e5], i * 3); i++;
    }
    this.stemGeo.attributes.position.needsUpdate = true; this.dotGeo.attributes.position.needsUpdate = true;
    this.stemGeo.computeBoundingSphere(); this.dotGeo.computeBoundingSphere();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
    this.dirty = false;
    this.stats.drawn++; this.stats.frameMs = this.stats.frameMs * .9 + (performance.now() - t0) * .1;
  }

  // ---------- labels ----------
  buildAxisLabels() {
    const out = [], mk = (text, pos, cls = '') => out.push({ text, pos, cls });
    const [x0, x1] = AX.x, [y0, y1] = AX.y, [z0, z1] = AX.z, V3 = (a, b, c) => new THREE.Vector3(a, b, c);
    for (const axis of ['x', 'y', 'z']) {
      const d = this.V.D[this.lens[axis]]; if (!d) continue;
      const along = (t) => (axis === 'x' ? V3(x0 + t * (x1 - x0), y0, z1 + 4) : axis === 'y' ? V3(x0 - 4, y0 + t * (y1 - y0), z1) : V3(x1 + 5, y0, z0 + t * (z1 - z0)));
      const tp = axis === 'y' ? along(1.1) : along(.5).add(axis === 'x' ? V3(0, -6, 4) : V3(26, -6, 0));
      mk(axis.toUpperCase() + ' · ' + d.name + ' →', tp, 'axis');
      if (d.id === 'rasa') RASAS.forEach((r, i) => mk(r.id, along(i / 8)));
      else if (d.id === 'kind') Object.values(KINDS).forEach((k, i) => mk(k.name, along(i / 9)));
      else for (let i = 0; i <= 4; i++) { const v = d.min + (d.max - d.min) * i / 4; mk(d.tick ? d.tick(v) : (Math.abs(v) < 10 ? +v.toFixed(2) : Math.round(v)) + (d.unit && i === 4 ? ' ' + d.unit : ''), along(i / 4)); }
      if (this.noval[axis].visible) mk('no value', axis === 'x' ? V3(x0 - 10, y1 + 4, z0) : axis === 'y' ? V3(x0, y0 - 10, z1 + 6) : V3(x0, y1 + 4, z0 - 10));
    }
    this.axisLabels = out; this.dirty = true;
  }
  project(p) {
    const v = p.clone().project(this.camera), r = this.canvas.getBoundingClientRect();
    return { x: (v.x + 1) / 2 * r.width, y: (1 - v.y) / 2 * r.height, ok: v.z < 1 };
  }
  updateLabels() {
    const out = [];
    for (const a of this.axisLabels || []) { const p = this.project(a.pos); if (p.ok) out.push(`<div class="lab ${a.cls}" style="left:${p.x}px;top:${p.y}px">${esc(a.text)}</div>`); }
    const named = new Set(this.selected); if (this.selected.size === 1) this.lit.forEach((id) => named.add(id));
    for (const id of named) {
      const n = this.data.byId[id]; if (!n?.mesh?.visible) continue;
      const p = this.project(n.pos.clone().add(new THREE.Vector3(0, n.r + 1.6, 0)));
      if (p.ok) out.push(`<div class="lab" style="left:${p.x}px;top:${p.y}px;color:${this.selected.has(id) ? '#fff' : '#c6cbd6'}">${esc(n.title)}</div>`);
    }
    this.$('#labels').innerHTML = out.join('');
    this.placeHandle();
  }

  // ---------- UI wiring ----------
  initUi() {
    const $ = this.$, cv = this.canvas, tip = $('#tip');
    $('#close').onclick = () => this.close();
    $('#mapBtn').onclick = () => this.onCapture && this.onCapture();
    $('#hintX').onclick = () => { $('#hint').style.display = 'none'; try { localStorage.setItem('km-hint', '0'); } catch { /* */ } };
    try { if (localStorage.getItem('km-hint') === '0') $('#hint').style.display = 'none'; } catch { /* */ }
    $('#allLinks').onclick = () => this.toggleAll();
    $('#reach').onchange = (e) => { this.reach = +e.target.value; this.computeLit(); };
    $('#sliceAt').oninput = (e) => { this.sliceAt = +e.target.value; this.paint(); };
    $('#sliceW').oninput = (e) => { this.sliceW = +e.target.value; this.paint(); };
    $('#kinds').innerHTML = Object.entries(KINDS).map(([k, v]) => `<button class="on" data-kind="${k}" style="min-height:30px;padding:2px 8px;font-size:12.5px">${v.name}</button>`).join('');
    $('#kinds').onclick = (e) => { const b = e.target.closest('[data-kind]'); if (!b) return; const k = b.dataset.kind; this.shown.has(k) ? this.shown.delete(k) : this.shown.add(k); b.classList.toggle('on'); this.relayout(); this.computeLit(); };
    $('#new').onclick = () => this.newNode();
    $('#export').onclick = async () => { try { const r = await this.data.exportMarkdown(); this.popup(`<h3>Exported</h3><p class="from">One Markdown file per node, links as [[name]]. Open the folder in Obsidian or any editor:</p><p><code>${esc(r.folder)}</code></p><div class="acts2"><button data-close class="primary">OK</button></div>`); } catch (e) { reportError(e); } };
    // pointer
    cv.addEventListener('pointermove', (ev) => {
      if (this.linking) return;
      if (this.downNode && !this.dragNode && this.downAt && Math.hypot(ev.clientX - this.downAt.x, ev.clientY - this.downAt.y) > 5) {
        this.dragNode = this.downNode; this.controls.enabled = false; this.dragFrom = this.dragNode.pos.clone();
        this.dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()).negate(), this.dragNode.pos);
      }
      if (this.dragNode) { const p = this.planePoint(ev, this.dragPlane); if (p) { this.dragNode.pos.copy(p); this.physics.wake(); } return; }
      const n = this.pick(ev);
      if (n !== this.hover) { this.hover = n; this.computeLit(); }
      if (n) { tip.style.display = 'block'; tip.style.left = ev.offsetX + 14 + 'px'; tip.style.top = ev.offsetY + 10 + 'px'; tip.innerHTML = `${esc(n.title)}<small>${KINDS[n.kind].name}${n.word ? ' · your word' : ''}${n.pinned ? ' · pinned' : ''}</small>`; cv.style.cursor = 'pointer'; }
      else { tip.style.display = 'none'; cv.style.cursor = ''; }
    });
    cv.addEventListener('pointerleave', () => { if (!this.dragNode && this.hover) { this.hover = null; tip.style.display = 'none'; this.computeLit(); } });
    cv.addEventListener('pointerdown', (ev) => { this.downAt = { x: ev.clientX, y: ev.clientY }; this.downNode = this.pick(ev); });
    window.addEventListener('pointerup', (ev) => {
      if (!this.openState) return;
      if (this.dragNode) {
        const n = this.dragNode, from = this.dragFrom.clone();
        if (n.pinned) { n.pinned = n.pos.toArray().map((x) => +x.toFixed(2)); this.data.putNode(n); }
        else this.data.pushUndo(() => { n.pos.copy(from); this.physics.wake(); });
        this.dragNode = null; this.controls.enabled = true; this.physics.wake();
      } else if (this.downAt && ev.target === cv && Math.hypot(ev.clientX - this.downAt.x, ev.clientY - this.downAt.y) <= 5) {
        const n = this.downNode;
        if (!n) { if (this.selected.size) this.select(null); }
        else if (ev.shiftKey) { this.selected.has(n.id) ? this.selected.delete(n.id) : this.selected.add(n.id); this.afterSelect(); }
        else this.select(n.id);
      }
      this.downAt = null; this.downNode = null;
    });
    cv.addEventListener('dblclick', (ev) => { const n = this.pick(ev); if (n?.kind === 'raga') this.openRaga(n); if (n?.kind === 'sitting') this.toggleSitting(n); });
    // link handle
    const handle = $('#handle');
    handle.addEventListener('pointerdown', (ev) => {
      ev.preventDefault(); handle.setPointerCapture(ev.pointerId);
      this.linking = this.data.byId[[...this.selected][0]]; this.controls.enabled = false;
      this.linkLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([this.linking.pos, this.linking.pos]), new THREE.LineDashedMaterial({ color: '#f0b54a', dashSize: 1, gapSize: .6 }));
      this.scene.add(this.linkLine);
    });
    handle.addEventListener('pointermove', (ev) => {
      if (!this.linking) return;
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()).negate(), this.linking.pos);
      const p = this.planePoint(ev, pl) || this.linking.pos.clone(); const t = this.pick(ev); if (t && t !== this.linking) p.copy(t.pos);
      this.linkLine.geometry.setFromPoints([this.linking.pos, p]); this.linkLine.computeLineDistances(); this.dirty = true;
    });
    handle.addEventListener('pointerup', (ev) => {
      if (!this.linking) return;
      const t = this.pick(ev), from = this.linking;
      this.scene.remove(this.linkLine); this.linkLine = null; this.linking = null; this.controls.enabled = true; this.dirty = true;
      const r = this.$('#stage').getBoundingClientRect();
      if (t && t !== from) this.openRing(from, t, ev.clientX - r.left, ev.clientY - r.top);
    });
    // rail + slots
    const rail = $('#rail'), slots = $('#slots');
    rail.addEventListener('dragstart', (e) => { const c = e.target.closest('.chip'); if (c) e.dataTransfer.setData('text/plain', c.dataset.d); });
    rail.addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) this.editDimension(this.V.D[c.dataset.d]); });
    rail.addEventListener('keydown', (e) => { const c = e.target.closest('.chip'); if (c && e.key === 'Enter') this.editDimension(this.V.D[c.dataset.d]); });
    slots.addEventListener('dragover', (e) => { const s = e.target.closest('.slot'); if (s) { e.preventDefault(); s.classList.add('over'); } });
    slots.addEventListener('dragleave', (e) => { const s = e.target.closest('.slot'); if (s) s.classList.remove('over'); });
    slots.addEventListener('dragstart', (e) => { const c = e.target.closest('.chip'); if (c) e.dataTransfer.setData('text/plain', c.dataset.d); });
    slots.addEventListener('drop', (e) => { const s = e.target.closest('.slot'); if (!s) return; e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (this.V.D[id]) this.setLens({ ...this.lens, [s.dataset.s]: id }); });
    slots.addEventListener('click', (e) => { const b = e.target.closest('[data-clear]'); if (b) this.setLens({ ...this.lens, [b.dataset.clear]: null }); });
    const pop = this.$('#pop');
    if (pop) pop.addEventListener('click', (e) => { if (e.target === pop) this.closePop(); });
  }
  // keys, only while the map is open; returns true when the map used the key
  key(e) {
    if (!this.openState || e.target.closest?.('input,select,textarea')) return false;
    if (this.$('#pop').style.display === 'flex') { if (e.key === 'Escape') { this.closePop(); return true; } return false; }
    if (this.ragaOpen) { if (e.key === 'Escape') { this.closeRaga(); return true; } return false; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); this.data.undoLast(); return true; }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === 'l') this.toggleAll();
    else if (k === 'p' && this.selected.size === 1) this.togglePin(this.data.byId[[...this.selected][0]]);
    else if (k === 'k' && this.selected.size === 2) { const [a, b] = [...this.selected].map((id) => this.data.byId[id]); const c = this.project(a.pos.clone().lerp(b.pos, .5)); this.openRing(a, b, c.x, c.y); }
    else if (k === 'escape') { if (this.selected.size) this.select(null); else this.close(); this.$('#ring').style.display = 'none'; }
    else if (k === 'delete' && this.selected.size === 1) this.deleteSelected();
    else return false;
    return true;
  }
  toggleAll() { this.showAll = !this.showAll; this.$('#allLinks').classList.toggle('on', this.showAll); this.linksDirty = true; this.dirty = true; }
  planePoint(ev, plane) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const p = new THREE.Vector3(); return this.ray.ray.intersectPlane(plane, p) ? p : null;
  }
  pick(ev) {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.nodes.filter((n) => n.mesh?.visible).map((n) => n.mesh), true);
    for (const h of hits) { let o = h.object; while (o && !o.userData.node) o = o.parent; if (o) return o.userData.node; }
    return null;
  }
  afterSelect() { this.computeLit(); this.renderSide(); this.renderRail(); }
  placeHandle() {
    const h = this.$('#handle');
    if (this.selected.size !== 1 || this.linking) { h.style.display = 'none'; return; }
    const n = this.data.byId[[...this.selected][0]]; if (!n?.mesh?.visible) { h.style.display = 'none'; return; }
    const c = this.project(n.pos), e = this.project(n.pos.clone().add(this.camera.up.clone().multiplyScalar(n.r)));
    const rad = Math.max(14, Math.abs(c.y - e.y));
    h.style.display = 'flex'; h.style.left = c.x + rad + 6 + 'px'; h.style.top = c.y - rad - 34 + 'px';
  }
  openRing(a, b, x, y) {
    const ring = this.$('#ring');
    ring.style.left = x + 'px'; ring.style.top = y + 'px'; ring.style.display = 'block';
    ring.innerHTML = LINK_KINDS.map((k, i) => { const ang = i / LINK_KINDS.length * Math.PI * 2 - Math.PI / 2; return `<button data-k="${k}" style="left:${125 + Math.cos(ang) * 98}px;top:${125 + Math.sin(ang) * 98}px">${k}</button>`; }).join('') + '<button data-x style="left:125px;top:125px" aria-label="Cancel">✕</button>';
    ring.onclick = (e) => {
      const k = e.target.closest('button'); if (!k) return;
      if (k.dataset.x !== undefined) { ring.style.display = 'none'; return; }
      const kind = k.dataset.k;
      ring.innerHTML = RASAS.map((r, i) => { const ang = i / 9 * Math.PI * 2 - Math.PI / 2; return `<button class="dot" data-f="${r.id}" title="${r.id}" aria-label="${r.id}" style="left:${125 + Math.cos(ang) * 70}px;top:${125 + Math.sin(ang) * 70}px;background:${r.col}"></button>`; }).join('') + '<button data-f="" style="left:125px;top:125px;font-size:12px">no feeling</button>';
      ring.onclick = (e2) => {
        const d = e2.target.closest('button'); if (!d) return;
        this.data.putLink({ id: newId('l'), a: a.id, b: b.id, kind, s: 3, f: d.dataset.f || null, sug: false });
        ring.style.display = 'none'; this.selected.clear(); this.selected.add(a.id); this.selected.add(b.id); this.afterSelect();
      };
    };
  }
  toggleSitting(n) {
    if (this.expanded.has(n.id)) this.expanded.delete(n.id);
    else { this.expanded.add(n.id); this.nodes.filter((c) => c.parent === n.id).forEach((c) => { c.pos.copy(n.pos); c.vel.set(0, 0, 0); }); }
    this.relayout(); this.computeLit(); this.renderSide();
  }
  togglePin(n) { n.pinned = n.pinned ? null : n.pos.toArray().map((x) => +x.toFixed(2)); this.data.putNode(n); }
  deleteSelected() {
    const n = this.data.byId[[...this.selected][0]]; if (!n) return;
    this.popup(`<h3>Remove “${esc(n.title)}”?</h3><p class="from">Its links go with it. Ctrl+Z brings it back.</p><div class="acts2"><button data-close>Keep it</button><button class="primary" id="km-delOk">Remove</button></div>`, () => {
      this.$('#delOk').onclick = () => { this.select(null); this.data.deleteNode(n.id); this.closePop(); };
    });
  }

  // ---------- lens / rail / slots ----------
  setLens(nl) { const old = { ...this.lens }; this.data.pushUndo(() => { this.lens = old; this.relayout(); this.renderRail(); }); this.lens = nl; this.relayout(); this.renderRail(); }
  chip(d, hot) {
    const used = Object.values(this.lens).includes(d.id);
    const sw = d.kind === 'rasaw' ? `<span class="sw" style="background:${RASA[d.rasa].col}"></span>` : '';
    const tag = d.kind === 'formula' ? '<i>ƒ</i>' : d.kind === 'set' ? '<i>yours</i>' : d.kind === 'axis' ? '<i>poles</i>' : '';
    return `<span class="chip${hot ? ' hot' : ''}${used ? ' used' : ''}" draggable="true" data-d="${d.id}" tabindex="0" role="button">${sw}${esc(d.name)} ${tag}</span>`;
  }
  renderRail() {
    if (!this.V) return;
    const lenses = { ...PRESETS, ...this.data.lenses };
    const same = lenses[this.lensName] && JSON.stringify(lenses[this.lensName]) === JSON.stringify(this.lens);
    let h = `<h2>Lens</h2><div style="display:flex;gap:6px;margin-bottom:4px"><select id="km-lens" aria-label="Lens" style="flex:1;min-height:34px">${Object.keys(lenses).map((k) => `<option${k === this.lensName && same ? ' selected' : ''}>${esc(k)}</option>`).join('')}${same ? '' : '<option selected>(changed)</option>'}</select><button id="km-saveLens">Save</button></div>`;
    if (this.selected.size >= 2) { const top = this.V.spreadFor([...this.selected]); if (top.length) h += `<h2>Pulls your selection apart</h2>${top.map(([d]) => this.chip(d, true)).join('')}`; }
    const grp = (t, f) => { const ds = this.dims.filter(f); if (ds.length) h += `<h2>${t}</h2>` + ds.map((d) => this.chip(d)).join(''); };
    grp('Measured from the sound', (d) => d.kind === 'measured' || d.id === 'rasa');
    grp('Yours', (d) => d.kind === 'set' || d.kind === 'formula' || d.kind === 'axis');
    h += '<button id="km-addDim" style="margin:2px 0 4px">+ dimension</button>';
    grp('Feelings, one per rasa', (d) => d.kind === 'rasaw');
    grp('Other', (d) => d.kind === 'cat');
    this.$('#rail').innerHTML = h;
    this.$('#addDim').onclick = () => this.addDimension();
    this.$('#lens').onchange = (e) => { const L = { ...PRESETS, ...this.data.lenses }[e.target.value]; if (L) { this.lensName = e.target.value; this.setLens({ ...L }); } };
    this.$('#saveLens').onclick = () => this.popup(`<h3>Save this lens</h3><div class="f"><label for="km-lnName">name</label><input type="text" id="km-lnName" value="My lens ${Object.keys(this.data.lenses).length + 1}"></div><div class="acts2"><button data-close>Cancel</button><button class="primary" id="km-lnOk">Save</button></div>`, () => {
      this.$('#lnOk').onclick = () => { this.lensName = this.$('#lnName').value || 'My lens'; this.data.putLens(this.lensName, this.lens); this.renderRail(); this.closePop(); };
    });
  }
  renderSlots() {
    this.$('#slots').innerHTML = SLOTS.map(([k, lab]) => {
      const d = this.V.D[this.lens[k]];
      return `<div class="slot" data-s="${k}"><b>${lab}</b>${d ? `<span class="chip" draggable="true" data-d="${d.id}">${esc(d.name)}</span>` : '<span style="color:var(--dim);font-size:13px">drop here</span>'}${['slice', 'colour', 'size'].includes(k) && d ? `<button data-clear="${k}" aria-label="Clear ${lab}" style="min-height:26px;padding:0 7px">✕</button>` : ''}</div>`;
    }).join('');
    this.$('#sliceName').textContent = this.lens.slice ? this.V.D[this.lens.slice].name : 'none (drop a dimension on the slice slot)';
  }

  // ---------- popups ----------
  popup(html, wire) {
    const pop = this.$('#pop'); this.$('#popCard').innerHTML = html; pop.style.display = 'flex';
    pop.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => this.closePop(); });
    if (wire) wire();
    pop.querySelector('input,button.primary')?.focus();
  }
  closePop() { this.$('#pop').style.display = 'none'; }
  editDimension(d) {
    if (!d) return;
    const isF = d.kind === 'formula', own = ['set', 'formula', 'axis'].includes(d.kind) && !d.builtin;
    const names = this.dims.filter((x) => x.kind !== 'formula' && x.kind !== 'cat').map((x) => x.id).join(', ');
    const what = { measured: 'measured from the sound', rasaw: 'how much of this rasa a node carries', set: 'a slider you set on each node', cat: 'a category', rasa: 'the rasa a node carries most' }[d.kind] || (d.kind === 'axis' ? `closeness to “${esc(this.data.byId[d.a]?.title)}” vs “${esc(this.data.byId[d.b]?.title)}”` : 'built from others');
    this.popup(`<h3>${esc(d.name)}</h3><div class="from">${what}</div>
      ${own ? `<div class="f"><label for="km-dmName">name</label><input type="text" id="km-dmName" value="${esc(d.name)}"></div>` : ''}
      ${isF ? `<div class="f"><label for="km-dmF">formula</label><input type="text" id="km-dmF" value="${esc(d.formula)}" spellcheck="false"></div><div class="from" id="km-dmMsg">Use + − * / and brackets with: ${esc(names)}</div>` : ''}
      ${own && d.kind !== 'axis' ? `<div class="f"><label>range</label><div style="display:flex;gap:8px"><input type="text" id="km-dmMin" value="${d.min}" aria-label="minimum" style="width:80px"><input type="text" id="km-dmMax" value="${d.max}" aria-label="maximum" style="width:80px"></div></div>` : ''}
      <div class="f"><label>put on</label><div style="display:flex;flex-wrap:wrap;gap:6px">${SLOTS.map(([k, l]) => `<button data-put="${k}"${this.lens[k] === d.id ? ' class="on"' : ''}>${l}</button>`).join('')}</div></div>
      <div class="acts2">${own ? '<button id="km-dmDel">Delete dimension</button>' : ''}<button data-close class="primary">Done</button></div>`, () => {
      const card = this.$('#popCard');
      let timer = null;
      const live = () => {
        const nd = { ...d };
        if (this.$('#dmName')) nd.name = this.$('#dmName').value || d.name;
        if (this.$('#dmMin')) { const a = parseFloat(this.$('#dmMin').value), b = parseFloat(this.$('#dmMax').value); if (Number.isFinite(a) && Number.isFinite(b) && b > a) { nd.min = a; nd.max = b; } }
        if (isF) { const c = compileFormula(this.$('#dmF').value, this.dims); this.$('#dmMsg').textContent = c ? 'The map follows as you type.' : 'Not readable yet. Use + − * / ( ) and: ' + names; if (c) nd.formula = this.$('#dmF').value; }
        Object.assign(d, nd);
        const i = this.data.dims.findIndex((x) => x.id === d.id); if (i >= 0) this.data.dims[i] = { ...this.data.dims[i], ...nd };
        this.relayout(); this.renderRail();
        clearTimeout(timer); timer = setTimeout(() => { if (i >= 0) this.data.putDim({ ...this.data.dims[i] }, { undo: false }); }, 400);
      };
      if (own) card.querySelectorAll('input').forEach((i) => i.addEventListener('input', live));
      card.querySelectorAll('[data-put]').forEach((b) => { b.onclick = () => { this.setLens({ ...this.lens, [b.dataset.put]: d.id }); this.closePop(); }; });
      const del = this.$('#dmDel'); if (del) del.onclick = () => { this.data.deleteDim(d.id); this.closePop(); };
    });
  }
  addDimension() {
    const opts = this.nodes.map((n) => `<option value="${n.id}">${esc(n.title)}</option>`).join('');
    this.popup(`<h3>New dimension</h3>
      <div class="f"><label for="km-ndName">name</label><input type="text" id="km-ndName" value="darkness"></div>
      <div class="f"><label>kind</label><div style="display:flex;flex-wrap:wrap;gap:6px"><button data-t="set" class="on">hand-set slider</button><button data-t="formula">formula</button><button data-t="axis"${this.nodes.length < 2 ? ' disabled' : ''}>axis between two nodes</button></div></div>
      <div id="km-ndMore"></div>
      <div class="acts2"><button data-close>Cancel</button><button class="primary" id="km-ndOk">Add and put on Z</button></div>`, () => {
      let t = 'set';
      const more = () => {
        this.$('#ndMore').innerHTML = t === 'formula' ? '<div class="f"><label for="km-ndF">formula</label><input type="text" id="km-ndF" value="loud * (1 - bright) * 10" spellcheck="false"></div>'
          : t === 'axis' ? `<div class="f"><label>pole A</label><select id="km-ndA">${opts}</select></div><div class="f"><label>pole B</label><select id="km-ndB">${opts}</select></div>`
            : '<p class="from">Every node starts with no value. Select a node and drag its slider in the side panel.</p>';
        if (t === 'axis' && this.nodes[1]) this.$('#ndB').value = this.nodes[1].id;
      };
      more();
      this.$('#popCard').querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => { t = b.dataset.t; this.$('#popCard').querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('on', x === b)); this.$('#ndName').value = t === 'axis' ? 'between two poles' : t === 'formula' ? 'weight' : 'darkness'; more(); }; });
      this.$('#ndOk').onclick = () => {
        const id = newId('d'), name = this.$('#ndName').value || 'new';
        let d;
        if (t === 'formula') { if (!compileFormula(this.$('#ndF').value, this.dims)) { this.$('#ndF').style.borderColor = '#e5484d'; return; } d = { id, name, kind: 'formula', formula: this.$('#ndF').value, min: 0, max: 10 }; }
        else if (t === 'axis') d = { id, name, kind: 'axis', a: this.$('#ndA').value, b: this.$('#ndB').value, min: 0, max: 1 };
        else d = { id, name, kind: 'set', min: 0, max: 10 };
        this.data.putDim(d); this.closePop(); this.setLens({ ...this.lens, z: id });
      };
    });
  }
  newNode() {
    this.popup(`<h3>Add to the map</h3>
      <div class="f"><label>kind</label><div style="display:flex;flex-wrap:wrap;gap:6px"><button data-k="concept" class="on">concept</button><button data-k="note">note</button><button data-k="feeling">feeling</button></div></div>
      <div class="f"><label for="km-nnT">title</label><input type="text" id="km-nnT" placeholder="tension that doesn't resolve"></div>
      <div class="f"><label>feeling</label><div class="rasas" id="km-nnR">${RASAS.map((r) => `<button data-r="${r.id}" title="${r.id} · ${r.en}" aria-label="${r.id}" style="background:${r.col}"></button>`).join('')}</div></div>
      <div class="f"><label for="km-nnN">note</label><input type="text" id="km-nnN" placeholder="optional"></div>
      <div class="acts2"><button data-close>Cancel</button><button class="primary" id="km-nnOk">Add</button></div>`, () => {
      let kind = 'concept'; const rs = new Set();
      this.$('#popCard').querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { kind = b.dataset.k; this.$('#popCard').querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === b)); }; });
      this.$('#nnR').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; rs.has(b.dataset.r) ? rs.delete(b.dataset.r) : rs.add(b.dataset.r); b.classList.toggle('on'); };
      this.$('#nnT').focus();
      this.$('#nnOk').onclick = () => {
        const title = this.$('#nnT').value.trim(); if (!title) { this.$('#nnT').focus(); return; }
        const r = Object.fromEntries([...rs].map((k, i) => [k, +(1 - i * .25).toFixed(2)]));
        const n = { id: newId(kind[0]), kind, title, note: this.$('#nnN').value, v: { time: Date.now(), intensity: 5, prahar: prahar(), r } };
        this.spawnAt = this.camera.position.clone().add(this.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(30));
        this.data.putNode(n); this.closePop(); this.select(n.id);
      };
    });
  }

  // ---------- side panel ----------
  renderSide() {
    const side = this.$('#side');
    if (!this.V) return;
    if (!this.selected.size) { side.innerHTML = '<p class="empty">Select a node to see what it holds. Shift-click a second one to see what joins them.</p>'; return; }
    if (this.selected.size > 1) {
      const ns = [...this.selected].map((id) => this.data.byId[id]).filter(Boolean);
      const between = this.data.links.filter((l) => this.selected.has(l.a) && this.selected.has(l.b));
      side.innerHTML = `<div class="kind">${ns.length} selected</div>${ns.map((n) => `<div class="lk"><span class="sw" style="background:${KINDS[n.kind].col}"></span>${esc(n.title)}</div>`).join('')}
        <h2>Joined by</h2>${between.length ? between.map((l) => this.linkRow(l)).join('') : '<p class="empty">Nothing yet. Drag the + handle from one onto another, or press K with two selected.</p>'}
        <h2>Pulls them apart</h2><p class="empty">${this.V.spreadFor([...this.selected]).map(([d]) => esc(d.name)).join(', ') || 'they are alike on every dimension'}</p>`;
      this.wireSide(); return;
    }
    const n = this.data.byId[[...this.selected][0]]; if (!n) { this.selected.clear(); return this.renderSide(); }
    const V = this.V;
    const rows = this.dims.filter((d) => !['rasaw', 'cat'].includes(d.kind) && d.id !== 'rasa').map((d) => {
      const v = V.val(n, d.id), t = V.norm(n, d.id);
      if (d.kind === 'set') return `<div class="row"><span>${esc(d.name)}</span><input type="range" min="${d.min}" max="${d.max}" step="0.5" value="${v ?? d.min}" data-set="${d.id}" aria-label="${esc(d.name)}"><span>${v === undefined ? '–' : +(+v).toFixed(1)}</span></div>`;
      if (v === undefined) return '';
      return `<div class="row"><span>${esc(d.name)}</span><div class="bar"><span style="width:${(t * 100).toFixed(0)}%"></span></div><span>${d.tick ? d.tick(v) : +(+v).toFixed(2)}</span></div>`;
    }).join('');
    const feel = Object.entries(n.v?.r || {}).filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).map(([k, w]) => `<div class="row"><span>${k}</span><div class="bar"><span style="width:${w * 100}%;background:${RASA[k].col}"></span></div><span>${(+w).toFixed(1)}</span></div>`).join('');
    const ls = this.data.links.filter((l) => l.a === n.id || l.b === n.id);
    const kids = this.nodes.filter((c) => c.parent === n.id).length;
    side.innerHTML = `<div class="kind">${KINDS[n.kind].name}${n.word ? ' · your word' + (n.bhava ? `, linked to <b>${esc(n.bhava)}</b> (${esc(BHAVAS[n.bhava]?.[0] || '')})` : '') : ''}${n.pinned ? ' · pinned' : ''}</div>
      <div class="title">${esc(n.title)}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px">
       ${n.clip ? '<button id="km-play">▶ Hear it</button>' : ''}
       ${n.kind === 'raga' ? '<button id="km-openRaga" class="primary">Open raga body</button>' : ''}
       ${n.kind === 'sitting' ? `<button id="km-openSit">${this.expanded.has(n.id) ? 'Close sitting' : `Open sitting (${kids})`}</button>` : ''}
       ${n.parent ? `<button id="km-toParent">In: ${esc(this.data.byId[n.parent]?.title)}</button>` : ''}
       <button id="km-pin">${n.pinned ? 'Unpin' : 'Pin here'} (P)</button><button id="km-del" aria-label="Remove from the map">Remove</button></div>
      ${n.source ? `<p class="kind">from ${esc(n.source.screen || '')}${n.source.song ? ' · ' + esc(n.source.song) : ''}${n.source.raga ? ' · ' + esc(n.source.raga) : ''}</p>` : ''}
      <label class="kind" for="km-sNote">note</label><textarea id="km-sNote" rows="2" style="width:100%;background:#0a0e16;color:inherit;border:1px solid #2c3548;border-radius:8px;padding:6px 8px;font:inherit">${esc(n.note || '')}</textarea>
      ${feel ? '<h2>Feelings</h2>' + feel : ''}
      <h2>Values</h2>${rows}
      <h2>Links (${ls.length})</h2>${ls.map((l) => this.linkRow(l)).join('') || '<p class="empty">None. Drag the + handle onto another node.</p>'}`;
    this.wireSide(n);
  }
  linkRow(l) {
    const sel = [...this.selected][0], other = this.data.byId[l.a === sel ? l.b : l.a];
    const col = l.f ? RASA[l.f].col : '#7c8598';
    return `<div class="lk"><span class="sw" style="background:${col}"></span><span style="flex:1">${l.sug ? '<i style="color:var(--dim)">suggested</i> ' : ''}${esc(l.kind)} ${l.a === sel ? '→' : '←'} ${esc(other?.title || '')}</span>${l.sug ? `<button data-acc="${l.id}" aria-label="Accept">✓</button><button data-rej="${l.id}" aria-label="Dismiss">✕</button>` : `<button data-del="${l.id}" aria-label="Remove link">✕</button>`}</div>`;
  }
  wireSide(n) {
    const side = this.$('#side');
    side.querySelectorAll('[data-acc]').forEach((b) => { b.onclick = () => { const l = this.data.links.find((x) => x.id === b.dataset.acc); this.data.putLink({ ...l, sug: false }); }; });
    side.querySelectorAll('[data-rej],[data-del]').forEach((b) => { b.onclick = () => this.data.deleteLink(b.dataset.rej || b.dataset.del); });
    if (!n) return;
    side.querySelectorAll('[data-set]').forEach((r) => {
      r.addEventListener('input', () => { n.v[r.dataset.set] = +r.value; r.nextElementSibling.textContent = r.value; this.relayout(); });
      r.addEventListener('change', () => this.data.putNode(n));
    });
    const note = this.$('#sNote'); note.onchange = () => { n.note = note.value; this.data.putNode(n); };
    const on = (id, fn) => { const b = this.$('#' + id); if (b) b.onclick = fn; };
    on('openRaga', () => this.openRaga(n)); on('openSit', () => this.toggleSitting(n));
    on('toParent', () => this.select(n.parent)); on('pin', () => this.togglePin(n)); on('del', () => this.deleteSelected());
    on('play', () => { const a = new Audio(`/api/map/clip/${encodeURIComponent(n.clip)}`); a.play().catch(reportError); });
  }

  // ---------- raga body ----------
  openRaga(n) { this.ragaOpen = true; this.$('#raga').style.display = 'grid'; this.raga.open(n); }
  closeRaga() { this.ragaOpen = false; this.$('#raga').style.display = 'none'; this.raga.stop(); this.dirty = true; }
  saveRaga(def, from) {
    const n = { id: newId('rg'), kind: 'raga', title: def.name, raga: def.name, def, v: { pitch: def.vadi, raga: 1, prahar: def.prah || 5, intensity: 6, r: {} } };
    this.spawnAt = from.pos.clone();
    this.data.putNode(n);
    this.data.putLink({ id: newId('l'), a: n.id, b: from.id, kind: 'grew from', s: 4, f: null, sug: false });
    this.select(n.id);
  }

  // the raga node for a raga name, made the first time something links to it
  ragaNode(name) {
    if (!name || !RAGAS[name] || name.startsWith('Free')) return null;
    let n = this.data.nodes.find((x) => x.kind === 'raga' && x.raga === name && !x.def);
    if (!n) {
      const d = ragaDef(name);
      n = this.data.putNode({ id: 'raga-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), kind: 'raga', title: name, raga: name, v: { pitch: d.vadi, raga: 1, prahar: d.prah } }, { undo: false });
    }
    return n;
  }
}

function edge(n, toward) { const d = toward.clone().sub(n.pos).normalize(); return n.pos.clone().addScaledVector(d, n.r * .9); }
// the traditional eight prahars, three hours each, the first starting at 6 in the morning
export function prahar(date = new Date()) { return Math.floor(((date.getHours() - 6 + 24) % 24) / 3) + 1; }
