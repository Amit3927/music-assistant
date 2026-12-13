// Dissect: every track of the stretch on screen on one time axis (the matra
// grid), one under another, or one track large with the others small.
// Per track: the real pitch line over the swara lines (meend, gamak and
// andolan show as its shape), notes with the step from the one before, how
// each attack sits against the matra (ms early or late), the overtones lit
// at each moment, and the loudness. Between tracks: attacks that land
// together are joined (with who is how many ms behind), notes sounding the
// same swara (teal) or a Pa / Ma apart (gold) are joined, and the top row
// counts how many tracks play in each matra.
import { state, label, nearest, centsFromSa, swaraCents } from './music.js';
import { LANE_COLORS, LAYER_COLORS } from './pattern-model.js';

const hzOf = midi => 440 * Math.pow(2, (midi - 69) / 12);
const swaraOfCents = c => { const n = nearest(c); return label(n.idx, n.octave); };

// a track's frames, from the loaded song or from your live playing
export function trackFrames(pv, name) {
  if (pv.src === 'live') {
    const fr = pv.liveFrames;
    if (!fr.length) return null;
    const times = fr.map(f => f.t);
    return {
      n: fr.length, time: i => times[i], idx: t => bsearch(times, t),
      f0: i => fr[i].f0, conf: i => fr[i].conf, rms: i => fr[i].rms, ot: (i, k) => fr[i].ot[k] || 0,
      onsets: fr.filter(f => f.onset).map(f => [f.onset.t, f.onset.voice, f.onset.strength]),
    };
  }
  const t = pv.songs.tracks[name];
  if (!t) return null;
  const { js, ot } = t.data;
  const fps = pv.songs.song.analysis.sr / pv.songs.song.analysis.hop;
  return {
    n: js.frames, time: i => i / fps, idx: tt => Math.max(0, Math.min(js.frames - 1, Math.round(tt * fps))),
    f0: i => js.f0[i], conf: i => js.conf[i], rms: i => js.rms[i], ot: (i, k) => ot[i * 32 + k] / 255,
    onsets: js.onsets,
  };
}

function bsearch(a, t) {
  let lo = 0, hi = a.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m; else hi = m; }
  return Math.abs(a[hi] - t) < Math.abs(a[lo] - t) ? hi : lo;
}

function refLevel(pv, name, fr) {
  pv._ref = pv._ref || {};
  const key = pv.src + ':' + name + ':' + fr.n;
  if (pv._ref[key] != null) return pv._ref[key];
  const v = [];
  for (let i = 0; i < fr.n; i += 4) v.push(fr.rms(i));
  v.sort((a, b) => a - b);
  return (pv._ref[key] = v.length ? v[Math.floor(v.length * 0.95)] : -30);
}

export function drawDissect(pv, ctx, W, H) {
  const m = pv.model;
  const win = pv.window();
  const names = m.d.layers.filter(n => trackFrames(pv, n));
  pv.drawn = []; pv.fxCells = [];
  if (!names.length || !win) {
    ctx.fillStyle = '#7d7d96'; ctx.font = '13px system-ui';
    ctx.fillText(pv.src === 'song' ? 'Open the song in Songs to dissect it.' : 'Play for a while; your playing shows here.', 20, 40);
    return;
  }
  const { t0, t1 } = win;
  const lw = 140, top = 62, right = W - 6;
  const xT = t => lw + (t - t0) / (t1 - t0) * (right - lw);
  const tX = x => t0 + (x - lw) / (right - lw) * (t1 - t0);
  const drum = m.d.drum_track;
  const f = pv.focus;

  // lane heights: equal, or the focused one large
  const lanes = names.map(n => ({ name: n, key: 'track:' + n, kind: 'track', track: n, color: LAYER_COLORS[n] || '#ccc' }));
  const avail = H - top - 4;
  if (f === 'all' || !names.includes(f)) lanes.forEach(l => { l.h = avail / lanes.length; });
  else {
    const small = Math.max(38, avail * 0.32 / Math.max(1, lanes.length - 1));
    lanes.forEach(l => { l.h = l.name === f ? avail - small * (lanes.length - 1) : small; });
  }
  let y = top;
  for (const l of lanes) { l.y = y; y += l.h; }
  pv.rows = lanes;
  pv.geo = { lw, top, tX, xT, dissect: true };

  // ---- the matra grid behind everything
  const { grid } = m;
  const sub = grid.sub;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '11px system-ui';
  const wa = grid.where(t0), wb = grid.where(t1);
  for (let c = wa.c; c <= wb.c; c++) {
    for (let mm = 0; mm < grid.L; mm++) for (let s = 0; s < sub; s++) {
      const t = grid.timeAt(c, mm + s / sub);
      if (t < t0 - 1e-6 || t > t1 + 1e-6) continue;
      const x = xT(t);
      if (s) { ctx.fillStyle = '#ffffff0c'; ctx.fillRect(x, top, 1, H - top); continue; }
      ctx.fillStyle = mm === 0 ? '#ffd16677' : '#ffffff22';
      ctx.fillRect(x, top - 26, mm === 0 ? 2 : 1, H - top + 26);
      ctx.fillStyle = mm === 0 ? '#ffd166' : '#9a9ab4';
      ctx.fillText(mm === 0 ? 'X' : String(mm + 1), x + 8, top - 30);
      if (mm === 0 && grid.cycles[c]) { ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.fillText(`cycle ${grid.cycles[c].n} ${m.sect[c]?.letter || ''}`, x + 4, top - 48); ctx.textAlign = 'center'; }
    }
  }
  // who plays in each matra
  const ob = m.d.beats;
  for (let b = 0; b + 1 < ob.length; b++) {
    if (ob[b + 1] <= t0 || ob[b] >= t1) continue;
    let n = 0;
    for (const name of names) { const tx = m.d.texture[name]; if (tx && tx.on[b] > 0.35) n++; }
    const x = (xT(Math.max(t0, ob[b])) + xT(Math.min(t1, ob[b + 1]))) / 2;
    ctx.fillStyle = `rgba(71,209,195,${0.25 + 0.75 * n / names.length})`;
    ctx.fillText(String(n), x, top - 12);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7d7d96'; ctx.font = '10px system-ui'; ctx.fillText('tracks playing →', 6, top - 12);
  if (win.label != null) { ctx.fillStyle = '#ffd166'; ctx.fillText(`mark: ${win.label}`, 6, top - 48); }

  // ---- each track
  const notesY = {};      // per track, note -> y, for the links
  const onsetPts = [];    // {t, y, lane}
  for (const l of lanes) {
    const fr = trackFrames(pv, l.name);
    const ref = refLevel(pv, l.name, fr);
    const isDrum = l.name === drum && m.hits.length;
    const big = l.h >= 90;
    const hMain = l.h * (big ? 0.62 : 0.6), hOt = l.h * (big ? 0.16 : 0.15), hLoud = l.h * 0.12;
    const yMain = l.y + 4, yOt = yMain + hMain, yLoud = yOt + hOt, yHit = yLoud + hLoud, hHit = l.y + l.h - yHit - 2;
    ctx.fillStyle = '#ffffff30'; ctx.fillRect(0, l.y, W, 1);
    // label
    ctx.fillStyle = l.color; ctx.font = `600 ${big ? 14 : 12}px system-ui`; ctx.textBaseline = 'top';
    ctx.fillText(l.name, 8, l.y + 6);
    ctx.font = '10px system-ui'; ctx.fillStyle = '#7d7d96';
    if (l.h >= 34) ctx.fillText(f === l.name ? 'click: all' : 'click: only this', 8, isDrum && l.h >= 130 ? yMain + hMain / 2 + 14 : l.y + 22);
    if (l.h >= 130) {
      ctx.fillText(isDrum ? 'kit' : 'pitch line', 8, yMain + hMain / 2);
      ctx.fillText('overtones 1–8', 8, yOt + 2);
      ctx.fillText('loudness', 8, yLoud + 1);
      ctx.fillText('attacks, ms off', 8, yHit + 1);
    }
    ctx.textBaseline = 'middle';
    const i0 = fr.idx(t0), i1 = fr.idx(t1);

    if (isDrum) {
      const ls = m.activeLanes;
      const rh = hMain / Math.max(1, ls.length);
      ls.forEach((ln, k) => {
        const yy = yMain + k * rh + rh / 2;
        ctx.fillStyle = '#ffffff08'; ctx.fillRect(lw, yMain + k * rh, right - lw, 1);
        if (rh >= 9) { ctx.font = `${Math.min(11, rh - 1)}px system-ui`; ctx.fillStyle = LANE_COLORS[ln.id]; ctx.textAlign = 'right'; ctx.fillText(ln.name, lw - 4, yy); ctx.textAlign = 'left'; }
        for (const h of m.hits) {
          if (h.lane !== ln.id || h.t < t0 || h.t > t1) continue;
          const x = xT(h.t);
          ctx.fillStyle = LANE_COLORS[h.lane]; ctx.globalAlpha = 0.45 + 0.55 * h.s;
          ctx.beginPath(); ctx.arc(x, yy, Math.max(2, Math.min(rh / 2, 2 + h.s * rh / 2)), 0, 7); ctx.fill();
          ctx.globalAlpha = 1;
          if (h.dec > 0.2) { ctx.fillStyle = LANE_COLORS[h.lane] + '55'; ctx.fillRect(x, yy - 0.5, xT(Math.min(t1, h.t + h.dec)) - x, 1); }
          pv.drawn.push({ kind: 'hit', x, y: yy, obj: h, m: grid.where(h.t).m });
        }
      });
    } else {
      // pitch range of this stretch, then swara lines and the pitch line
      // range from the notes (steady pitches), so a stray spike doesn't squash the picture
      let lo = Infinity, hi = -Infinity;
      for (const n of m.notes[l.name] || []) if (n.t + n.dur > t0 && n.t < t1) { const c = centsFromSa(hzOf(n.midi)); lo = Math.min(lo, c); hi = Math.max(hi, c); }
      if (lo === Infinity) for (let i = i0; i <= i1; i++) {
        if (fr.f0(i) > 0 && fr.conf(i) > 0.8 && fr.rms(i) > ref - 30) { const c = centsFromSa(fr.f0(i)); lo = Math.min(lo, c); hi = Math.max(hi, c); }
      }
      if (lo === Infinity) { lo = -200; hi = 1300; }
      const mid = (lo + hi) / 2, span = Math.max(1300, hi - lo + 300);
      lo = mid - span / 2; hi = mid + span / 2;
      const yC = c => yMain + hMain - 4 - (c - lo) / (hi - lo) * (hMain - 8);
      ctx.font = '10px system-ui';
      for (let oct = Math.floor(lo / 1200) - 1; oct <= Math.ceil(hi / 1200); oct++) {
        for (let i = 0; i < 12; i++) {
          const c = oct * 1200 + swaraCents(i);
          if (c < lo || c > hi) continue;
          const yy = yC(c), inside = state.allowed.has(i);
          ctx.fillStyle = i === 0 ? '#ffffff40' : inside ? '#47d1c31e' : '#ff465a0e';
          ctx.fillRect(lw, yy, right - lw, i === 0 ? 1.5 : 1);
          if (inside && (hMain / ((hi - lo) / 100) >= 7 || i === 0)) { ctx.fillStyle = i === 0 ? '#ffffffaa' : '#47d1c3aa'; ctx.textAlign = 'right'; ctx.fillText(label(i, oct), lw - 4, yy); ctx.textAlign = 'left'; }
        }
      }
      ctx.strokeStyle = l.color; ctx.lineCap = 'round';
      // octave slips at an attack show as spikes: skip a point far from its neighbours' median
      const cs = [];
      for (let i = i0 - 3; i <= i1 + 3; i++) {
        const ok = i >= 0 && i < fr.n && fr.f0(i) > 0 && fr.conf(i) > 0.6 && fr.rms(i) > ref - 40;
        cs.push(ok ? centsFromSa(fr.f0(i)) : null);
      }
      const medAt = k => { const w = cs.slice(Math.max(0, k - 3), k + 4).filter(v => v != null).sort((a, b) => a - b); return w.length ? w[w.length >> 1] : null; };
      let prev = null;
      for (let i = i0; i <= i1; i++) {
        const c = cs[i - i0 + 3];
        const md = c == null ? null : medAt(i - i0 + 3);
        if (c == null || Math.abs(c - md) > 350) { prev = null; continue; }
        const x = xT(fr.time(i)), yy = yC(c);
        if (yy < yMain || yy > yMain + hMain) { prev = null; continue; }
        if (prev) {
          ctx.lineWidth = 1 + 3 * Math.max(0, Math.min(1, (fr.rms(i) - (ref - 40)) / 40));
          ctx.globalAlpha = 0.4 + 0.6 * Math.min(1, fr.conf(i));
          ctx.beginPath(); ctx.moveTo(prev[0], prev[1]); ctx.lineTo(x, yy); ctx.stroke();
        }
        prev = [x, yy];
      }
      ctx.globalAlpha = 1;
      // notes: swara and the step from the one before
      const ns = (m.notes[l.name] || []).filter(n => n.t + n.dur > t0 && n.t < t1);
      notesY[l.name] = [];
      let lastX = -1e9;
      ctx.font = `${big ? 12 : 10}px system-ui`; ctx.textBaseline = 'bottom';
      for (const n of ns) {
        const c = centsFromSa(hzOf(n.midi));
        const x = xT(Math.max(t0, n.t)), yy = yC(c);
        notesY[l.name].push({ n, x, x2: xT(Math.min(t1, n.t + n.dur)), y: yy, pc: ((Math.round(n.midi) % 12) + 12) % 12 });
        if (x - lastX > (big ? 30 : 22)) {
          ctx.fillStyle = '#fff'; ctx.fillText(swaraOfCents(c), x, yy - 5);
          if (n.step != null && n.step !== 0 && big) { ctx.fillStyle = n.step > 0 ? '#9be564' : '#ff9a52'; ctx.fillText((n.step > 0 ? '↑' : '↓') + Math.abs(n.step), x, yy + 16); }
          lastX = x;
        }
        pv.drawn.push({ kind: 'note', x, x2: xT(Math.min(t1, n.t + n.dur)), y: yy, obj: n, row: { layer: l.name } });
      }
      ctx.textBaseline = 'middle';
    }

    // overtones: 1x at the bottom of the strip, 8x at the top
    const kh = hOt / 8;
    for (let i = i0; i <= i1; i++) {
      const x = xT(fr.time(i)), x2 = xT(fr.time(Math.min(fr.n - 1, i + 1)));
      if (fr.rms(i) < ref - 45) continue;
      for (let k = 0; k < 8; k++) {
        const a = fr.ot(i, k);
        if (a <= 0.35) continue;
        ctx.fillStyle = `rgba(255,236,200,${Math.min(0.9, Math.pow((a - 0.35) / 0.65, 1.3))})`;
        ctx.fillRect(x, yOt + hOt - (k + 1) * kh, Math.max(1, x2 - x), kh - 0.5);
      }
    }
    ctx.fillStyle = '#ffffff10'; ctx.fillRect(lw, yOt, right - lw, 1);
    // loudness
    ctx.beginPath(); ctx.moveTo(xT(fr.time(i0)), yLoud + hLoud);
    for (let i = i0; i <= i1; i++) ctx.lineTo(xT(fr.time(i)), yLoud + hLoud - Math.max(0, Math.min(1, (fr.rms(i) + 60) / 60)) * hLoud);
    ctx.lineTo(xT(fr.time(i1)), yLoud + hLoud); ctx.closePath();
    ctx.fillStyle = l.color + '55'; ctx.fill();
    // attacks, with how far each sits from the nearest step of the grid
    const ons = isDrum ? [...new Set(m.hits.filter(h => h.t >= t0 && h.t <= t1).map(h => h.t))].map(t => [t, 0, 0.7])
      : (m.d.attacks?.[l.name] || fr.onsets).filter(o => o[0] >= t0 && o[0] <= t1).map(o => (o.length === 2 ? [o[0], 0, o[1]] : o));
    let lastLab = -1e9;
    ctx.font = '9px system-ui';
    for (const o of ons) {
      const x = xT(o[0]);
      ctx.fillStyle = l.color; ctx.fillRect(x - 1, yHit, 2, hHit * (0.5 + 0.5 * (o[2] ?? 0.6)));
      const w = grid.where(o[0]);
      const q = Math.round(w.m * sub) / sub;
      const off = Math.round((o[0] - grid.timeAt(w.c, q)) * 1000);
      if (Math.abs(off) >= 8 && x - lastLab > 26 && hHit >= 8) { ctx.fillStyle = off > 0 ? '#ff9a52' : '#6fb6ff'; ctx.fillText((off > 0 ? '+' : '') + off, x + 2, yHit + hHit / 2); lastLab = x; }
      onsetPts.push({ t: o[0], x, y: yHit + 1, lane: l.name });
    }
  }

  // ---- between tracks
  // attacks that land together: joined, with how many ms each is behind the first
  onsetPts.sort((a, b) => a.t - b.t);
  for (let i = 0; i < onsetPts.length;) {
    let j = i + 1;
    while (j < onsetPts.length && onsetPts[j].t - onsetPts[i].t <= 0.035) j++;
    const grp = onsetPts.slice(i, j);
    const tracks = new Set(grp.map(g => g.lane));
    if (tracks.size >= 2) {
      const first = {};
      for (const g of grp) if (!(g.lane in first)) first[g.lane] = g;
      const pts = Object.values(first).sort((a, b) => a.y - b.y);
      ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y); ctx.stroke();
      ctx.setLineDash([]);
      const t0g = Math.min(...pts.map(p => p.t));
      ctx.font = '9px system-ui'; ctx.fillStyle = '#ffffffbb';
      for (const p of pts) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 7); ctx.fill();
        const d = Math.round((p.t - t0g) * 1000);
        if (d >= 5) ctx.fillText(`+${d}ms`, p.x + 4, p.y - 6);
      }
    }
    i = j;
  }
  // notes sounding together on the same swara (teal) or a Pa / Ma apart (gold)
  const pitchedNames = Object.keys(notesY);
  for (let a = 0; a < pitchedNames.length; a++) for (let b = a + 1; b < pitchedNames.length; b++) {
    let drawnN = 0;
    for (const na of notesY[pitchedNames[a]]) for (const nb of notesY[pitchedNames[b]]) {
      if (drawnN > 60) break;
      const s0 = Math.max(na.n.t, nb.n.t), s1 = Math.min(na.n.t + na.n.dur, nb.n.t + nb.n.dur);
      if (s1 - s0 < 0.08) continue;
      const iv = ((na.pc - nb.pc) % 12 + 12) % 12;
      const col = iv === 0 ? '#47d1c3' : iv === 5 || iv === 7 ? '#ffd166' : null;
      if (!col) continue;
      const x = xT(Math.max(t0, s0));
      ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x, na.y); ctx.lineTo(x, nb.y); ctx.stroke();
      ctx.globalAlpha = 1;
      drawnN++;
    }
  }
  // playhead and your drag
  if (pv.now != null && pv.now >= t0 && pv.now <= t1) { ctx.fillStyle = '#47d1c3'; ctx.fillRect(xT(pv.now) - 1, top - 20, 2, H - top + 20); }
  if (pv.drag && pv.drag.b) {
    const d = pv.drag;
    ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]);
    ctx.strokeRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    ctx.setLineDash([]);
  }
  // marks over the lanes they belong to
  for (const mk of pv.marks()) {
    if (mk.t1 < t0 || mk.t0 > t1) continue;
    const rs = mk.lanes && mk.lanes.length ? lanes.filter(l => mk.lanes.includes(l.key) || (l.name === drum && mk.lanes.some(x => m.lanes.includes(x))) || mk.lanes.includes('notes:' + l.name) || mk.lanes.includes('fx:' + l.name)) : lanes;
    if (!rs.length) continue;
    const x0 = xT(Math.max(t0, mk.t0)), x1 = xT(Math.min(t1, mk.t1));
    const y0 = Math.min(...rs.map(r => r.y)), y1 = Math.max(...rs.map(r => r.y + r.h));
    ctx.strokeStyle = mk.color; ctx.lineWidth = 1.5; ctx.strokeRect(x0, y0 + 1, x1 - x0, y1 - y0 - 2);
    ctx.fillStyle = mk.color; ctx.font = '11px system-ui'; ctx.textBaseline = 'top'; ctx.fillText(mk.label || '', x0 + 3, y0 + 3); ctx.textBaseline = 'middle';
  }
}

// words for what's under the mouse in the dissect view
export function dissectInfo(pv, name, t) {
  const fr = trackFrames(pv, name);
  if (!fr) return '';
  const i = fr.idx(t);
  const parts = [name];
  if (fr.f0(i) > 0 && fr.conf(i) > 0.6) {
    const n = nearest(centsFromSa(fr.f0(i)));
    const b = Math.round(n.bend);
    parts.push(`${label(n.idx, n.octave)} ${b > 0 ? '+' : b < 0 ? '−' : '±'}${Math.abs(b)}¢ (${fr.f0(i).toFixed(1)} Hz)`);
  }
  parts.push(`${Math.round(fr.rms(i))} dB`);
  const ot = [];
  for (let k = 0; k < 8; k++) ot.push([k + 1, fr.ot(i, k)]);
  const lit = ot.filter(o => o[1] > 0.35).sort((a, b) => b[1] - a[1]).slice(0, 4).map(o => o[0] + '×');
  if (lit.length) parts.push('strongest overtones ' + lit.join(' '));
  return parts.join(' · ');
}
