import { Follower } from './spring.js';
// Guitar tuner: uses the engine's pitch of your playing. Pick a string or let
// it find the nearest one; the needle shows cents sharp or flat.
import { subscribe } from './bus.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const TUNINGS = {
  'Standard (E A D G B E)': ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  'Drop D (D A D G B E)': ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'],
  'Half step down (Eb)': ['D#2', 'G#2', 'C#3', 'F#3', 'A#3', 'D#4'],
  'Whole step down (D)': ['D2', 'G2', 'C3', 'F3', 'A3', 'D4'],
  'DADGAD': ['D2', 'A2', 'D3', 'G3', 'A3', 'D4'],
  'Open D (D A D F# A D)': ['D2', 'A2', 'D3', 'F#3', 'A3', 'D4'],
  'Open G (D G D G B D)': ['D2', 'G2', 'D3', 'G3', 'B3', 'D4'],
  'Open C (C G C G C E)': ['C2', 'G2', 'C3', 'G3', 'C4', 'E4'],
  'Drop C (C G C F A D)': ['C2', 'G2', 'C3', 'F3', 'A3', 'D4'],
};

export function midiOf(name) {
  const m = /^([A-G]#?)(-?\d)$/.exec(name);
  return NAMES.indexOf(m[1]) + 12 * (Number(m[2]) + 1);
}
export const hzOf = (midi, a4 = 440) => a4 * Math.pow(2, (midi - 69) / 12);

// cents of f from a target, folding octave slips of the pitch tracker
export function centsTo(f, target) {
  let c = 1200 * Math.log2(f / target);
  while (c > 600) c -= 1200;
  while (c < -600) c += 1200;
  return c;
}

export function nearestString(f, strings, a4 = 440) {
  let best = 0, bestAbs = Infinity;
  strings.forEach((s, i) => {
    const c = Math.abs(1200 * Math.log2(f / hzOf(midiOf(s), a4)));
    if (c < bestAbs) { bestAbs = c; best = i; }
  });
  return best;
}

export class Tuner {
  constructor(root) {
    this.root = root;
    this.tuning = localStorage.getItem('tuner.tuning') || Object.keys(TUNINGS)[0];
    if (!TUNINGS[this.tuning]) this.tuning = Object.keys(TUNINGS)[0];
    this.a4 = Number(localStorage.getItem('tuner.a4')) || 440;
    this.pinned = -1;
    this.recent = [];
    this.lastHeard = 0;
    root.innerHTML = `
      <div class="tn-row"><select class="tn-tuning"></select>
        <label title="reference pitch">A4 <input class="tn-a4" type="number" min="415" max="466" step="1"> Hz</label></div>
      <div class="tn-strings"></div>
      <div class="tn-note">–</div>
      <div class="tn-meter"><div class="tn-zone"></div><div class="tn-needle"></div>
        <div class="tn-scale"><span>-50</span><span>-25</span><span>0</span><span>+25</span><span>+50</span></div></div>
      <div class="tn-read muted">play one string at a time</div>`;
    const sel = root.querySelector('.tn-tuning');
    for (const k of Object.keys(TUNINGS)) sel.add(new Option(k, k));
    sel.value = this.tuning;
    sel.onchange = () => { this.tuning = sel.value; localStorage.setItem('tuner.tuning', this.tuning); this.pinned = -1; this.drawStrings(); };
    const a4 = root.querySelector('.tn-a4');
    a4.value = this.a4;
    a4.onchange = () => { const v = Number(a4.value); if (v >= 415 && v <= 466) { this.a4 = v; localStorage.setItem('tuner.a4', v); } };
    this.drawStrings();
    subscribe((f) => this.onFrame(f));
    setInterval(() => { if (performance.now() - this.lastHeard > 1500) this.idle(); }, 500);
  }

  get strings() { return TUNINGS[this.tuning]; }

  drawStrings() {
    const box = this.root.querySelector('.tn-strings');
    box.innerHTML = '';
    this.strings.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'btn small' + (i === this.pinned ? ' on' : '');
      b.textContent = `${6 - i}  ${s.replace(/\d/, '')}`;
      b.title = this.pinned === i ? 'click again for automatic' : `tune string ${6 - i} only`;
      b.onclick = () => { this.pinned = this.pinned === i ? -1 : i; this.drawStrings(); };
      box.appendChild(b);
    });
  }

  onFrame(f) {
    if (f.src !== 'you' || !(f.f0 > 0) || f.conf < 0.8 || f.f0 < 55 || f.f0 > 1400) return;
    this.recent.push(f.f0);
    if (this.recent.length > 7) this.recent.shift();
    if (this.recent.length < 3) return;
    const hz = [...this.recent].sort((a, b) => a - b)[this.recent.length >> 1];
    const i = this.pinned >= 0 ? this.pinned : nearestString(hz, this.strings, this.a4);
    const target = hzOf(midiOf(this.strings[i]), this.a4);
    const c = centsTo(hz, target);
    this.lastHeard = performance.now();
    this.show(i, c, hz, target);
  }

  show(i, c, hz, target) {
    const r = this.root;
    const ok = Math.abs(c) <= 3;
    r.querySelector('.tn-note').textContent = this.strings[i].replace(/\d/, '');
    r.querySelector('.tn-note').className = 'tn-note' + (ok ? ' ok' : '');
    const x = Math.max(-50, Math.min(50, c));
    const needle = r.querySelector('.tn-needle');
    (this.needleF ||= new Follower(v => { const n = r.querySelector('.tn-needle'); if (n) n.style.left = `calc(${50 + v}% - 1px)`; }, { k: 300, c: 26, eps: 0.05 })).set(x);
    needle.className = 'tn-needle' + (ok ? ' ok' : '');
    const word = ok ? 'in tune' : c < 0 ? 'tighten (flat)' : 'loosen (sharp)';
    r.querySelector('.tn-read').textContent = `string ${6 - i} · ${hz.toFixed(1)} Hz, target ${target.toFixed(1)} · ${c > 0 ? '+' : ''}${c.toFixed(0)}¢ · ${word}`;
    r.querySelectorAll('.tn-strings button').forEach((b, k) => b.classList.toggle('heard', k === i));
  }

  idle() {
    this.recent = [];
    this.root.querySelector('.tn-needle').className = 'tn-needle idle';
  }
}
