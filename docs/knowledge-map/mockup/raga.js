import { RAGAS, SCALES, PURE, swaraName } from './data.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const R = 12, H = 13, SA = 146.83;
const LAYERS = [
  ['varjit', 'Varjit', 'swaras left out, as holes'], ['weight', 'Vadi / samvadi', 'weight = importance'],
  ['aroha', 'Aroha', 'the way up, outside'], ['avaroha', 'Avaroha', 'the way down, inside'],
  ['pakad', 'Pakad', 'the signature phrase'], ['nyas', 'Nyas', 'resting swaras, as wells'],
  ['shruti', 'Shruti', 'pure place vs the fret'], ['orn', 'Ornaments', 'andolan, meend, kan'],
  ['register', 'Register', 'where the mass sits'], ['prahar', 'Prahar', 'time of day, as light'],
  ['rel', 'Close relatives', 'their extra swaras ghosted'], ['you', 'Your playing', 'your trail through it'],
];
const clone = (o) => JSON.parse(JSON.stringify(o));
const pc = (n) => ((n % 12) + 12) % 12;

export function initRaga({ THREE, OrbitControls, onClose, onSave }) {
  const canvas = $('#rgl'), st = canvas.parentElement, labelsEl = $('#rlabels');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#06080d');
  const camera = new THREE.PerspectiveCamera(45, 1, .5, 500); camera.position.set(0, 26, 46);
  const controls = new OrbitControls(camera, canvas); controls.enableDamping = true; controls.target.set(0, 4, 0);
  scene.add(new THREE.HemisphereLight('#c9d6ff', '#140f0a', 1.1));
  const light = new THREE.DirectionalLight('#fff', 1.6); scene.add(light);
  const group = new THREE.Group(); scene.add(group);
  let base, cur, fromNode, layers = new Set(['varjit', 'weight', 'aroha', 'nyas']), sel = null, clickables = [], bodies = {}, anim = [], labels = [];
  let playing = -1;

  $('#rLayers').innerHTML = LAYERS.map(([k, n, d]) => `<label class="ly"><input type="checkbox" data-l="${k}"> <span>${n}<br><small>${d}</small></span></label>`).join('');
  $('#rLayers').onchange = (e) => { const k = e.target.dataset.l; e.target.checked ? layers.add(k) : layers.delete(k); build(); };
  $('#rPick').innerHTML = Object.keys(SCALES).map((k) => `<option>${k}</option>`).join('');
  $('#rPick').onchange = () => { load(defFor($('#rPick').value)); };
  $('#rBack').onclick = () => { stopAudio(); onClose(); };

  function defFor(name) {
    if (RAGAS[name]) return { name, ...clone(RAGAS[name]) };
    const sw = SCALES[name] || SCALES.Bilawal, k = sw.length;
    return { name, thaat: '(not filled in for this mockup)', prahar: '(not filled in)', prah: 5, sw: [...sw], vadi: sw[Math.floor(k / 2)], samvadi: sw[k - 1] === 0 ? sw[1] : sw[k - 2 >= 0 ? 1 : 0], strong: [], weak: [], nyas: [sw[Math.floor(k / 2)]], jati: k === 5 ? 'audav · audav (5 up, 5 down)' : k === 6 ? 'shadav · shadav' : 'sampurna · sampurna', aroha: [...sw, 12], avaroha: [12, ...[...sw].reverse()], pakad: [...sw.slice(0, 4)], shruti: {}, orn: [], andolan: [], rel: [], rasa: '(not filled in)', thin: true };
  }
  function load(def) {
    base = clone(def); cur = clone(def); sel = null; playing = -1;
    $('#rPick').value = SCALES[def.name] ? def.name : $('#rPick').value;
    build(); renderPanels();
  }
  function open(node) {
    fromNode = node;
    resize();
    load(node.def ? clone(node.def) : defFor(node.raga || node.title));
    $('#rLayers').querySelectorAll('input').forEach((i) => i.checked = layers.has(i.dataset.l));
  }

  const angle = (c) => c / 1200 * Math.PI * 2;
  const cents = (s) => PURE[s] + (cur.shruti[s] || 0);
  function pos(n, r = R, extraC = 0) {
    const s = pc(n), o = Math.floor(n / 12), c = cents(s) + extraC, tot = o * 1200 + c, a = angle(c);
    return new THREE.Vector3(Math.sin(a) * r, tot / 1200 * H, -Math.cos(a) * r);
  }
  const posET = (s) => { const a = angle(s * 100); return new THREE.Vector3(Math.sin(a) * R, s * 100 / 1200 * H, -Math.cos(a) * R); };
  const weight = (s) => !layers.has('weight') ? .5 : s === cur.vadi ? 1 : s === cur.samvadi ? .8 : cur.strong.includes(s) ? .62 : cur.weak.includes(s) ? .28 : .45;

  function tube(pts, col, rad, op = .9) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(40, pts.length * 14), rad, 8, false), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .35, transparent: true, opacity: op }));
    group.add(m); return { m, curve };
  }
  function pathPts(seq, r, lift) {
    const out = [];
    seq.forEach((n, i) => {
      const p = pos(n, r); p.y += lift; out.push(p);
      if (i < seq.length - 1) { // follow the circle between swaras so the path reads as a spiral
        const q = pos(seq[i + 1], r); q.y += lift;
        const a0 = Math.atan2(p.x, -p.z), a1 = Math.atan2(q.x, -q.z);
        let da = a1 - a0; if (da > Math.PI) da -= Math.PI * 2; if (da < -Math.PI) da += Math.PI * 2;
        for (let k = 1; k < 3; k++) { const t = k / 3, a = a0 + da * t; out.push(new THREE.Vector3(Math.sin(a) * r, p.y + (q.y - p.y) * t, -Math.cos(a) * r)); }
      }
    });
    return out;
  }

  function build() {
    group.clear(); clickables = []; bodies = {}; anim = []; labels = [];
    // helix guide and centre axis
    const hp = []; for (let c = -700; c <= 1700; c += 20) { const a = angle(c); hp.push(new THREE.Vector3(Math.sin(a) * R, c / 1200 * H, -Math.cos(a) * R)); }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(hp), new THREE.LineBasicMaterial({ color: '#2b3550' })));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -8, 0), new THREE.Vector3(0, 20, 0)]), new THREE.LineBasicMaterial({ color: '#1f2738' })));
    // bodies in three saptaks
    for (const o of [-1, 0, 1]) for (const s of cur.sw) {
      const n = o * 12 + s; if (n < -7 || n > 16) continue;
      const w = weight(s), rad = (.42 + w * 1.05) * (o === 0 ? 1 : .62);
      const col = s === 0 ? new THREE.Color('#ffffff') : new THREE.Color('#8a6a2a').lerp(new THREE.Color('#ffd27a'), w);
      const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 24, 16), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: sel === s && o === 0 ? .9 : .25, transparent: true, opacity: o === 0 ? 1 : .75 }));
      m.position.copy(pos(n)); m.userData = { s, o, n }; group.add(m); bodies[n] = m;
      if (o === 0) { clickables.push(m); labels.push({ p: m.position, t: swaraName(s), r: rad }); }
      if (n === 12) labels.push({ p: m.position, t: swaraName(12), r: rad });
      if (layers.has('orn') && cur.andolan.includes(s)) anim.push({ type: 'sway', m, n });
    }
    if (sel !== null && !cur.sw.includes(sel)) { /* selected hole */ }
    // varjit holes (and every empty place stays clickable for the lab)
    for (let s = 0; s < 12; s++) if (!cur.sw.includes(s)) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(.7, .12, 8, 24), new THREE.MeshBasicMaterial({ color: sel === s ? '#f0b54a' : '#59627a', transparent: true, opacity: layers.has('varjit') || sel === s ? .9 : .18 }));
      m.position.copy(posET(s)); m.lookAt(0, m.position.y, 0); m.userData = { s, hole: true }; group.add(m); clickables.push(m);
      if (layers.has('varjit') || sel === s) labels.push({ p: m.position, t: swaraName(s), r: .8, dim: true });
    }
    if (layers.has('aroha')) { const t = tube(pathPts(cur.aroha, R + 1.9, .3), '#f5873a', .16); arrow(t.curve, '#f5873a'); }
    if (layers.has('avaroha')) { const t = tube(pathPts(cur.avaroha, R - 1.9, -.3), '#5b8def', .16); arrow(t.curve, '#5b8def'); }
    if (layers.has('pakad') && cur.pakad.length > 1) {
      const pts = pathPts(cur.pakad, R + .2, 0).map((p, i, a) => { p.y += 1.1 + Math.sin(i / (a.length - 1) * Math.PI) * 1.4; return p; });
      tube(pts, '#ffe08a', .22, 1);
    }
    if (layers.has('nyas')) for (const s of cur.nyas) if (cur.sw.includes(s)) {
      const p = pos(s);
      [1.6, 2.5, 3.4].forEach((r, i) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, .05, 6, 48), new THREE.MeshBasicMaterial({ color: '#7fd7ff', transparent: true, opacity: .55 - i * .17 })); m.rotation.x = Math.PI / 2; m.position.set(p.x, p.y - 1.6 - i * .45, p.z); group.add(m); });
    }
    if (layers.has('shruti')) for (const s of cur.sw) {
      const gap = cents(s) - s * 100; if (Math.abs(gap) < 3) continue;
      const g = posET(s), m = new THREE.Mesh(new THREE.SphereGeometry(.45, 12, 8), new THREE.MeshBasicMaterial({ color: '#9aa3b6', wireframe: true }));
      m.position.copy(g); group.add(m);
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([g, pos(s)]), new THREE.LineBasicMaterial({ color: '#9aa3b6' })));
      labels.push({ p: g, t: (gap > 0 ? '+' : '') + Math.round(gap) + '¢', r: -1.2, dim: true });
    }
    if (layers.has('orn')) for (const o of cur.orn) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(o.t === 'kan' ? .3 : .38, 10, 8), new THREE.MeshBasicMaterial({ color: o.t === 'kan' ? '#3fd0c9' : '#e86a92' }));
      group.add(m); anim.push({ type: o.t, m, a: o.a, b: o.b });
    }
    if (layers.has('register')) {
      let sw = 0, sy = 0; for (const s of cur.sw) { const w = weight(s); sw += w; sy += w * pos(s).y; }
      const y = sy / sw, m = new THREE.Mesh(new THREE.RingGeometry(1, R * .55, 48), new THREE.MeshBasicMaterial({ color: '#f0b54a', transparent: true, opacity: .2, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = y; group.add(m); cur._massC = y / H * 1200;
    }
    const prah = cur.prah || 5, pa = (prah - 1) / 8 * Math.PI * 2;
    light.position.set(Math.sin(pa) * 60, 30, Math.cos(pa) * 60);
    const pc8 = ['#ffb26b', '#fff1d6', '#ffffff', '#ffe2b8', '#f08aa0', '#8fa6ff', '#7088e0', '#a08cff'][prah - 1];
    light.color.set(layers.has('prahar') ? pc8 : '#ffffff');
    if (layers.has('prahar')) { const sun = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), new THREE.MeshBasicMaterial({ color: pc8 })); sun.position.copy(light.position).multiplyScalar(.5); group.add(sun); labels.push({ p: sun.position, t: cur.prahar.split('(')[0].trim(), r: 2, dim: true }); }
    if (layers.has('rel')) for (const rl of cur.rel) for (const s of rl.extra) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(.7, 12, 8), new THREE.MeshBasicMaterial({ color: '#3fd0c9', wireframe: true, transparent: true, opacity: .8 }));
      m.position.copy(posET(s)).multiplyScalar(1.12); group.add(m); labels.push({ p: m.position, t: rl.name + ': ' + swaraName(s), r: 1.2, dim: true });
    }
    if (layers.has('you')) {
      const seq = [...cur.aroha.slice(0, 4), ...cur.pakad, ...cur.avaroha.slice(-4)], pts = [];
      let k = 3; const rnd = () => { k = (k * 9301 + 49297) % 233280; return k / 233280 - .5; };
      seq.forEach((n) => { const p = pos(n, R + .7); p.x += rnd() * .9; p.y += rnd() * .9; p.z += rnd() * .9; pts.push(p); });
      const c = new THREE.CatmullRomCurve3(pts); group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(300)), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: .55 })));
    }
  }
  function arrow(curve, col) {
    const p = curve.getPoint(1), t = curve.getTangent(1);
    const m = new THREE.Mesh(new THREE.ConeGeometry(.45, 1.2, 12), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: .4 }));
    m.position.copy(p); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t.normalize()); group.add(m);
  }

  // ---------- panels ----------
  function nearest() {
    const set = new Set(cur.sw);
    return Object.entries(SCALES).map(([k, sw]) => { const b = new Set(sw); const inter = [...set].filter((x) => b.has(x)).length; return [k, inter / new Set([...set, ...b]).size]; }).sort((a, b) => b[1] - a[1]).slice(0, 3);
  }
  function changed() { return JSON.stringify({ ...cur, _massC: 0 }) !== JSON.stringify({ ...base, _massC: 0 }); }
  function renderPanels() {
    $('#rName').textContent = cur.name + (changed() ? ' (changed)' : '');
    $('#rMeta').innerHTML = `${esc(cur.thaat)} thaat · ${esc(cur.jati)}<br>${esc(cur.prahar)}`;
    $('#near').innerHTML = nearest().map(([k, v]) => `<div><span>${k}</span><span>${Math.round(v * 100)}%</span></div>`).join('');
    const shr = cur.sw.map((s) => [s, Math.round(cents(s) - s * 100)]).filter(([, g]) => Math.abs(g) >= 3).map(([s, g]) => `${swaraName(s)} ${g > 0 ? '+' : ''}${g}¢`).join(', ');
    const reg = cur._massC !== undefined && layers.has('register') ? (cur._massC < 600 ? 'Its weight sits in the purvang (Sa to Ma).' : 'Its weight sits in the uttarang (Pa to Sȧ).') : '';
    $('#rInfo').innerHTML = `<h2>About it</h2><p>Rasa: ${esc(cur.rasa)}. Raga-rasa pairings are a present-day reading, not from the Natyashastra.</p>
      <p>Pure places against the fret: ${shr || 'all within 3¢'}</p>${reg ? `<p>${reg}</p>` : ''}
      ${cur.rel.map((r) => `<p><b>${esc(r.name)}</b>: ${esc(r.says)}</p>`).join('')}
      ${cur.thin ? '<p style="color:var(--dim)">Only the swaras are filled in for this raga in the mockup. Yaman and Bhairav are complete.</p>' : ''}`;
    renderLab();
  }
  function renderLab() {
    const lab = $('#lab');
    if (sel === null) { lab.innerHTML = '<p style="color:var(--dim);margin:4px 0">Click any swara, or any empty place on the circle, to change it.</p>'; return; }
    const s = sel, inR = cur.sw.includes(s);
    lab.innerHTML = `<div style="font-size:16px;font-weight:600;margin:2px 0 6px">${swaraName(s)} <span style="color:var(--dim);font-weight:400;font-size:13px">${inR ? 'in the raga' : 'left out'}</span></div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
       ${s === 0 ? '' : `<button data-a="toggle">${inR ? 'Leave it out' : 'Bring it in'}</button>`}
       ${inR ? `<button data-a="vadi"${cur.vadi === s ? ' class="on"' : ''}>vadi</button><button data-a="samvadi"${cur.samvadi === s ? ' class="on"' : ''}>samvadi</button><button data-a="nyas"${cur.nyas.includes(s) ? ' class="on"' : ''}>nyas</button><button data-a="andolan"${cur.andolan.includes(s) ? ' class="on"' : ''}>andolan</button>` : ''}
      </div>
      ${inR && s !== 0 ? `<label style="display:block;margin-top:8px;font-size:13.5px">shruti: <b id="shV">${cur.shruti[s] || 0}¢</b> from its pure place<input type="range" id="sh" min="-50" max="50" value="${cur.shruti[s] || 0}" style="width:100%"></label>` : ''}`;
    lab.onclick = (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      if (a === 'toggle') {
        if (inR) { cur.sw = cur.sw.filter((x) => x !== s); if (cur.vadi === s) cur.vadi = cur.sw[1]; if (cur.samvadi === s) cur.samvadi = cur.sw[cur.sw.length - 1]; }
        else cur.sw = [...cur.sw, s].sort((a, b) => a - b);
        cur.aroha = [...cur.sw, 12]; cur.avaroha = [12, ...[...cur.sw].reverse()];
        cur.pakad = cur.pakad.filter((n) => cur.sw.includes(pc(n)));
        cur.nyas = cur.nyas.filter((x) => cur.sw.includes(x)); cur.strong = cur.strong.filter((x) => cur.sw.includes(x));
      }
      if (a === 'vadi') cur.vadi = s;
      if (a === 'samvadi') cur.samvadi = s;
      if (a === 'nyas') cur.nyas = cur.nyas.includes(s) ? cur.nyas.filter((x) => x !== s) : [...cur.nyas, s];
      if (a === 'andolan') { cur.andolan = cur.andolan.includes(s) ? cur.andolan.filter((x) => x !== s) : [...cur.andolan, s]; layers.add('orn'); $('#rLayers').querySelector('[data-l=orn]').checked = true; }
      build(); renderPanels();
    };
    const sh = $('#sh'); if (sh) sh.oninput = () => { cur.shruti[s] = +sh.value; $('#shV').textContent = sh.value + '¢'; build(); $('#rName').textContent = cur.name + ' (changed)'; };
  }
  $('#rSave').onclick = () => {
    const name = 'My ' + base.name + (changed() ? ' variant' : '');
    stopAudio(); onClose(); onSave({ ...clone(cur), name }, fromNode);
  };

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
    const r = canvas.getBoundingClientRect();
    mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const h = ray.intersectObjects(clickables)[0];
    sel = h ? h.object.userData.s : null; build(); renderPanels(); down = null;
  });

  // ---------- sound (only on press) ----------
  let ac, master, drone, timers = [];
  const freq = (n) => SA * 2 ** ((Math.floor(n / 12) * 1200 + cents(pc(n))) / 1200);
  function pluck(f, t0, dur, g, type = 'triangle') {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), v = ac.createGain(), lp = ac.createBiquadFilter();
    o.type = type; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
    lp.type = 'lowpass'; lp.frequency.value = 2400;
    v.gain.setValueAtTime(0, t0); v.gain.linearRampToValueAtTime(g, t0 + .015); v.gain.exponentialRampToValueAtTime(.0005, t0 + dur);
    o.connect(lp); o2.connect(lp); lp.connect(v); v.connect(master); o.start(t0); o2.start(t0); o.stop(t0 + dur + .05); o2.stop(t0 + dur + .05);
  }
  function startDrone() {
    const cycle = () => { const t = ac.currentTime + .05; [-5, 0, 0, -12].forEach((n, i) => pluck(SA * 2 ** ((Math.floor(n / 12) * 1200 + PURE[pc(n)]) / 1200), t + i * .6, 2.6, .045, 'sawtooth')); };
    cycle(); drone = setInterval(cycle, 2400);
  }
  function stopAudio() { clearInterval(drone); drone = null; timers.forEach(clearTimeout); timers = []; playing = -1; if (master) { master.gain.setTargetAtTime(0, ac.currentTime, .05); } }
  function play(seq) {
    try { ac ||= new AudioContext(); } catch { return; }
    stopAudio(); ac.resume();
    master = ac.createGain(); master.gain.value = .9; master.connect(ac.destination);
    startDrone();
    const t0 = ac.currentTime + .5;
    seq.forEach((n, i) => { pluck(freq(n), t0 + i * .55, .9, .22); timers.push(setTimeout(() => { playing = n; }, (.5 + i * .55) * 1000)); });
    timers.push(setTimeout(() => { playing = -1; }, (.5 + seq.length * .55 + .4) * 1000));
    timers.push(setTimeout(stopAudio, (.5 + seq.length * .55 + 2.5) * 1000));
  }
  $('#pA').onclick = () => play(cur.aroha); $('#pV').onclick = () => play(cur.avaroha); $('#pP').onclick = () => play(cur.pakad); $('#pS').onclick = stopAudio;

  // ---------- loop ----------
  const clock = { t0: performance.now() };
  function resize() { const r = st.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }
  new ResizeObserver(resize).observe(st);
  const v3 = new THREE.Vector3();
  function tick() {
    const t = (performance.now() - clock.t0) / 1000;
    controls.update();
    for (const a of anim) {
      if (a.type === 'sway') a.m.position.copy(pos(a.n, R, Math.sin(t * 1.3) * 22));
      if (a.type === 'meend') { const k = (t * .35) % 1, e = k < .7 ? k / .7 : 1; const n = a.a + (a.b - a.a) * e; const s0 = pos(a.a), s1 = pos(a.b); a.m.position.copy(s0.lerp(s1, e)); a.m.position.y += Math.sin(e * Math.PI) * 1.2; void n; }
      if (a.type === 'kan') { const k = (t * .6) % 1, e = k < .2 ? k / .2 : k < .4 ? 1 - (k - .2) / .2 : 0; a.m.position.copy(pos(a.a).lerp(pos(a.b), e * .85)); }
    }
    for (const [n, m] of Object.entries(bodies)) m.scale.setScalar(+n === playing ? 1.5 : 1);
    renderer.render(scene, camera);
    const r = canvas.getBoundingClientRect();
    labelsEl.innerHTML = labels.map((l) => { v3.copy(l.p); v3.y += l.r + .9; v3.project(camera); if (v3.z > 1) return ''; return `<div class="lab ${l.dim ? '' : 'sw'}" style="left:${(v3.x + 1) / 2 * r.width}px;top:${(1 - v3.y) / 2 * r.height}px">${esc(l.t)}</div>`; }).join('');
  }
  return { open, tick };
}
