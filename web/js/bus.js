// One stream of frames for all views. Each frame:
// { src: 'you' | 'song', t, rms, f0, conf, centroid, spec: Uint8Array, ot: [[k, db, cents]], onset }
const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
// one broken view must never stop the others, or the next frame
export function emit(frame) {
  for (const fn of subs) { try { fn(frame); } catch (e) { reportError(e); } }
}

// errors are shown once each, so a problem is visible instead of a silent freeze
const errSubs = new Set();
const seenErr = new Set();
export function onError(fn) { errSubs.add(fn); }
export function reportError(e) {
  const msg = (e && (e.stack || e.message)) || String(e);
  const key = msg.split('\n').slice(0, 2).join('|');
  if (seenErr.has(key)) return;
  seenErr.add(key);
  console.error(e);
  errSubs.forEach(fn => fn(msg));
}
if (typeof window !== 'undefined') {
  window.addEventListener('error', ev => reportError(ev.error || ev.message));
  window.addEventListener('unhandledrejection', ev => reportError(ev.reason));
}

// run a view's draw function every animation frame, and keep going even if it throws
// el (optional): skip drawing while el is hidden, e.g. its screen was taken off the dashboard
export function animate(fn, el) {
  const loop = () => { try { if (!el || el.offsetParent !== null) fn(); } catch (e) { reportError(e); } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}

export const stats = { frames: 0, lastAt: 0 };

export const meta = { bands: 320, centers: null, dbRange: [-100, -10], hop: 1024 };

export async function loadBands(sr) {
  const r = await fetch(`/api/bands?sr=${sr}`);
  meta.centers = (await r.json()).centers;
}

let ws = null;
export function connectLive(onState) {
  if (ws && ws.readyState <= 1) return;
  const sock = ws = new WebSocket(`ws://${location.host}/ws/live`);
  sock.binaryType = 'arraybuffer';
  sock.onopen = () => onState && onState('open');
  sock.onclose = () => { if (ws !== sock) return; onState && onState('closed'); setTimeout(() => connectLive(onState), 1500); };
  sock.onmessage = ev => {
    try {
      const buf = ev.data;
      const dv = new DataView(buf);
      const n = dv.getUint32(0, true);
      const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
      head.spec = new Uint8Array(buf, 4 + n);
      stats.frames++; stats.lastAt = performance.now();
      emit(head);
    } catch (e) { reportError(e); }
  };
}

// if the connection goes quiet while the engine is still hearing audio, reconnect
export function reconnectLive(onState) {
  if (ws) { const old = ws; ws = null; try { old.close(); } catch { } }
  connectLive(onState);
}
