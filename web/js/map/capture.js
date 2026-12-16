// ◆ Map: keep a moment from any screen (spec §6). The card shows the sound you
// just played (or the song part you are listening to), lets you trim it, take a
// noise out, name the feeling with Natyashastra suggestions, and saves it.
// Values come from the frames the live engine already sent; nothing is re-analysed.
import { subscribe, meta, reportError } from '../bus.js';
import { state, centsFromSa, nearest } from '../music.js';
import { RASAS, RASA, BHAVAS, WORDS, suggestFor, lev } from './glossary.js';
export { suggestFor, lev };
import { newId } from './store.js';
import { prahar } from './view.js';
import { CAPTURE_HTML } from './markup.js';

const KEEP_MS = 180000, STRIP_LO = 60, STRIP_HI = 4000;     // same strip scale as app/knowledge.py
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const median = (a) => { if (!a.length) return undefined; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// edit distance, for typing slips ("restles" still finds "restless")
// summary values of a stretch of frames (spec §4.1 built-in dimensions)
export function summarise(frames, allowed) {
  const voiced = frames.filter((f) => f.f0 > 0 && f.conf > .5);
  const semis = voiced.map((f) => centsFromSa(f.f0) / 100);
  const inRaga = voiced.filter((f) => allowed.has(nearest(centsFromSa(f.f0)).idx)).length;
  const loudF = frames.filter((f) => f.rms > -70);
  const v = {};
  const p = median(semis); if (p !== undefined) v.pitch = +clamp(p, -12, 24).toFixed(2);
  if (voiced.length > 5) v.raga = +(inRaga / voiced.length).toFixed(2);
  if (loudF.length) {
    v.loud = +clamp((median(loudF.map((f) => f.rms)) + 60) / 50, 0, 1).toFixed(2);
    const c = median(loudF.map((f) => f.centroid).filter((x) => x > 0));
    if (c) v.bright = +clamp(Math.log2(c / 200) / Math.log2(4000 / 200), 0, 1).toFixed(2);
  }
  return v;
}

export class Capture {
  constructor(root, data, { map, songPanel } = {}) {
    this.root = root; this.data = data; this.map = map; this.songPanel = songPanel;
    root.innerHTML = CAPTURE_HTML;
    this.$ = (s) => root.querySelector(s.replace(/#([A-Za-z])/g, '#km-$1'));
    this.frames = { you: [], song: [] };
    subscribe((f) => this.keep(f));
    this.st = {};
    this.wire();
  }
  keep(f) {
    const buf = this.frames[f.src]; if (!buf) return;
    const now = performance.now();
    buf.push({ t: now, f0: f.f0, conf: f.conf || 0, rms: f.rms, centroid: f.centroid || 0, spec: f.spec.slice ? f.spec.slice() : Uint8Array.from(f.spec) });
    while (buf.length && now - buf[0].t > KEEP_MS) buf.shift();
  }
  isOpen() { return this.root.querySelector('#km-capture').style.display === 'flex'; }

  // ---------- open ----------
  open() {
    this.data.ensure().catch(reportError);
    const now = performance.now(), $ = this.$;
    const songLive = this.frames.song.length && now - this.frames.song[this.frames.song.length - 1].t < 2000 && this.songPanel?.song;
    const youLive = this.frames.you.length && now - this.frames.you[this.frames.you.length - 1].t < 4000;
    this.st = { src: songLive ? 'song' : 'you', has: songLive || youLive, rasas: new Set(), intensity: 6, word: null, bhava: null, mode: null, sugg: true, trimL: 0, trimR: 1, box: null, cuts: [], openedAt: now };
    const when = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const song = songLive ? this.songPanel.song : null;
    this.st.song = song ? { id: song.id, title: song.title, at: this.songPanel.position() } : null;
    $('#capFrom').textContent = `from: ${song ? 'Songs · ' + song.title : 'Live'} · ${when} · ${state.raga} · Sa = ${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][state.saPc]}`
      + (this.st.has ? '' : ' · nothing heard yet, so this saves words only');
    $('#cTitle').value = ''; $('#cTitle').placeholder = song ? `${song.title} at ${fmtT(this.st.song.at)}` : 'what happened here?';
    $('#cWord').value = ''; $('#cNote').value = ''; $('#sugg').style.display = 'none';
    $('#len').value = 8; $('#lenV').textContent = '8 s';
    $('#strip').style.display = this.st.has ? '' : 'none';
    $('#rec').disabled = !youLive;
    this.renderRasa(); this.renderInt(); this.renderLinks(); this.drawStrip(); this.placeTrim();
    $('#capture').style.display = 'flex'; $('#cTitle').focus();
  }
  close() { this.$('#capture').style.display = 'none'; this.stopRec(); }

  // ---------- the strip: the real spectrogram of what you kept ----------
  windowFrames() {
    const buf = this.frames[this.st.src], end = this.st.recEnd || performance.now(), len = +this.$('#len').value * 1000;
    return buf.filter((f) => f.t > end - len && f.t <= end);
  }
  drawStrip() {
    const cv = this.$('#spec'), ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
    const fr = this.windowFrames(), centers = meta.centers;
    ctx.fillStyle = '#07090f'; ctx.fillRect(0, 0, W, H);
    if (!fr.length || !centers) return;
    const img = ctx.createImageData(W, H), rowBand = new Int32Array(H);
    for (let y = 0; y < H; y++) {
      const f = STRIP_LO * (STRIP_HI / STRIP_LO) ** (1 - y / H);
      let lo = 0, hi = centers.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (centers[m] < f) lo = m; else hi = m; }
      rowBand[y] = Math.abs(centers[lo] - f) < Math.abs(centers[hi] - f) ? lo : hi;
    }
    for (let x = 0; x < W; x++) {
      const spec = fr[Math.min(fr.length - 1, Math.floor(x / W * fr.length))].spec;
      for (let y = 0; y < H; y++) {
        let e = spec[rowBand[y]] / 255;
        for (const b of this.st.cuts) if (x / W >= b.x0 && x / W <= b.x1 && y / H >= b.y0 && y / H <= b.y1) e *= .1;
        const i = (y * W + x) * 4;
        img.data[i] = 10 + Math.min(1, e * 1.6) * 230; img.data[i + 1] = 8 + e * e * 235; img.data[i + 2] = 30 + Math.sin(e * 3.1) * 110; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    this.renderBoxes();
  }
  placeTrim() {
    const strip = this.$('#strip');
    strip.querySelectorAll('.trim,.shade').forEach((e) => e.remove());
    const add = (cls, css) => { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, css); strip.appendChild(d); return d; };
    add('shade', { left: 0, width: this.st.trimL * 100 + '%' }); add('shade', { left: this.st.trimR * 100 + '%', right: 0 });
    add('trim', { left: `calc(${this.st.trimL * 100}% - 6px)` }).dataset.side = 'L';
    add('trim', { left: `calc(${this.st.trimR * 100}% - 6px)` }).dataset.side = 'R';
  }
  renderBoxes() {
    const strip = this.$('#strip');
    strip.querySelectorAll('.nbox').forEach((e) => e.remove());
    for (const b of [...this.st.cuts.map((c) => ({ ...c, o: 1 })), ...(this.st.box ? [this.st.box] : [])]) {
      const d = document.createElement('div'); d.className = 'nbox' + (b.o ? ' out' : '');
      Object.assign(d.style, { left: b.x0 * 100 + '%', width: (b.x1 - b.x0) * 100 + '%', top: b.y0 * 100 + '%', height: (b.y1 - b.y0) * 100 + '%' });
      strip.appendChild(d);
    }
    this.$('#takeOut').disabled = !this.st.box || this.st.src !== 'you';
  }

  // ---------- feeling ----------
  renderRasa() {
    this.$('#cRasa').innerHTML = RASAS.map((r) => `<button data-r="${r.id}" class="${this.st.rasas.has(r.id) ? 'on' : ''}" title="${r.id} · ${r.en}" aria-label="${r.id}" style="background:${r.col}"></button>`).join('') + '<span id="km-mis" style="font-size:13px;color:#f3c77b;flex-basis:100%"></span>';
    this.mismatch();
  }
  // §5.3: does this moment sound like your other moments of that rasa? A hint, never a rule.
  mismatch() {
    const el = this.$('#mis'); if (!el) return; el.textContent = '';
    const me = summarise(this.windowFrames(), state.allowed);
    if (me.loud === undefined || me.bright === undefined) return;
    const strongest = (n) => { let b = null, bv = 0; for (const [k, w] of Object.entries(n.v?.r || {})) if (w > bv) { bv = w; b = k; } return b; };
    const moments = this.data.nodes.filter((n) => n.kind === 'moment' && n.v?.loud !== undefined && n.v?.bright !== undefined);
    const avg = (r) => { const s = moments.filter((n) => strongest(n) === r); return s.length < 2 ? null : [s.reduce((a, n) => a + n.v.loud, 0) / s.length, s.reduce((a, n) => a + n.v.bright, 0) / s.length]; };
    for (const r of this.st.rasas) {
      const a = avg(r); if (!a) continue;
      if (Math.abs(a[0] - me.loud) > .3 || Math.abs(a[1] - me.bright) > .3) {
        const near = RASAS.map((x) => { const b = avg(x.id); return [x.id, b ? Math.hypot(b[0] - me.loud, b[1] - me.bright) : 9]; }).sort((p, q) => p[1] - q[1]).slice(0, 2).filter((x) => x[1] < 9).map((x) => x[0]);
        el.textContent = `Your other ${r} moments are ${a[0] > me.loud ? 'louder' : 'softer'} and ${a[1] > me.bright ? 'brighter' : 'darker'} than this one.${near.length ? ` By sound it sits nearer ${near.join(' and ')}.` : ''} Your call.`;
        return;
      }
    }
  }
  renderInt() { this.$('#cInt').innerHTML = Array.from({ length: 10 }, (_, i) => `<button data-i="${i + 1}" class="${i < this.st.intensity ? 'on' : ''}" aria-label="intensity ${i + 1}"></button>`).join(''); }
  renderLinks() {
    const raga = state.raga && !state.raga.startsWith('Free') ? state.raga : null;
    this.st.sugg = !!raga;
    this.$('#cLinks').innerHTML = `${raga ? `<span class="tag">${esc(raga)} <i style="color:var(--dim)">suggested</i><button id="km-unsug" aria-label="Remove suggestion" style="min-height:24px;padding:0 6px">✕</button></span>` : ''}
      <select id="km-cLinkTo" aria-label="Link to a node"><option value="">+ search the map</option>${this.data.nodes.filter((n) => !n.word).map((n) => `<option value="${n.id}">${esc(n.title)}</option>`).join('')}</select>`;
    const u = this.$('#unsug'); if (u) u.onclick = () => { this.st.sugg = false; u.parentElement.remove(); };
  }

  // ---------- wiring ----------
  wire() {
    const $ = this.$, cap = $('#capture');
    $('#cCancel').onclick = () => this.close();
    cap.addEventListener('click', (e) => { if (e.target === cap) this.close(); });
    cap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.save(false); });
    $('#cRasa').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; const r = b.dataset.r; this.st.rasas.has(r) ? this.st.rasas.delete(r) : this.st.rasas.add(r); this.renderRasa(); };
    $('#cInt').onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { this.st.intensity = +b.dataset.i; this.renderInt(); } };
    $('#cWord').addEventListener('input', () => this.suggest());
    $('#sugg').addEventListener('click', (e) => this.pickSuggestion(e));
    const strip = $('#strip');
    strip.addEventListener('pointerdown', (e) => {
      const r = strip.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      strip.setPointerCapture(e.pointerId);
      const t = e.target.closest('.trim'); this.sDrag = t ? { side: t.dataset.side } : { x, y };
    });
    strip.addEventListener('pointermove', (e) => {
      if (!this.sDrag) return;
      const r = strip.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width, 0, 1), y = clamp((e.clientY - r.top) / r.height, 0, 1);
      if (this.sDrag.side === 'L') { this.st.trimL = Math.min(x, this.st.trimR - .05); this.placeTrim(); }
      else if (this.sDrag.side === 'R') { this.st.trimR = Math.max(x, this.st.trimL + .05); this.placeTrim(); }
      else this.st.box = { x0: Math.min(x, this.sDrag.x), x1: Math.max(x, this.sDrag.x), y0: Math.min(y, this.sDrag.y), y1: Math.max(y, this.sDrag.y) };
      this.renderBoxes();
    });
    strip.addEventListener('pointerup', () => { const b = this.st.box; if (this.sDrag && !this.sDrag.side && b && (b.x1 - b.x0 < .01 || b.y1 - b.y0 < .02)) this.st.box = null; this.sDrag = null; this.renderBoxes(); });
    $('#takeOut').onclick = () => { if (this.st.box) { this.st.cuts.push(this.st.box); this.st.box = null; this.drawStrip(); } };
    $('#len').oninput = () => { this.st.recEnd = null; $('#lenV').textContent = $('#len').value + ' s'; this.st.cuts = []; this.st.box = null; this.drawStrip(); this.mismatch(); };
    $('#rec').onclick = () => {
      if (this.recT) { this.stopRec(); const s = Math.max(2, Math.round((performance.now() - this.recStart) / 1000)); this.st.recEnd = performance.now(); $('#len').value = Math.min(120, s); $('#lenV').textContent = `${s} s, start to stop`; this.st.cuts = []; this.drawStrip(); return; }
      this.recStart = performance.now(); $('#rec').classList.add('on'); $('#rec').textContent = '■ Stop · 0 s';
      this.recT = setInterval(() => { $('#rec').textContent = `■ Stop · ${Math.round((performance.now() - this.recStart) / 1000)} s`; }, 500);
    };
    $('#cSave').onclick = () => this.save(false);
    $('#cSaveOpen').onclick = () => this.save(true);
  }
  stopRec() { if (this.recT) { clearInterval(this.recT); this.recT = null; this.$('#rec').textContent = '● Start'; this.$('#rec').classList.remove('on'); } }
  suggest() {
    const w = this.$('#cWord').value, s = suggestFor(w, this.data.learned), box = this.$('#sugg');
    Object.assign(this.st, { word: w.trim() || null, bhava: s[0] || null, mode: null });
    if (!s.length) { box.style.display = w.trim().length >= 3 ? 'block' : 'none'; box.innerHTML = `<div class="src">No close match in the Natyashastra list. “${esc(w)}” stays your own word.</div>`; return; }
    box.style.display = 'block';
    const lean = [...new Set(s.map((b) => BHAVAS[b][1]))];
    box.innerHTML = s.map((b, i) => `<span class="opt${i === 0 ? ' on' : ''}" data-b="${b}" role="button" tabindex="0"><span class="sw" style="width:9px;height:9px;border-radius:50%;background:${RASA[BHAVAS[b][1]].col}"></span><b>${b}</b> (${BHAVAS[b][0]})</span>`).join('')
      + `<div class="src">Natyashastra bhavas${this.data.learned[w.trim().toLowerCase()] ? ' · the first one is your earlier choice' : ''}. Leans to: ${lean.join(', ')}.</div>
      <div class="acts"><button data-m="keep">keep my word</button><button data-m="link" class="primary">link to one</button><button data-m="replace">replace with one</button></div><div class="src" id="km-suggRes"></div>`;
  }
  pickSuggestion(e) {
    const o = e.target.closest('.opt'); if (o) { this.st.bhava = o.dataset.b; this.$('#sugg').querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x === o)); return; }
    const m = e.target.closest('[data-m]'); if (!m) return;
    const st = this.st; st.mode = m.dataset.m;
    if (st.mode !== 'keep') this.data.learn(st.word, st.bhava);
    this.$('#sugg').querySelectorAll('[data-m]').forEach((x) => x.classList.toggle('on', x === m));
    this.$('#suggRes').textContent = st.mode === 'keep' ? `“${st.word}” stays as it is, unlinked.` : st.mode === 'link' ? `“${st.word}” stays, joined to ${st.bhava} by a resembles link.` : `Saved as ${st.bhava}.`;
    const r = BHAVAS[st.bhava][1]; if (st.mode !== 'keep' && !st.rasas.has(r)) { st.rasas.add(r); this.renderRasa(); }
  }

  // ---------- save ----------
  async save(show) {
    this.stopRec();
    await this.data.ensure();
    const st = this.st, $ = this.$, map = this.map;
    const frames = this.windowFrames();
    const tl = Math.round(st.trimL * frames.length), tr = Math.round(st.trimR * frames.length);
    const kept = frames.slice(tl, Math.max(tl + 1, tr));
    const rs = [...st.rasas];
    const v = { time: Date.now(), intensity: st.intensity, prahar: prahar(), r: Object.fromEntries(rs.map((k, i) => [k, +(1 - i * .25).toFixed(2)])), ...(st.has ? summarise(kept, state.allowed) : {}) };
    const lenS = +$('#len').value;
    if (st.has && st.src === 'you' && lenS >= 10) {
      try {
        const p = await (await fetch(`/api/pattern/live?seconds=${Math.max(10, lenS)}`)).json();
        if (p?.cycle?.beats) { v.cycle = p.cycle.beats; v.layers = Math.min(4, (p.cycle.candidates || []).length || 1); }
      } catch (e) { reportError(e); }
    }
    const song = st.src === 'song' ? st.song : null;
    const kind = song ? 'song' : st.has ? 'moment' : 'note';
    const title = $('#cTitle').value.trim() || $('#cTitle').placeholder.replace('what happened here?', 'untitled moment');
    const n = { id: newId(kind[0]), kind, title, note: $('#cNote').value, v, source: { screen: song ? 'Songs' : 'Live', raga: state.raga, song: song?.title, songId: song?.id, at: song ? +(song.at - lenS * (1 - st.trimL)).toFixed(2) : undefined, seconds: lenS } };
    if (map.loaded) map.spawnAt = map.camera.position.clone().add(map.camera.getWorldDirection(map.camera.position.clone().set(0, 0, 0)).multiplyScalar(30));
    this.data.putNode(n);
    const ragaN = st.sugg ? map.ragaNode(state.raga) : null;
    if (ragaN) this.data.putLink({ id: newId('l'), a: n.id, b: ragaN.id, kind: 'uses', s: 3, f: null, sug: true }, { undo: false });
    const to = $('#cLinkTo').value; if (to) this.data.putLink({ id: newId('l'), a: n.id, b: to, kind: 'resembles', s: 3, f: rs[0] || null, sug: false }, { undo: false });
    if (st.word) {
      const word = st.mode === 'replace' ? st.bhava : st.word;
      let f = this.data.nodes.find((x) => x.kind === 'feeling' && x.title.toLowerCase() === word.toLowerCase());
      if (!f) {
        const lean = st.bhava && st.mode !== 'keep' ? BHAVAS[st.bhava][1] : rs[0];
        f = this.data.putNode({ id: newId('f'), kind: 'feeling', title: word, v: { r: lean ? { [lean]: 1 } : {}, intensity: st.intensity, time: Date.now() }, word: st.mode !== 'replace', bhava: st.mode === 'link' ? st.bhava : undefined }, { undo: false });
      }
      this.data.putLink({ id: newId('l'), a: n.id, b: f.id, kind: 'evokes', s: 4, f: rs[0] || null, sug: false }, { undo: false });
    }
    if (st.has && st.src === 'you') {
      const back = (performance.now() - (st.recEnd || st.openedAt)) / 1000;     // you may have taken a while to fill the card
      this.data.saveClip({ node: n.id, seconds: lenS + back, trim: [st.trimL * lenS / (lenS + back), st.trimR * lenS / (lenS + back)], cuts: st.cuts.map((c) => ({ ...c, x0: c.x0 * lenS / (lenS + back), x1: c.x1 * lenS / (lenS + back) })) })
        .then((r) => { n.clip = r.clip; map.renderSide(); })
        .catch((e) => { if (String(e.message).includes(' 409 ')) console.warn('no audio kept for this moment:', e.message); else reportError(e); });
    }
    this.close();
    if (show) { await map.open(); map.select(n.id); }
  }
}
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
