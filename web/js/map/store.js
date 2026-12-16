// The page's copy of the map, kept in step with data/map/map.db on the laptop.
// Changes show at once; the save to the server runs in the background, and a
// failed save is reported (never silent). Every change can be undone (Ctrl+Z).
import { reportError } from '../bus.js';

async function call(method, path, body) {
  const t0 = performance.now();
  const r = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  timings.push({ path, ms: performance.now() - t0, ok: r.ok });
  if (timings.length > 50) timings.shift();
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
export const timings = [];

let seq = 0;
export const newId = (p) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export class MapData {
  constructor() {
    this.nodes = []; this.links = []; this.dims = []; this.lenses = {}; this.learned = {};
    this.byId = {}; this.undo = []; this.listeners = new Set(); this.pending = 0;
  }
  async load() {
    const d = await call('GET', '/api/map');
    Object.assign(this, { nodes: d.nodes, links: d.links, dims: d.dims, lenses: d.lenses, learned: d.learned });
    this.index();
    return this;
  }
  ensure() { return (this._loading ||= this.load()); }
  index() { this.byId = Object.fromEntries(this.nodes.map((n) => [n.id, n])); }
  onChange(fn) { this.listeners.add(fn); }
  changed(what) { this.listeners.forEach((fn) => fn(what)); }
  save(p) { this.pending++; p.catch((e) => reportError(e)).finally(() => { this.pending--; }); }
  pushUndo(fn) { this.undo.push(fn); if (this.undo.length > 80) this.undo.shift(); }
  undoLast() { const f = this.undo.pop(); if (f) f(); }

  // ---- nodes ----
  plain(n) { // what is stored: no three.js objects, no physics
    const keep = ['id', 'kind', 'title', 'note', 'v', 'parent', 'pinned', 'children', 'word', 'bhava', 'raga', 'def', 'source', 'clip'];
    return Object.fromEntries(keep.filter((k) => n[k] !== undefined && n[k] !== null).map((k) => [k, n[k]]));
  }
  putNode(n, { undo = true } = {}) {
    const old = this.byId[n.id] ? structuredClone(this.plain(this.byId[n.id])) : null;
    if (!this.byId[n.id]) { this.nodes.push(n); this.byId[n.id] = n; }
    this.save(call('PUT', '/api/map/node', this.plain(n)));
    if (undo) this.pushUndo(() => (old ? this.putNode(Object.assign(this.byId[n.id], old), { undo: false }) : this.deleteNode(n.id, { undo: false })));
    this.changed('nodes');
    return n;
  }
  deleteNode(id, { undo = true } = {}) {
    const n = this.byId[id]; if (!n) return;
    const gone = this.links.filter((l) => l.a === id || l.b === id);
    this.nodes = this.nodes.filter((x) => x !== n); this.links = this.links.filter((l) => !gone.includes(l));
    this.index();
    this.save(call('DELETE', `/api/map/node/${encodeURIComponent(id)}`));
    if (undo) this.pushUndo(() => { this.putNode(n, { undo: false }); gone.forEach((l) => this.putLink(l, { undo: false })); });
    this.changed('nodes');
  }
  // ---- links ----
  putLink(l, { undo = true } = {}) {
    const i = this.links.findIndex((x) => x.id === l.id), old = i >= 0 ? { ...this.links[i] } : null;
    if (i >= 0) this.links[i] = l; else this.links.push(l);
    this.save(call('PUT', '/api/map/link', { id: l.id, a: l.a, b: l.b, kind: l.kind, s: l.s, f: l.f, sug: l.sug }));
    if (undo) this.pushUndo(() => (old ? this.putLink(old, { undo: false }) : this.deleteLink(l.id, { undo: false })));
    this.changed('links');
    return l;
  }
  deleteLink(id, { undo = true } = {}) {
    const l = this.links.find((x) => x.id === id); if (!l) return;
    this.links = this.links.filter((x) => x !== l);
    this.save(call('DELETE', `/api/map/link/${encodeURIComponent(id)}`));
    if (undo) this.pushUndo(() => this.putLink(l, { undo: false }));
    this.changed('links');
  }
  // ---- your dimensions, lenses, words ----
  putDim(d, { undo = true } = {}) {
    const i = this.dims.findIndex((x) => x.id === d.id), old = i >= 0 ? { ...this.dims[i] } : null;
    if (i >= 0) this.dims[i] = d; else this.dims.push(d);
    this.save(call('PUT', '/api/map/dim', d));
    if (undo) this.pushUndo(() => (old ? this.putDim(old, { undo: false }) : this.deleteDim(d.id, { undo: false })));
    this.changed('dims');
  }
  deleteDim(id, { undo = true } = {}) {
    const d = this.dims.find((x) => x.id === id); if (!d) return;
    this.dims = this.dims.filter((x) => x !== d);
    this.save(call('DELETE', `/api/map/dim/${encodeURIComponent(id)}`));
    if (undo) this.pushUndo(() => this.putDim(d, { undo: false }));
    this.changed('dims');
  }
  putLens(name, lens) { this.lenses[name] = { ...lens }; this.save(call('PUT', '/api/map/lens', { name, lens })); }
  learn(word, bhava) { this.learned[word.toLowerCase()] = bhava; this.save(call('PUT', '/api/map/learned', { word, bhava })); }
  saveClip(body) { return call('POST', '/api/map/clip', body); }
  exportMarkdown() { return call('POST', '/api/map/export'); }
}
