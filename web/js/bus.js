// One stream of frames for all views. Each frame:
// { src: 'you' | 'song', t, rms, f0, conf, centroid, spec: Uint8Array, ot: [[k, db, cents]], onset }
const subs = new Set();
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function emit(frame) { subs.forEach(fn => fn(frame)); }

export const meta = { bands: 320, centers: null, dbRange: [-100, -10], hop: 1024 };

export async function loadBands(sr) {
  const r = await fetch(`/api/bands?sr=${sr}`);
  meta.centers = (await r.json()).centers;
}

let ws = null;
export function connectLive(onState) {
  if (ws && ws.readyState <= 1) return;
  ws = new WebSocket(`ws://${location.host}/ws/live`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => onState && onState('open');
  ws.onclose = () => { onState && onState('closed'); setTimeout(() => connectLive(onState), 1500); };
  ws.onmessage = ev => {
    const buf = ev.data;
    const dv = new DataView(buf);
    const n = dv.getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    head.spec = new Uint8Array(buf, 4 + n);
    emit(head);
  };
}
