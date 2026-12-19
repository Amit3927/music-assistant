// Build 27: the dashboard as screens you add, hide, move and resize; named layouts kept in
// the data folder; a settings sheet; Ctrl+K search; one help line; every move on one spring.
import { spring, reduced } from './spring.js';

const $ = id => document.getElementById(id);
const ICON = d => `<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const X = ICON('M6 6l12 12M18 6L6 18'), MAX = ICON('M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7'), MIN = ICON('M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7');

export const SCREENS = {
  spec: { t: 'Spectrogram', s: 'notes, Hz and overtones, up to 20 minutes back', w: 8, h: 6 },
  now: { t: 'Now', s: 'the swara you are on, and how close', w: 4, h: 6 },
  mandala: { t: 'Swara wheel', s: 'what sounds together, and chord shapes', w: 5, h: 7 },
  trail: { t: 'Raga map', s: 'the raga on your neck, or as lanes', w: 7, h: 7 },
  track: { t: 'Your track', s: 'steps between notes, moves between chords', w: 12, h: 8 },
  pattern: { t: 'Pattern', s: 'every piece of the kit, one lane each', w: 12, h: 12 },
  gmap: { t: 'Guitar map', s: 'the whole song\'s guitar: notes, phrases, loops, chords', w: 12, h: 14 },
  rhythm: { t: 'Song shape', s: 'one row per instrument, or 3D', w: 12, h: 11 },
  overtones: { t: 'Overtones', s: 'strength of each partial', w: 6, h: 4 },
  guide: { t: 'Noticed', s: 'observations, never grades', w: 6, h: 4 },
};
const BUILT_IN = {
  'Play': [['spec', 8, 6], ['now', 4, 6], ['mandala', 5, 7], ['trail', 7, 7]],
  'Study a song': [['gmap', 12, 14], ['rhythm', 8, 9], ['guide', 4, 9], ['pattern', 12, 12], ['track', 6, 8], ['spec', 6, 8]],
  'Everything': [['spec', 8, 5], ['now', 4, 5], ['trail', 7, 7], ['mandala', 5, 7], ['track', 12, 8], ['pattern', 12, 12], ['gmap', 12, 14], ['rhythm', 12, 11], ['overtones', 6, 4], ['guide', 6, 4]],
};
const copy = o => JSON.parse(JSON.stringify(o));

export function initDashboard({ practice, km, api }) {
  const main = document.querySelector('main');
  const els = {};
  for (const p of main.querySelectorAll(':scope > .panel[data-screen]')) els[p.dataset.screen] = p;

  // ---- layouts: in the data folder (survive updates), with a copy in this browser for a fast start ----
  let store = null;
  try { store = JSON.parse(localStorage.getItem('ma-layouts') || 'null'); } catch { }
  if (!store || !store.lays) store = { lays: copy(BUILT_IN), cur: 'Play' };
  let items = [];
  const layout = () => store.lays[store.cur] || store.lays.Play || BUILT_IN.Play;
  const toItems = l => l.filter(a => SCREENS[a[0]]).map(a => ({ id: a[0], w: a[1], h: a[2] }));
  let saveT = 0;
  const save = () => {
    store.lays[store.cur] = items.map(i => [i.id, i.w, i.h]);
    try { localStorage.setItem('ma-layouts', JSON.stringify(store)); } catch { }
    clearTimeout(saveT); saveT = setTimeout(() => api('/api/ui/layout', store).catch(() => { }), 400);
  };

  // ---- each screen gets the same header buttons and a resize corner ----
  for (const [id, el] of Object.entries(els)) {
    const head = el.querySelector(':scope > .panel-head');
    if (head) {
      const b = document.createElement('span'); b.className = 'scr-btns';
      b.innerHTML = `<button class="pb mx" aria-label="Fill the window" title="Fill the window (Esc to go back). Or double-click the title.">${MAX}</button><button class="pb cl" aria-label="Hide ${SCREENS[id].t}" title="Hide this screen. Bring it back from Screens.">${X}</button>`;
      head.appendChild(b);
      b.querySelector('.mx').onclick = () => maxi(el);
      b.querySelector('.cl').onclick = () => hide(id);
      head.addEventListener('dblclick', e => { if (!e.target.closest('button,select,input,label,.seg,textarea,a')) maxi(el); });
      head.addEventListener('pointerdown', e => { if (e.button === 0 && !e.target.closest('button,select,input,label,.seg,textarea,a')) { e.preventDefault(); startDrag(e, el); } });
      if (!head.title) head.title = 'Drag the title to move this screen. Double-click to fill the window.';
    }
    const rz = document.createElement('div'); rz.className = 'rz'; rz.title = 'Drag to resize. It snaps to the grid.';
    rz.addEventListener('pointerdown', e => startResize(e, el));
    el.appendChild(rz);
  }

  const apply = () => {
    const on = new Set(items.map(i => i.id));
    for (const [id, el] of Object.entries(els)) el.classList.toggle('off', !on.has(id));
    for (const it of items) { const el = els[it.id]; el.style.setProperty('--w', it.w); el.style.setProperty('--h', it.h); main.appendChild(el); }
    for (const [id, el] of Object.entries(els)) if (!on.has(id)) main.appendChild(el);
    drawLays(); count();
    window.dispatchEvent(new Event('resize'));
  };

  // FLIP: measure, change, then let the spring carry each screen from where it was
  function flip(change, skip) {
    const before = new Map();
    for (const [id, el] of Object.entries(els)) if (!el.classList.contains('off')) before.set(id, el.getBoundingClientRect());
    change();
    for (const [id, el] of Object.entries(els)) {
      if (id === skip || el.classList.contains('off') || el.classList.contains('max')) continue;
      const a = before.get(id); if (!a) continue;
      el.style.transform = '';
      const b = el.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / b.width, sy = a.height / b.height;
      if (Math.abs(dx) + Math.abs(dy) < 0.5 && Math.abs(sx - 1) + Math.abs(sy - 1) < 0.005) continue;
      carry(el, dx, dy, sx, sy);
    }
  }
  function carry(el, dx, dy, sx, sy) {
    el._sp && el._sp.stop();
    el.style.transformOrigin = '0 0';
    el._sp = spring(1, 0, p => { el.style.transform = p ? `translate(${dx * p}px,${dy * p}px) scale(${1 + (sx - 1) * p},${1 + (sy - 1) * p})` : ''; });
  }
  function enter(el) {
    el._sp && el._sp.stop();
    el.style.transformOrigin = '50% 40%';
    el._sp = spring(0, 1, p => { el.style.opacity = Math.min(1, p * 1.4); el.style.transform = p === 1 ? '' : `translateY(${(1 - p) * 24}px) scale(${0.9 + 0.1 * p})`; if (p === 1) el.style.opacity = ''; });
  }

  function hide(id) {
    const el = els[id]; if (!el || el._leaving) return;
    if (el.classList.contains('max')) maxi(el);
    el._leaving = true; el._sp && el._sp.stop();
    el.style.transformOrigin = '50% 40%';
    spring(1, 0, p => { el.style.opacity = p; el.style.transform = `scale(${0.9 + 0.1 * p})`; }, {
      k: 600, c: 50, done: () => {
        flip(() => { items = items.filter(i => i.id !== id); apply(); });
        el.style.opacity = ''; el.style.transform = ''; el._leaving = false;
        save(); help(SCREENS[id].t, 'Hidden. Bring it back from Screens, top right.');
      },
    });
  }
  function show(id) {
    const el = els[id];
    if (items.some(i => i.id === id)) { el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' }); nudge(el); return; }
    const d = SCREENS[id];
    flip(() => { items.push({ id, w: d.w, h: d.h }); apply(); }, id);
    enter(el);
    setTimeout(() => el.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'nearest' }), 60);
    save();
  }
  function nudge(el) { el.style.transformOrigin = '50% 50%'; spring(1, 0, p => (el.style.transform = p ? `scale(${1 + 0.025 * Math.sin(p * Math.PI)})` : ''), { k: 300, c: 14 }); }

  // drag a screen by its title: it lifts, follows your hand, the others make room, it settles
  function startDrag(e, el) {
    if (el.classList.contains('max')) return;
    const id = el.dataset.screen, r0 = el.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
    let moved = false, lift = 0, lx = r0.left, ly = r0.top, tx = 0, ty = 0, raf = 0;
    const place = () => {
      const g = main.getBoundingClientRect();      // main is the offset parent of every screen
      tx = lx - (g.left + main.clientLeft + el.offsetLeft); ty = ly - (g.top + main.clientTop + el.offsetTop);
      el.style.transformOrigin = `${ox}px ${oy}px`;
      el.style.transform = `translate(${tx}px,${ty}px) scale(${1 + 0.02 * lift})`;
    };
    const mv = ev => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
      if (!moved) { moved = true; el._sp && el._sp.stop(); el.classList.add('lift'); document.body.style.userSelect = 'none'; spring(0, 1, p => { lift = p; place(); }); }
      lx = ev.clientX - ox; ly = ev.clientY - oy;
      const over = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest && n.closest('main > .panel')).find(p => p && p !== el);
      if (over) {
        const a = items.findIndex(i => i.id === id), b = items.findIndex(i => i.id === over.dataset.screen);
        if (a >= 0 && b >= 0 && a !== b) flip(() => { const [it] = items.splice(a, 1); items.splice(b, 0, it); apply(); }, id);
      }
      place();
      cancelAnimationFrame(raf);
      const edge = ev.clientY > innerHeight - 60 ? 14 : ev.clientY < 120 ? -14 : 0;
      if (edge) { const roll = () => { window.scrollBy(0, edge); place(); raf = requestAnimationFrame(roll); }; raf = requestAnimationFrame(roll); }
    };
    const up = () => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); cancelAnimationFrame(raf);
      document.body.style.userSelect = '';
      if (!moved) return;
      const fx = tx, fy = ty;
      el._sp = spring(1, 0, p => { el.style.transform = p ? `translate(${fx * p}px,${fy * p}px) scale(${1 + 0.02 * p})` : ''; if (!p) el.classList.remove('lift'); });
      save();
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  // resize from the corner: snaps to 12 columns and 64 px rows; the rest reflow on the spring
  function startResize(e, el) {
    e.preventDefault(); e.stopPropagation();
    const it = items.find(i => i.id === el.dataset.screen); if (!it) return;
    const col = (main.clientWidth - 32 + 8) / 12, row = 72, x0 = e.clientX, y0 = e.clientY, w0 = it.w, h0 = it.h;
    el.classList.add('lift'); document.body.style.userSelect = 'none';
    const mv = ev => {
      const w = Math.max(3, Math.min(12, Math.round(w0 + (ev.clientX - x0) / col))), h = Math.max(3, Math.min(18, Math.round(h0 + (ev.clientY - y0) / row)));
      if (w !== it.w || h !== it.h) { flip(() => { it.w = w; it.h = h; el.style.setProperty('--w', w); el.style.setProperty('--h', h); }); window.dispatchEvent(new Event('resize')); }
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); el.classList.remove('lift'); document.body.style.userSelect = ''; save(); window.dispatchEvent(new Event('resize')); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  function maxi(el, force) {
    const on = force ?? !el.classList.contains('max');
    const a = el.getBoundingClientRect();
    document.querySelectorAll('main > .panel.max').forEach(x => { if (x !== el) { x.classList.remove('max'); x.querySelector('.mx').innerHTML = MAX; } });
    el.classList.toggle('max', on); document.body.classList.toggle('has-max', on);
    el.querySelector('.mx').innerHTML = on ? MIN : MAX;
    el.style.transform = '';
    const b = el.getBoundingClientRect();
    carry(el, a.left - b.left, a.top - b.top, a.width / b.width, a.height / b.height);
    window.dispatchEvent(new Event('resize'));
  }

  // ---- layouts row ----
  function drawLays() {
    const names = Object.keys(store.lays);
    $('lays').innerHTML = names.map(n => `<button class="lay ${n === store.cur ? 'on' : ''}" data-l="${esc(n)}" title="Switch to the ${esc(n)} layout">${esc(n)}${BUILT_IN[n] ? '' : `<span class="x" data-del="${esc(n)}" title="Delete this layout">×</span>`}</button>`).join('') +
      `<button class="lay save" id="lay-save" title="Keep this arrangement under a name">Save as…</button>`;
    $('lays').querySelectorAll('[data-l]').forEach(b => (b.onclick = e => {
      const del = e.target.dataset.del;
      if (del) { e.stopPropagation(); delete store.lays[del]; if (store.cur === del) { store.cur = 'Play'; items = toItems(layout()); apply(); } save(); drawLays(); return; }
      switchTo(b.dataset.l);
    }));
    $('lay-save').onclick = () => nameLayout();
  }
  function nameLayout() {
    const btn = $('lay-save');
    const inp = document.createElement('input');
    inp.className = 'lay'; inp.placeholder = 'name, then Enter'; inp.style.width = '160px';
    btn.replaceWith(inp); inp.focus();
    const done = ok => {
      const n = inp.value.trim().slice(0, 30);
      if (ok && n) { store.lays[n] = items.map(i => [i.id, i.w, i.h]); store.cur = n; save(); help('Saved', `Your layout "${n}".`); }
      drawLays();
    };
    inp.onkeydown = e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    inp.onblur = () => done(true);
  }
  function switchTo(n) {
    if (!store.lays[n] || n === store.cur) return;
    save(); store.cur = n;
    const next = toItems(store.lays[n]);
    const keep = new Set(next.map(i => i.id));
    const leaving = items.filter(i => !keep.has(i.id)).map(i => els[i.id]);
    leaving.forEach(el => spring(1, 0, p => (el.style.opacity = p), { k: 700, c: 55 }));
    setTimeout(() => {
      const had = new Set(items.map(i => i.id));
      flip(() => { leaving.forEach(el => (el.style.opacity = '')); items = next; apply(); });
      for (const it of items) if (!had.has(it.id)) enter(els[it.id]);
      window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
      save();
    }, reduced() ? 0 : 140);
  }
  function count() { const n = Object.keys(SCREENS).length - items.length; $('hcount').textContent = n ? `${n} hidden` : ''; }

  // ---- popovers: settings sheet, screens tray, search; all open on the spring ----
  let open = null;
  function pop(el, on, side) {
    if (on) el.classList.remove('hidden');
    el._p ??= 0; el._ps && el._ps.stop();
    el._ps = spring(el._p, on ? 1 : 0, p => {
      el._p = p;
      el.style.opacity = Math.max(0, Math.min(1, p * 1.3));
      el.style.transform = side ? `translateX(${(1 - p) * 105}%)` : `translateY(${(1 - p) * -10}px) scale(${0.94 + 0.06 * p})`;
      if (!on && p < 0.01) el.classList.add('hidden');
    }, { k: 520, c: 40 });
  }
  const scrim = $('scrim');
  function close() {
    if (!open) return;
    pop($(open), false, open === 'sheet' || open === 'cust'); open = null;
    scrim._s && scrim._s.stop();
    scrim._s = spring(+scrim.style.opacity || 1, 0, p => { scrim.style.opacity = p; if (p < 0.01) scrim.classList.add('hidden'); }, { k: 500, c: 45 });
  }
  function openPop(id) {
    if (open === id) return close();
    if (open) close();
    open = id; pop($(id), true, id === 'sheet' || id === 'cust');
    if (id === 'cust') return;                 // no dimming: you watch the dashboard change behind it
    scrim.classList.remove('hidden'); scrim._s && scrim._s.stop();
    scrim._s = spring(+scrim.style.opacity || 0, 1, p => (scrim.style.opacity = p), { k: 500, c: 45 });
  }
  scrim.onclick = close;
  $('sheet-close').onclick = close;
  $('menu').onclick = () => openPop('sheet');
  // a tool in the sheet closes the sheet, so what it opens is in view
  for (const id of ['songs-toggle', 'tuner-toggle', 'fb-toggle', 'record-start']) $(id).addEventListener('click', () => close());
  $('record-start').onclick = () => { if (!$('record').classList.contains('on')) $('record').click(); };
  $('reset-layouts').onclick = () => { for (const n of Object.keys(BUILT_IN)) store.lays[n] = copy(BUILT_IN[n]); const n = BUILT_IN[store.cur] ? store.cur : 'Play'; store.cur = ''; close(); switchTo(n); };

  // ---- Customise screens: one panel with a switch, a width, a height and an order for each ----
  const WIDTHS = [['S', 4], ['M', 6], ['L', 8], ['Full', 12]], HEIGHTS = [['short', 4], ['medium', 7], ['tall', 10], ['very tall', 14]];
  const near = (list, v) => list.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];
  $('addb').onclick = () => { drawCust(); if (open !== 'cust') openPop('cust'); };
  $('cust-close').onclick = close;
  function drawCust() {
    const on = new Set(items.map(i => i.id));
    $('mini').innerHTML = items.map(i => `<i style="grid-column:span ${i.w};grid-row:span ${i.h}">${esc(SCREENS[i.id].t)}</i>`).join('');
    const order = [...items.map(i => i.id), ...Object.keys(SCREENS).filter(k => !on.has(k))];
    $('crows').innerHTML = order.map(k => {
      const it = items.find(i => i.id === k), d = SCREENS[k], w = it ? it.w : d.w, h = it ? it.h : d.h;
      return `<div class="crow ${it ? '' : 'offr'}" data-k="${k}">
        <button class="sw ${it ? 'on' : ''}" data-act="tog" role="switch" aria-checked="${!!it}" aria-label="Show ${esc(d.t)}"><i></i></button>
        <div class="ct">${esc(d.t)}<small>${esc(d.s)}</small></div>
        <div class="mv"><button data-act="up" aria-label="Move ${esc(d.t)} up">↑</button><button data-act="down" aria-label="Move ${esc(d.t)} down">↓</button></div>
        <div class="cs"><div class="seg" aria-label="Width">${WIDTHS.map(([n, v]) => `<button data-act="w" data-v="${v}" class="${n === near(WIDTHS, w) ? 'on' : ''}">${n}</button>`).join('')}</div>
          <div class="seg" aria-label="Height">${HEIGHTS.map(([n, v]) => `<button data-act="h" data-v="${v}" class="${n === near(HEIGHTS, h) ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      </div>`;
    }).join('');
  }
  $('crows').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'), r = e.target.closest('.crow'); if (!b || !r) return;
    const k = r.dataset.k, it = items.find(i => i.id === k), act = b.dataset.act;
    if (act === 'tog') { if (it) hide(k); else show(k); setTimeout(drawCust, it ? 520 : 80); return; }
    if (!it) { show(k); setTimeout(drawCust, 80); return; }
    if (act === 'w' || act === 'h') { flip(() => { it[act] = +b.dataset.v; apply(); }); }
    if (act === 'up' || act === 'down') {
      const a = items.indexOf(it), z = act === 'up' ? a - 1 : a + 1; if (z < 0 || z >= items.length) return;
      flip(() => { items.splice(a, 1); items.splice(z, 0, it); apply(); });
    }
    save(); drawCust();
  });
  $('c-save').onclick = () => { close(); setTimeout(nameLayout, 200); };
  $('c-reset').onclick = () => {
    const base = BUILT_IN[store.cur];
    if (!base) { help('Reset', 'Only Play, Study a song and Everything can be reset. Delete your own layouts with × on their name.'); return; }
    flip(() => { items = toItems(base); apply(); }); save(); drawCust();
  };

  // ---- Ctrl+K: find any screen, layout, setting or tool ----
  const sheetRow = (n, id) => ({ n, s: 'setting', f: () => { openPop('sheet'); setTimeout(() => $(id).focus(), 200); } });
  const commands = () => [
    ...Object.entries(SCREENS).map(([k, d]) => ({ n: (items.some(i => i.id === k) ? 'Go to ' : 'Add ') + d.t, s: 'screen', f: () => show(k) })),
    ...Object.keys(store.lays).map(n => ({ n: 'Layout: ' + n, s: 'layout', f: () => switchTo(n) })),
    { n: 'Customise screens', s: 'screen', f: () => $('addb').click() },
    { n: 'Practice', s: 'screen', f: () => tab('practice') }, { n: 'Knowledge map', s: 'screen', f: () => tab('map') },
    sheetRow('Microphone', 'device'), sheetRow('Gate', 'gate'), sheetRow('Quiet room', 'calibrate'), sheetRow('Names: Sa Re Ga or C D E', 'names'),
    sheetRow('Pure or fretted', 'reference'), sheetRow('Close enough (cents)', 'tol'), sheetRow('Find Sa from my playing', 'findsa'),
    { n: 'Sa', s: 'setting', f: () => $('sa').focus() }, { n: 'Raga', s: 'setting', f: () => $('raga').focus() },
    { n: 'Reference songs', s: 'tool', f: () => $('songs-toggle').click() }, { n: 'Tuner', s: 'tool', f: () => $('tuner-toggle').click() },
    { n: 'Record this session', s: 'tool', f: () => $('record-start').click() }, { n: 'Freeze all views', s: 'tool', f: () => $('freeze').click() },
    { n: 'Give feedback', s: 'tool', f: () => $('fb-toggle').click() }, { n: 'Keep this moment on the map', s: 'tool', f: () => $('map-capture').click() },
  ];
  let hits = [], sel = 0;
  const find = () => { const q = $('pal-q').value.toLowerCase().trim(); hits = commands().filter(c => !q || c.n.toLowerCase().includes(q)).slice(0, 10); sel = 0; list(); };
  const list = () => {
    $('pal-res').innerHTML = hits.map((c, i) => `<li class="${i === sel ? 'sel' : ''}" data-i="${i}">${esc(c.n)}<span>${c.s}</span></li>`).join('');
    $('pal-res').querySelectorAll('li').forEach(li => (li.onclick = () => run(+li.dataset.i)));
  };
  const run = i => { const c = hits[i]; close(); if (c) setTimeout(c.f, 120); };
  $('pal-q').oninput = find;
  $('pal-q').onkeydown = e => {
    if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); list(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); list(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); run(sel); }
  };
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('pal-q').value = ''; find(); openPop('pal'); setTimeout(() => $('pal-q').focus(), 30); return; }
    if (e.key === 'Escape') {
      if (open) { close(); e.stopImmediatePropagation(); }
      else { const m = document.querySelector('main > .panel.max'); if (m) maxi(m, false); }
    }
  }, true);

  // ---- tabs: Dashboard, Practice, Knowledge map ----
  const tabs = $('tabs');
  const syncTabs = () => {
    const s = km.map.isOpen() ? 'map' : practice.isOpen() ? 'practice' : 'dash';
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === s));
  };
  function tab(s) {
    if (s === 'practice') { if (km.map.isOpen()) km.map.close(); practice.open(true); slideIn($('practice')); }
    else if (s === 'map') { if (practice.isOpen()) practice.open(false); km.map.open().then(() => slideIn($('kmap'))).catch(err => help('Map', 'The map could not open: ' + err.message)); }
    else { if (practice.isOpen()) practice.open(false); if (km.map.isOpen()) km.map.close(); }
    setTimeout(syncTabs, 0);
  }
  function slideIn(el) { if (!el) return; spring(1, 0, p => { el.style.opacity = 1 - p * 0.9; el.style.transform = p ? `translateY(${p * 16}px)` : ''; if (!p) el.style.opacity = ''; }); }
  tabs.onclick = e => { const b = e.target.closest('button'); if (b) tab(b.dataset.s); };
  const tabWatch = new MutationObserver(syncTabs);
  tabWatch.observe($('practice'), { attributes: true, attributeFilter: ['class'] });
  const kmEl = $('kmap'); if (kmEl) tabWatch.observe(kmEl, { attributes: true, attributeFilter: ['class'] });

  // ---- drawers (songs, ragas, tuner, feedback) slide in on the spring ----
  const drawerWatch = new MutationObserver(ms => {
    for (const m of ms) {
      const el = m.target, was = (m.oldValue || '').split(' ').includes('hidden'), now = el.classList.contains('hidden');
      if (was && !now) { el._ds && el._ds.stop(); el._ds = spring(1, 0, p => { el.style.opacity = 1 - p; el.style.transform = p ? `translateX(${p * 40}px)` : ''; if (!p) el.style.opacity = ''; }, { k: 520, c: 40 }); }
    }
  });
  for (const id of ['songs', 'ragas', 'tuner', 'fb-drawer']) $(id) && drawerWatch.observe($(id), { attributes: true, attributeFilter: ['class'], attributeOldValue: true });

  // ---- one help line at the bottom: what you point at, instead of pop-up tooltips ----
  const helpEl = $('help');
  let helpT = 0;
  function help(head, text) {
    clearTimeout(helpT);
    helpEl.innerHTML = `<b>${esc(head)}</b>${esc(text)}`; helpEl.classList.remove('hidden');
  }
  document.addEventListener('pointerover', e => {
    let n = e.target.closest && e.target.closest('[title],[data-h]');
    if (!n) { helpT = setTimeout(() => helpEl.classList.add('hidden'), 600); return; }
    if (n.title) { n.dataset.h = n.title; n.removeAttribute('title'); }   // the help line replaces the tooltip
    const scr = n.closest('main > .panel');
    const head = scr ? SCREENS[scr.dataset.screen]?.t || '' : (n.getAttribute('aria-label') || n.textContent || '').trim().split('\n')[0].slice(0, 28);
    help(head || 'Tip', n.dataset.h);
  });

  // ---- full screens, drawers and a filled screen start under the top bar and the play bar ----
  const setTop = () => document.documentElement.style.setProperty('--top', `${Math.round($('tbar') ? $('tbar').getBoundingClientRect().bottom : 56)}px`);
  const topWatch = new ResizeObserver(setTop);
  topWatch.observe(document.querySelector('header')); if ($('tbar')) topWatch.observe($('tbar'));
  addEventListener('scroll', setTop, { passive: true }); setTop();

  // ---- start: this browser's copy now, then the data folder's copy ----
  items = toItems(layout());
  apply();
  api('/api/ui/layout').then(s => {
    if (s && s.lays && Object.keys(s.lays).length) {
      const changed = JSON.stringify(s) !== JSON.stringify(store);
      store = s; if (!store.lays[store.cur]) store.cur = 'Play';
      if (changed) { flip(() => { items = toItems(layout()); apply(); }); try { localStorage.setItem('ma-layouts', JSON.stringify(store)); } catch { } }
    } else save();
  }).catch(() => { });

  return { show, hide, switchTo, help };
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
