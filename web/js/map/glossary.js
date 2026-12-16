// Fixed vocabulary of the knowledge map: rasas, node kinds, link kinds,
// and the Natyashastra bhavas with everyday words that point to them.

export const RASAS = [
  { id: 'shringara', en: 'love', col: '#e86a92' },
  { id: 'hasya', en: 'mirth', col: '#f2cf4a' },
  { id: 'karuna', en: 'sorrow', col: '#5b8def' },
  { id: 'raudra', en: 'fury', col: '#e5484d' },
  { id: 'vira', en: 'courage', col: '#f5873a' },
  { id: 'bhayanaka', en: 'fear', col: '#9a7ae0' },
  { id: 'bibhatsa', en: 'disgust', col: '#93a33d' },
  { id: 'adbhuta', en: 'wonder', col: '#3fd0c9' },
  { id: 'shanta', en: 'stillness (8 + 1)', col: '#e8e6df' },
];
export const RASA = Object.fromEntries(RASAS.map((r, i) => [r.id, { ...r, i }]));

export const KINDS = {
  moment: { name: 'Moment', col: '#c9d3e6' },
  song: { name: 'Song part', col: '#b7c4a3' },
  pattern: { name: 'Pattern', col: '#e0b483' },
  swara: { name: 'Swara / phrase', col: '#f4e3a1' },
  raga: { name: 'Raga', col: '#f0b54a' },
  taal: { name: 'Taal', col: '#d98a5a' },
  concept: { name: 'Concept', col: '#a9b9ff' },
  feeling: { name: 'Feeling', col: '#ffffff' },
  note: { name: 'Note', col: '#d7d2c4' },
  sitting: { name: 'Sitting', col: '#8fa0bf' },
};

export const LINK_KINDS = ['evokes', 'resembles', 'contrasts', 'grew from', 'part of', 'uses', 'answers', 'question'];

const SW = ['Sa', 're', 'Re', 'ga', 'Ga', 'Ma', "Ma'", 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
export const swaraName = (st) => {
  const o = Math.floor(st / 12), n = SW[((st % 12) + 12) % 12];
  return o < 0 ? n + '̣' : o > 0 ? n + '̇' : n;
};

// Natyashastra terms: lasting feelings (sthayi), passing feelings (vyabhichari).
// "leans" is a rough pointer to the rasas a bhava usually feeds.
export const BHAVAS = {
  rati: ['love, delight in', 'shringara'], hasa: ['amusement', 'hasya'], shoka: ['grief', 'karuna'],
  krodha: ['anger', 'raudra'], utsaha: ['drive, energy', 'vira'], bhaya: ['fear', 'bhayanaka'],
  jugupsa: ['revulsion', 'bibhatsa'], vismaya: ['astonishment', 'adbhuta'], shama: ['calm', 'shanta'],
  nirveda: ['world-weariness', 'shanta'], glani: ['weakness, depletion', 'karuna'], shanka: ['apprehension', 'bhayanaka'],
  shrama: ['exhaustion', 'karuna'], dhriti: ['steadiness, contentment', 'shanta'], harsha: ['joy', 'hasya'],
  chinta: ['anxious thought', 'karuna'], autsukya: ['eager longing', 'shringara'], chapalata: ['fickleness', 'hasya'],
  avega: ['agitation', 'bhayanaka'], vishada: ['despondency', 'karuna'], smriti: ['remembering', 'shringara'],
  garva: ['pride', 'vira'], amarsha: ['indignation', 'raudra'], ugrata: ['ferocity', 'raudra'],
  trasa: ['sudden fright', 'bhayanaka'], moha: ['bewilderment', 'adbhuta'], supta: ['dreaming', 'shanta'],
  nidra: ['sleepiness', 'shanta'], vitarka: ['pondering', 'adbhuta'], unmada: ['frenzy', 'raudra'],
  alasya: ['languor', 'shanta'], dainya: ['wretchedness', 'karuna'], mati: ['clear understanding', 'shanta'],
  jadata: ['stupor', 'bhayanaka'], vibodha: ['awakening', 'adbhuta'],
};
export const WORDS = {
  restless: ['autsukya', 'chapalata', 'avega'], calm: ['shama', 'dhriti', 'nirveda'], still: ['shama', 'dhriti'],
  peace: ['shama', 'dhriti'], sad: ['shoka', 'vishada', 'dainya'], grief: ['shoka', 'vishada'], loss: ['shoka', 'smriti'],
  longing: ['autsukya', 'smriti', 'chinta'], yearning: ['autsukya', 'smriti'], awe: ['vismaya', 'vitarka'],
  wonder: ['vismaya', 'vitarka'], amazed: ['vismaya'], angry: ['krodha', 'amarsha', 'ugrata'], rage: ['krodha', 'ugrata'],
  fury: ['krodha', 'ugrata'], fear: ['bhaya', 'trasa', 'shanka'], anxious: ['chinta', 'shanka', 'avega'],
  dread: ['bhaya', 'shanka'], scared: ['bhaya', 'trasa'], joy: ['harsha', 'hasa'], happy: ['harsha', 'hasa'],
  playful: ['hasa', 'chapalata'], love: ['rati', 'smriti'], tender: ['rati', 'smriti'], brave: ['utsaha', 'dhriti'],
  power: ['utsaha', 'garva'], drive: ['utsaha'], heroic: ['utsaha', 'garva'], proud: ['garva'], disgust: ['jugupsa'],
  gross: ['jugupsa'], muddy: ['jugupsa', 'glani'], tired: ['shrama', 'glani', 'alasya'], heavy: ['glani', 'vishada'],
  dreamy: ['supta', 'nidra', 'moha'], underwater: ['supta', 'moha'], floating: ['supta', 'alasya'],
  confused: ['moha', 'vitarka'], lost: ['moha', 'vishada'], ecstatic: ['harsha', 'unmada'], trance: ['unmada', 'supta', 'vismaya'],
  wild: ['unmada', 'chapalata'], nostalgic: ['smriti'], memory: ['smriti'], tense: ['avega', 'shanka', 'amarsha'],
  storm: ['avega', 'ugrata'], dark: ['vishada', 'bhaya'], numb: ['jadata', 'nirveda'], awake: ['vibodha', 'mati'],
  clear: ['mati', 'vibodha'], bored: ['nirveda', 'alasya'], hopeful: ['autsukya', 'dhriti'], lonely: ['vishada', 'dainya', 'smriti'],
};

// autocorrect-style suggestions: a free word -> the nearest Natyashastra bhavas
export function lev(a, b) { const m = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) m[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return m[a.length][b.length]; }
export function suggestFor(w, learned = {}) {
  w = w.trim().toLowerCase(); if (w.length < 3) return [];
  const out = [];
  if (learned[w]) out.push(learned[w]);
  if (BHAVAS[w]) out.push(w);
  for (const [k, list] of Object.entries(WORDS)) if (k === w || k.startsWith(w) || (w.length > 4 && lev(k, w) <= 2)) out.push(...list);
  for (const [k, [gloss]] of Object.entries(BHAVAS)) if (gloss.includes(w)) out.push(k);
  return [...new Set(out)].slice(0, 3);
}
