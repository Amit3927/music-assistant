// One entry point for the knowledge map: the map screen, the ◆ Map capture card
// that works on every screen, and the keys for both.
import { MapData } from './store.js';
import { KnowledgeMap } from './view.js';
import { Capture } from './capture.js';
import { POP_HTML } from './markup.js';
import { initDebug } from '../debug.js';

export function initKnowledge({ songPanel } = {}) {
  const data = new MapData();
  const mapRoot = document.createElement('section');
  mapRoot.id = 'kmap'; mapRoot.className = 'km hidden';
  document.body.appendChild(mapRoot);
  const capRoot = document.createElement('div');
  capRoot.className = 'km';
  document.body.appendChild(capRoot);

  let capture = null;
  const map = new KnowledgeMap(mapRoot, data, { onCapture: () => capture.open() });
  mapRoot.insertAdjacentHTML('beforeend', POP_HTML);
  capture = new Capture(capRoot, data, { map, songPanel });

  // keys: the map's own keys win while it is open; M opens the capture card anywhere
  window.addEventListener('keydown', (e) => {
    if (capture.isOpen()) return;
    if (map.isOpen()) {
      if (map.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() !== 'm' && !e.target.closest?.('input,select,textarea')) { e.stopImmediatePropagation(); }
    }
    const typing = e.target.closest?.('input,select,textarea') || document.body.classList.contains('fb-mode');
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); e.stopImmediatePropagation(); capture.open(); }
  }, true);

  initDebug({ map, data });
  return { map, capture, data };
}
