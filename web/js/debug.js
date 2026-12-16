// Debug panel (Ctrl+Shift+D): what the page and the engine are doing right now,
// so a slow or broken part can be found without guessing. Also sends every page
// error to the laptop's log file (data/logs/app.log), once per kind of error.
import { onError, stats } from './bus.js';
import { timings } from './map/store.js';

export function initDebug({ map, data }) {
  const box = document.createElement('pre');
  box.id = 'km-debug'; box.className = 'hidden'; box.setAttribute('aria-live', 'off');
  document.body.appendChild(box);
  // for poking at things from the browser console (F12): ma.map, ma.data, ma.timings
  window.ma = { map, data, stats, timings };
  let timer = null, lastFrames = stats.frames, lastAt = performance.now();
  const errors = [];
  onError((msg) => {
    errors.push(msg.split('\n')[0]); if (errors.length > 8) errors.shift();
    fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: msg, where: location.pathname }) }).catch(() => {});
  });
  async function draw() {
    const now = performance.now(), fps = (stats.frames - lastFrames) / ((now - lastAt) / 1000);
    lastFrames = stats.frames; lastAt = now;
    let server = null;
    try { server = await (await fetch('/api/debug')).json(); } catch { /* the engine may be restarting */ }
    const ms = (x) => `${x.toFixed(1)} ms`;
    const page = timings.slice(-6).map((t) => `  ${t.ok ? '' : '✗ '}${t.path}  ${ms(t.ms)}`).join('\n');
    const slow = (server?.timings.calls || []).slice(0, 6).map((c) => `  ${c.call}  avg ${c.avg_ms} · max ${c.max_ms} ms · ${c.n}×${c.errors ? ' · ' + c.errors + ' errors' : ''}`).join('\n');
    box.textContent = [
      'DEBUG  (Ctrl+Shift+D to hide)',
      `live frames      ${fps.toFixed(0)} /s`,
      server ? `engine           ${server.engine.listening ? 'listening' : 'stopped'} · ${server.engine.health || 'ok'} · dropped ${server.engine.dropped} · errors ${server.engine.errors}` : 'engine           not reachable',
      `map              ${map.isOpen() ? 'open' : 'closed'} · ${data.nodes.length} nodes · ${data.links.length} links · saving ${data.pending}`,
      `map drawing      ${ms(map.stats.frameMs)} per frame · ${map.stats.drawn} frames drawn · physics ${map.physics.settled ? 'settled' : 'moving'} (${map.stats.physicsSteps} steps)`,
      'page → server (latest)', page || '  none yet',
      'server, slowest calls', slow || '  none yet',
      'page errors', errors.length ? errors.map((e) => '  ' + e).join('\n') : '  none',
      server ? `log file         ${server.log}` : '',
    ].join('\n');
  }
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd')) return;
    e.preventDefault();
    box.classList.toggle('hidden');
    clearInterval(timer);
    if (!box.classList.contains('hidden')) { draw(); timer = setInterval(draw, 1000); }
  }, true);
}
