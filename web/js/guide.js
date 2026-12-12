// Guidance: short observations about what it hears. It notices, it doesn't
// teach or score. At most one new line every 12 s, and no repeats for a while.
import { onNoteEvent } from './notes.js';
import { subscribe } from './bus.js';
import { state, SWARA_LONG, closestRagas, label, JUST_CENTS, EQUAL_CENTS } from './music.js';

const WINDOW = 45;          // seconds of memory
const EVERY = 12;           // seconds between observations
const COOLDOWN = 90;        // seconds before the same kind of remark again

export class Guide {
  constructor(feedEl, sculpture) {
    this.feed = feedEl;
    this.sculpture = sculpture;
    this.notes = [];
    this.ends = [];
    this.glides = [];
    this.centroids = [];
    this.lastSaid = {};
    this.lastAny = 0;
    this.enabled = true;
    onNoteEvent(ev => this.onEvent(ev));
    subscribe(f => { if (f.src === 'you' && f.rms > -50) this.centroids.push([now(), f.centroid]); });
    setInterval(() => this.think(), 2000);
  }

  onEvent(ev) {
    if (ev.src !== 'you') return;
    const e = { ...ev, at: now() };
    if (ev.type === 'note') this.notes.push(e);
    else if (ev.type === 'phrase_end') this.ends.push(e);
    else if (ev.type === 'glide') this.glides.push(e);
  }

  prune() {
    const cut = now() - WINDOW;
    for (const k of ['notes', 'ends', 'glides']) this[k] = this[k].filter(e => e.at > cut);
    this.centroids = this.centroids.filter(c => c[0] > now() - 120);
  }

  think() {
    if (!this.enabled) return;
    this.prune();
    const t = now();
    if (t - this.lastAny < EVERY) return;
    const ideas = [this.resting(), this.outside(), this.bend(), this.dwell(), this.glide(), this.closeness(), this.untouched(), this.rhythm(), this.tone()]
      .filter(Boolean)
      .filter(i => !(this.lastSaid[i.key] && t - this.lastSaid[i.key] < COOLDOWN));
    if (!ideas.length) return;
    ideas.sort((a, b) => b.weight - a.weight);
    const pick = ideas[0];
    this.lastSaid[pick.key] = t;
    this.lastAny = t;
    this.say(pick.text);
  }

  say(text) {
    const li = document.createElement('div');
    li.className = 'guide-line';
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.innerHTML = `<span class="muted">${time}</span> `;
    li.append(text);
    this.feed.prepend(li);
    while (this.feed.children.length > 6) this.feed.lastChild.remove();
  }

  name(idx) { return state.names === 'swara' ? SWARA_LONG[idx] : `${SWARA_LONG[idx]} (${label(idx)})`; }

  // ---- observations ----
  resting() {
    if (this.ends.length < 3) return null;
    const c = count(this.ends.map(e => e.note.idx));
    const [idx, n] = top(c);
    if (n / this.ends.length < 0.5) return null;
    return { key: 'rest' + idx, weight: 3, text: `Your phrases keep coming to rest on ${this.name(idx)}.` };
  }

  outside() {
    if (state.allowed.size >= 12) return null;
    const out = this.notes.filter(n => !state.allowed.has(n.idx));
    if (out.length < 2) return null;
    const [idx, n] = top(count(out.map(o => o.idx)));
    const where = state.raga === 'Custom' ? 'your boundary' : state.raga;
    return { key: 'out' + idx, weight: 4, text: `${this.name(idx)} came up ${n} times. It sits outside ${where}.` };
  }

  bend() {
    const by = {};
    for (const n of this.notes) (by[n.idx] = by[n.idx] || []).push(n.bend);
    let best = null;
    for (const [idx, arr] of Object.entries(by)) {
      if (arr.length < 4 || +idx === 0) continue;
      const m = median(arr);
      if (Math.abs(m) >= 10 && (!best || Math.abs(m) > Math.abs(best.m))) best = { idx: +idx, m };
    }
    if (!best) return null;
    const dir = best.m > 0 ? 'above' : 'below';
    let extra = '';
    if (state.reference === 'pure') {
      const fretGap = EQUAL_CENTS[best.idx] - JUST_CENTS[best.idx];
      if (Math.abs(fretGap - best.m) < 6) extra = ' That is exactly where the fret puts it; a touch of bend would land it on the pure one.';
    }
    return { key: 'bend' + best.idx, weight: 2.5, text: `Your ${this.name(best.idx)} sits about ${Math.abs(best.m).toFixed(0)}¢ ${dir} the ${state.reference} ${SWARA_LONG[best.idx]}.${extra}` };
  }

  dwell() {
    if (this.notes.length < 8) return null;
    const d = new Array(12).fill(0);
    let total = 0;
    for (const n of this.notes) { d[n.idx] += n.dur; total += n.dur; }
    const idx = d.indexOf(Math.max(...d));
    if (idx === 0 || d[idx] / total < 0.3) return null;
    return { key: 'dwell' + idx, weight: 1.5, text: `You're circling around ${this.name(idx)}; it holds ${(100 * d[idx] / total).toFixed(0)}% of the last minute.` };
  }

  glide() {
    if (this.glides.length < 3) return null;
    const pairs = this.glides.map(g => {
      const a = Math.round(((g.from % 1200) + 1200) % 1200 / 100) % 12;
      const b = Math.round(((g.to % 1200) + 1200) % 1200 / 100) % 12;
      return `${Math.min(a, b)}-${Math.max(a, b)}`;
    });
    const [pair, n] = top(count(pairs));
    const [a, b] = pair.split('-').map(Number);
    const between = n >= 2 && a !== b ? `, mostly between ${label(a)} and ${label(b)}` : '';
    return { key: 'glide' + pair, weight: 2, text: `Lots of glides lately (${this.glides.length})${between}.` };
  }

  closeness() {
    if (this.notes.length < 20) return null;
    const prof = new Array(12).fill(0);
    for (const n of this.notes) prof[n.idx] += n.dur;
    const best = closestRagas(prof, 2);
    if (!best.length) return null;
    if (state.allowed.size >= 12) return { key: 'close' + best[0].name, weight: 2, text: `The notes you're choosing sit closest to ${best[0].name}.` };
    if (!best[0].name.split(' / ').includes(state.raga)) return { key: 'close' + best[0].name, weight: 1.2, text: `What you're playing also fits ${best[0].name}.` };
    return null;
  }

  untouched() {
    if (this.notes.length < 20 || state.allowed.size >= 12) return null;
    const played = new Set(this.notes.map(n => n.idx));
    const missing = [...state.allowed].filter(i => !played.has(i));
    if (!missing.length || missing.length > 2) return null;
    return { key: 'miss' + missing.join(), weight: 1, text: `You haven't touched ${missing.map(i => this.name(i)).join(' or ')} in a while.` };
  }

  rhythm() {
    const s = this.sculpture;
    if (!s || !s.L || !s.P) return null;
    const pulses = Math.round(s.L / s.P);
    const layer = (s.layers || []).find(l => l.k && l.presence > 0.5);
    if (layer) return { key: 'layer' + layer.k + '/' + pulses, weight: 2.2, text: `A ${layer.k}-pulse shape keeps running across your ${pulses}-pulse cycle.` };
    const cross = (s.layers || []).find(l => !l.k && l.presence > 0.6);
    if (cross) return { key: 'cross' + cross.period.toFixed(1), weight: 2, text: `Something with a ${cross.period.toFixed(2)} s pulse is crossing your main pulse of ${s.P.toFixed(2)} s.` };
    if (pulses >= 3 && pulses <= 32) return { key: 'cycle' + pulses, weight: 1.4, text: `Your groove keeps folding into a ${pulses}-pulse cycle (${s.L.toFixed(1)} s).` };
    return null;
  }

  tone() {
    const c = this.centroids;
    if (c.length < 200) return null;
    const mid = now() - 30;
    const old = c.filter(x => x[0] < mid).map(x => x[1]);
    const recent = c.filter(x => x[0] >= mid).map(x => x[1]);
    if (old.length < 80 || recent.length < 80) return null;
    const r = median(recent) / median(old);
    if (r > 1.3) return { key: 'bright', weight: 1, text: 'Your tone got brighter in the last half minute: more upper overtones, closer to the bridge or a harder pick.' };
    if (r < 0.77) return { key: 'dark', weight: 1, text: 'Your tone got darker in the last half minute: fewer upper overtones, softer attack or nearer the neck.' };
    return null;
  }
}

const now = () => performance.now() / 1000;
function count(arr) { const m = new Map(); for (const a of arr) m.set(a, (m.get(a) || 0) + 1); return m; }
function top(m) { let best = null; for (const e of m) if (!best || e[1] > best[1]) best = e; return best; }
function median(a) { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }
