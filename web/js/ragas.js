// Raga chooser: every raga grouped by its thaat (parent scale), thaats in a
// chain where each step changes one or two notes, and a "fits your playing"
// row from the last minute. Each card shows the raga's playground (allowed
// notes) and restrictions (notes outside it) on one 12-note strip.
import { subscribe } from './bus.js';
import { RAGAS, state, label, centsFromSa, nearest, closestRagas } from './music.js';

// Thaats in Bhatkhande's system, ordered so neighbours differ by few notes.
export const THAATS = [
  { name: 'Kalyan', notes: [0, 2, 4, 6, 7, 9, 11], mood: 'bright, evening' },
  { name: 'Bilawal', notes: [0, 2, 4, 5, 7, 9, 11], mood: 'plain, morning' },
  { name: 'Khamaj', notes: [0, 2, 4, 5, 7, 9, 10], mood: 'light, romantic, night' },
  { name: 'Kafi', notes: [0, 2, 3, 5, 7, 9, 10], mood: 'folk, playful, night' },
  { name: 'Asavari', notes: [0, 2, 3, 5, 7, 8, 10], mood: 'serious, late morning' },
  { name: 'Bhairavi', notes: [0, 1, 3, 5, 7, 8, 10], mood: 'devotional, any time' },
  { name: 'Todi', notes: [0, 1, 3, 6, 7, 8, 11], mood: 'tense, late morning' },
  { name: 'Purvi', notes: [0, 1, 4, 6, 7, 8, 11], mood: 'dusky, sunset' },
  { name: 'Marwa', notes: [0, 1, 4, 6, 7, 9, 11], mood: 'restless, sunset' },
  { name: 'Bhairav', notes: [0, 1, 4, 5, 7, 8, 11], mood: 'solemn, dawn' },
];

// aroha / avaroha in plain swaras (komal lower case, Ma' tivra, . = lower octave, ' = upper)
export const RAGA_INFO = {
  'Yaman': { thaat: 'Kalyan', aroha: "N. R G Ma' D N S'", avaroha: "S' N D P Ma' G R S", vadi: 'Ga', samvadi: 'Ni', time: 'evening' },
  'Bhupali': { thaat: 'Kalyan', aroha: "S R G P D S'", avaroha: "S' D P G R S", vadi: 'Ga', samvadi: 'Dha', time: 'evening', note: 'no Ma, no Ni' },
  'Bilawal': { thaat: 'Bilawal', aroha: "S R G M P D N S'", avaroha: "S' N D P M G R S", vadi: 'Dha', samvadi: 'Ga', time: 'morning' },
  'Durga': { thaat: 'Bilawal', aroha: "S R M P D S'", avaroha: "S' D P M R S", vadi: 'Ma', samvadi: 'Sa', time: 'night', note: 'no Ga, no Ni' },
  'Hamsadhwani': { thaat: 'Bilawal', aroha: "S R G P N S'", avaroha: "S' N P G R S", vadi: 'Sa', samvadi: 'Pa', time: 'night', note: 'from the Carnatic tradition' },
  'Khamaj': { thaat: 'Khamaj', aroha: "S G M P D N S'", avaroha: "S' n D P M G R S", vadi: 'Ga', samvadi: 'Ni', time: 'night', note: 'Ni rises, ni falls' },
  'Desh': { thaat: 'Khamaj', aroha: "S R M P N S'", avaroha: "S' n D P M G R S", vadi: 'Re', samvadi: 'Pa', time: 'night, monsoon' },
  'Jog': { thaat: 'Khamaj', aroha: "S G M P n S'", avaroha: "S' n P M G M g S", vadi: 'Sa', samvadi: 'Ma', time: 'night', note: 'both Ga; komal ga only falling' },
  'Kafi': { thaat: 'Kafi', aroha: "S R g M P D n S'", avaroha: "S' n D P M g R S", vadi: 'Pa', samvadi: 'Sa', time: 'night' },
  'Bhimpalasi': { thaat: 'Kafi', aroha: "n. S g M P n S'", avaroha: "S' n D P M g R S", vadi: 'Ma', samvadi: 'Sa', time: 'afternoon', note: 'Re and Dha skipped going up' },
  'Bageshree': { thaat: 'Kafi', aroha: "S g M D n S'", avaroha: "S' n D M g R S", vadi: 'Ma', samvadi: 'Sa', time: 'midnight', note: 'Pa used lightly' },
  'Shivranjani': { thaat: 'Kafi', aroha: "S R g P D S'", avaroha: "S' D P g R S", time: 'night', note: 'five notes, no Ma, no Ni' },
  'Asavari': { thaat: 'Asavari', aroha: "S R M P d S'", avaroha: "S' n d P M g R S", vadi: 'dha', samvadi: 'ga', time: 'late morning' },
  'Darbari': { thaat: 'Asavari', aroha: "S R g M P d n S'", avaroha: "S' d n P M P g M R S", vadi: 'Re', samvadi: 'Pa', time: 'late night', note: 'slow, heavy ga and dha with andolan (slow sway)' },
  'Bhairavi': { thaat: 'Bhairavi', aroha: "S r g M P d n S'", avaroha: "S' n d P M g r S", vadi: 'Ma', samvadi: 'Sa', time: 'morning, often the last piece' },
  'Malkauns': { thaat: 'Bhairavi', aroha: "n. S g M d n S'", avaroha: "S' n d M g S", vadi: 'Ma', samvadi: 'Sa', time: 'late night', note: 'five notes, no Re, no Pa' },
  'Todi': { thaat: 'Todi', aroha: "S r g Ma' d N S'", avaroha: "S' N d P Ma' g r S", vadi: 'dha', samvadi: 'ga', time: 'late morning', note: 'Pa used sparingly' },
  'Purvi': { thaat: 'Purvi', aroha: "N. r G Ma' P d N S'", avaroha: "S' N d P Ma' G r S", vadi: 'Ga', samvadi: 'Ni', time: 'sunset', note: 'shuddha Ma also touched' },
  'Marwa': { thaat: 'Marwa', aroha: "N. r G Ma' D N S'", avaroha: "S' N D Ma' G r S", vadi: 're', samvadi: 'Dha', time: 'sunset', note: 'no Pa; Sa held back' },
  'Bhairav': { thaat: 'Bhairav', aroha: "S r G M P d N S'", avaroha: "S' N d P M G r S", vadi: 'dha', samvadi: 're', time: 'dawn', note: 're and dha with andolan' },
  'Ahir Bhairav': { thaat: 'Bhairav', aroha: "S r G M P D n S'", avaroha: "S' n D P M G r S", vadi: 'Ma', samvadi: 'Sa', time: 'early morning', note: 'Bhairav below, Kafi above' },
  'Charukeshi': { thaat: null, aroha: "S R G M P d n S'", avaroha: "S' n d P M G R S", time: 'any', note: 'from the Carnatic tradition' },
  'Kirwani': { thaat: null, aroha: "S R g M P d N S'", avaroha: "S' N d P M g R S", time: 'night', note: 'from the Carnatic tradition' },
};

function strip(notes) {
  const set = new Set(notes);
  return `<div class="rc-strip">${Array.from({ length: 12 }, (_, i) =>
    `<span class="${i === 0 ? 'sa' : set.has(i) ? 'in' : ''}">${label(i)}</span>`).join('')}</div>`;
}

// what changes from one note set to the next, in swaras
function change(a, b) {
  const A = new Set(a), B = new Set(b);
  const out = [];
  for (let i = 0; i < 12; i++) if (A.has(i) && !B.has(i)) {
    const to = [i - 1, i + 1].find(j => B.has(j) && !A.has(j));
    out.push(to != null ? `${label(i)} → ${label(to)}` : `${label(i)} leaves`);
  }
  return out.join(', ');
}

export class RagaChooser {
  constructor(root, onPick) {
    this.root = root;
    this.onPick = onPick;
    this.log = [];      // [ms, swara idx, weight]
    subscribe(f => {
      if (f.src !== 'you' || !(f.f0 > 0) || f.conf < 0.8) return;
      this.log.push([performance.now(), nearest(centsFromSa(f.f0)).idx, Math.max(0.05, (f.rms + 60) / 40)]);
      if (this.log.length > 6000) this.log.splice(0, 1000);
    });
  }

  fits() {
    const cut = performance.now() - 60000;
    const prof = new Array(12).fill(0);
    let n = 0;
    for (const [t, i, w] of this.log) if (t > cut) { prof[i] += w; n++; }
    return n < 40 ? null : closestRagas(prof, 4);
  }

  render() {
    const card = name => {
      const notes = RAGAS[name], info = RAGA_INFO[name] || {};
      const out = Array.from({ length: 12 }, (_, i) => i).filter(i => !notes.includes(i));
      return `<div class="rc-card${state.raga === name ? ' on' : ''}" data-raga="${name}">
        <div class="rc-name"><span>${name}</span><span class="muted small">${notes.length} notes</span></div>
        ${strip(notes)}
        <div class="rc-info">${info.aroha ? `<b>up</b> ${info.aroha}<br><b>down</b> ${info.avaroha}<br>` : ''}${info.vadi ? `<b>strongest</b> ${info.vadi}, then ${info.samvadi} · ` : ''}${info.time ? info.time : ''}${info.note ? `<br>${info.note}` : ''}${out.length ? `<br><b>off-limits</b> ${out.map(i => label(i)).join(' ')}` : ''}</div>
      </div>`;
    };
    const fit = this.fits();
    let html = `<div class="rc-fit"><b>Fits your last minute:</b> ${fit ? fit.map(f => f.name.split(' / ').map(n => `<button class="btn small" data-raga="${n}">${n}</button>`).join(' ')).join(' ') : '<span class="muted">play for a minute and the closest ragas show up here</span>'}</div>
      <div class="muted small">Thaats are the parent scales. Each one below differs from the one above it by the notes shown in gold. Click a raga to use it; the raga map, spectrogram and wheel follow.</div>`;
    THAATS.forEach((th, k) => {
      if (k > 0) html += `<div class="rc-link">${change(THAATS[k - 1].notes, th.notes) || 'same notes'}</div>`;
      const members = Object.keys(RAGA_INFO).filter(r => RAGA_INFO[r].thaat === th.name && RAGAS[r]);
      html += `<div class="rc-thaat"><div class="rc-thaat-head"><b>${th.name} thaat</b><span class="muted small">${th.mood}</span></div>${strip(th.notes)}<div class="rc-cards">${members.map(card).join('')}</div></div>`;
    });
    const outside = Object.keys(RAGA_INFO).filter(r => !RAGA_INFO[r].thaat && RAGAS[r]);
    html += `<div class="rc-thaat"><div class="rc-thaat-head"><b>Outside the ten thaats</b></div><div class="rc-cards">${outside.map(card).join('')}${card('Free (all 12)')}</div></div>`;
    this.root.innerHTML = html;
    this.root.querySelectorAll('[data-raga]').forEach(el => (el.onclick = () => { this.onPick(el.dataset.raga); this.render(); }));
  }
}
