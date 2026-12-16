// Sample data for the knowledge map mockup. Nothing here is real.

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

// Dimensions. kind: measured | set | formula | rasa
export const DIMS = [
  { id: 'time', name: 'time', min: 1, max: 30, unit: 'day', kind: 'measured', tick: (v) => 'Dec ' + Math.round(v) },
  { id: 'pitch', name: 'pitch centre', min: -5, max: 17, kind: 'measured', tick: (v) => swaraName(Math.round(v)) },
  { id: 'rasa', name: 'strongest rasa', min: 0, max: 8, kind: 'rasa', tick: (v) => RASAS[Math.round(v)]?.id ?? '' },
  { id: 'raga', name: 'raga closeness', min: 0, max: 1, kind: 'measured' },
  { id: 'cycle', name: 'cycle length', min: 3, max: 16, unit: 'matras', kind: 'measured' },
  { id: 'layers', name: 'layering', min: 1, max: 4, kind: 'measured' },
  { id: 'bright', name: 'brightness', min: 0, max: 1, kind: 'measured' },
  { id: 'loud', name: 'loudness', min: 0, max: 1, kind: 'measured' },
  { id: 'intensity', name: 'intensity', min: 1, max: 10, kind: 'set' },
  { id: 'prahar', name: 'time of day', min: 1, max: 8, unit: 'prahar', kind: 'measured' },
  { id: 'tension', name: 'tension', min: 0, max: 10, kind: 'formula', formula: '(1 - raga) * intensity' },
  { id: 'toolish', name: 'how Tool-like', min: 0, max: 10, kind: 'set' },
  ...RASAS.map((r) => ({ id: 'r_' + r.id, name: r.id, min: 0, max: 1, kind: 'rasaw', rasa: r.id })),
];

// n(id, kind, title, values, extra)
const n = (id, kind, title, v = {}, x = {}) => ({ id, kind, title, v, ...x });
export const NODES = [
  n('yaman', 'raga', 'Yaman', { pitch: 4, raga: 1, prahar: 5, r: { shringara: .6, shanta: .4 }, intensity: 5 }, { raga: 'Yaman' }),
  n('bhairav', 'raga', 'Bhairav', { pitch: 1, raga: 1, prahar: 1, r: { karuna: .5, shanta: .5 }, intensity: 6 }, { raga: 'Bhairav' }),
  n('bhupali', 'raga', 'Bhupali', { pitch: 4, raga: 1, prahar: 5, r: { shringara: .5, adbhuta: .3 }, intensity: 4 }, { raga: 'Bhupali' }),
  n('marwa', 'raga', 'Marwa', { pitch: 1, raga: 1, prahar: 4, r: { karuna: .3, bhayanaka: .6 }, intensity: 7 }, { raga: 'Marwa' }),
  n('jhap', 'taal', 'Jhaptaal', { cycle: 10, layers: 1, r: { vira: .4 } }),
  n('teen', 'taal', 'Teentaal', { cycle: 16, layers: 1, r: { shanta: .3 } }),
  n('rupak', 'taal', 'Rupak', { cycle: 7, layers: 1, r: { adbhuta: .3 } }),

  n('schism', 'song', 'Schism · 7/8 bass riff', { time: 3, pitch: -3, raga: .4, cycle: 14, layers: 3, bright: .45, loud: .8, intensity: 9, toolish: 10, r: { raudra: .5, vira: .4 } }),
  n('lat', 'song', 'Lateralus · 9-8-7 vocal', { time: 4, pitch: 9, raga: .5, cycle: 16, layers: 3, bright: .55, loud: .6, intensity: 8, toolish: 10, r: { adbhuta: .8 } }),
  n('pneuma', 'song', 'Pneuma · drum intro', { time: 9, pitch: 0, raga: .3, cycle: 12, layers: 4, bright: .6, loud: .9, intensity: 9, toolish: 10, r: { vira: .7, adbhuta: .3 } }),
  n('f46', 'song', 'Forty Six & 2 · bass line', { time: 12, pitch: -2, raga: .55, cycle: 8, layers: 2, bright: .4, loud: .7, intensity: 7, toolish: 9, r: { vira: .5, raudra: .3 } }),
  n('pot', 'song', 'The Pot · vocal slide', { time: 18, pitch: 11, raga: .35, cycle: 8, layers: 2, bright: .7, loud: .75, intensity: 8, toolish: 9, r: { raudra: .7 } }),

  n('p74', 'pattern', '7 over 4 groove', { time: 5, cycle: 7, layers: 2, bright: .5, loud: .6, intensity: 7, toolish: 8, r: { adbhuta: .6, vira: .3 } }),
  n('pjhap', 'pattern', 'Jhaptaal tapped on the desk', { time: 10, cycle: 10, layers: 1, bright: .3, loud: .4, intensity: 5, toolish: 3, r: { shanta: .6 } }),
  n('p553', 'pattern', '5 + 5 + 3 fill', { time: 14, cycle: 13, layers: 2, bright: .6, loud: .7, intensity: 8, toolish: 7, r: { vira: .8 } }),
  n('p987', 'pattern', 'Lateralus 9-8-7 count', { time: 15, cycle: 16, layers: 3, bright: .55, loud: .6, intensity: 7, toolish: 10, r: { adbhuta: .7 } }),
  n('phum', 'pattern', 'Hummed bols: dha ge na ti na ka', { time: 22, cycle: 10, layers: 2, bright: .35, loud: .3, intensity: 5, toolish: 4, r: { shanta: .3, hasya: .4 } }),

  n('m1', 'moment', 'tivra Ma kept pulling up', { time: 2, pitch: 6, raga: .92, bright: .5, loud: .4, intensity: 6, toolish: 2, prahar: 5, r: { shringara: .5, karuna: .3 } }, { parent: 's14' }),
  n('m2', 'moment', 'Night Yaman alaap', { time: 6, pitch: 4, raga: .95, bright: .35, loud: .3, intensity: 7, toolish: 2, prahar: 6, r: { shanta: .7, shringara: .3 } }),
  n('m3', 'moment', 'komal Re swing at dawn', { time: 8, pitch: 1, raga: .9, bright: .3, loud: .35, intensity: 8, toolish: 3, prahar: 1, r: { karuna: .8 } }),
  n('m4', 'moment', 'drone on low E, open D', { time: 11, pitch: -5, raga: .6, cycle: 7, layers: 2, bright: .25, loud: .5, intensity: 6, toolish: 7, r: { bhayanaka: .5, adbhuta: .4 } }),
  n('m5', 'moment', 'fast flurry on Pa Dha', { time: 13, pitch: 8, raga: .7, bright: .7, loud: .8, intensity: 9, toolish: 6, r: { vira: .7, raudra: .3 } }),
  n('m6', 'moment', 'slide into Ga that landed', { time: 14, pitch: 4, raga: .88, bright: .45, loud: .45, intensity: 7, toolish: 3, prahar: 5, r: { shringara: .7 } }, { parent: 's14' }),
  n('m7', 'moment', 'outside notes on purpose', { time: 16, pitch: 3, raga: .35, bright: .65, loud: .7, intensity: 8, toolish: 8, r: { bhayanaka: .6, adbhuta: .3 } }),
  n('m8', 'moment', 'laughing riff, wrong string', { time: 17, pitch: 7, raga: .5, bright: .8, loud: .6, intensity: 4, toolish: 5, r: { hasya: .9 } }),
  n('m9', 'moment', 'Bhairav with a 7 cycle', { time: 20, pitch: 1, raga: .85, cycle: 7, layers: 2, bright: .4, loud: .5, intensity: 8, toolish: 7, prahar: 1, r: { karuna: .5, adbhuta: .5 } }),
  n('m10', 'moment', 'Marwa Re that hurt', { time: 23, pitch: 1, raga: .8, bright: .5, loud: .55, intensity: 9, toolish: 5, prahar: 4, r: { karuna: .6, bhayanaka: .4 } }),
  n('m11', 'moment', 'muddy chord I disliked', { time: 24, pitch: 2, raga: .4, bright: .2, loud: .6, intensity: 3, toolish: 2, r: { bibhatsa: .8 } }),
  n('m12', 'moment', 'Ni Re Ga, again and again', { time: 27, pitch: 3, raga: .96, bright: .4, loud: .4, intensity: 7, toolish: 3, prahar: 5, r: { shringara: .6, shanta: .4 } }, { parent: 's14' }),
  n('m13', 'moment', 'angry strum after a bad day', { time: 28, pitch: 5, raga: .3, bright: .75, loud: .95, intensity: 9, toolish: 6, r: { raudra: .9 } }),

  n('ph1', 'swara', "Ma' Dha Ni Sȧ (Yaman)", { pitch: 9, raga: 1, r: { shringara: .5, adbhuta: .3 } }),
  n('ph2', 'swara', 'Ga Ma dha dha Pa (Bhairav)', { pitch: 6, raga: 1, r: { karuna: .7 } }),
  n('ph3', 'swara', 'Nị Re Ga', { pitch: 2, raga: 1, r: { shringara: .6 } }),

  n('c1', 'concept', "tension that doesn't resolve", { time: 7, intensity: 8, toolish: 9, r: { bhayanaka: .4, adbhuta: .5 } }),
  n('c2', 'concept', "Adam Jones' riff turns", { time: 12, intensity: 7, toolish: 10, r: { vira: .5, adbhuta: .3 } }),
  n('c3', 'concept', 'drone as gravity', { time: 11, intensity: 6, toolish: 6, r: { shanta: .7 } }),
  n('c4', 'concept', 'polyrhythm as two clocks', { time: 15, intensity: 7, toolish: 9, r: { adbhuta: .8 } }),
  n('c5', 'concept', 'Noticed: you rest on Ga', { time: 19, pitch: 4, intensity: 5, r: { shanta: .5 } }),

  n('fk', 'feeling', 'karuna', { r: { karuna: 1 }, intensity: 7 }),
  n('fa', 'feeling', 'adbhuta', { r: { adbhuta: 1 }, intensity: 7 }),
  n('fv', 'feeling', 'vira', { r: { vira: 1 }, intensity: 7 }),
  n('fs', 'feeling', 'shanta', { r: { shanta: 1 }, intensity: 5 }),
  n('fw1', 'feeling', 'restless', { time: 16, r: { bhayanaka: .4, vira: .4 }, intensity: 7 }, { word: true, bhava: 'autsukya' }),
  n('fw2', 'feeling', 'underwater', { time: 11, r: { adbhuta: .5, shanta: .4 }, intensity: 6 }, { word: true, bhava: 'supta' }),

  n('n1', 'note', "Why does Pa feel like home after Ma'?", { time: 3, pitch: 7, intensity: 5, r: { adbhuta: .5 } }),
  n('n2', 'note', 'Try a 7-beat cycle under Bhairav', { time: 19, pitch: 1, cycle: 7, intensity: 6, r: { adbhuta: .6 } }),

  n('s14', 'sitting', 'Sitting · 14 Dec, evening', { time: 14, pitch: 4, raga: .92, intensity: 7, prahar: 5, r: { shringara: .6, shanta: .4 } }, { children: ['m1', 'm6', 'm12'] }),
];

// l(from, to, kind, strength, feeling, suggested)
const l = (a, b, kind, s = 3, f = null, sug = false) => ({ a, b, kind, s, f, sug });
export const LINKS = [
  l('m1', 'yaman', 'uses', 3, null, true), l('m2', 'yaman', 'uses', 3, null, true), l('m6', 'yaman', 'uses', 3, null, true),
  l('m12', 'yaman', 'uses', 3, null, true), l('m3', 'bhairav', 'uses', 3, null, true), l('m9', 'bhairav', 'uses'),
  l('m9', 'rupak', 'uses', 3, null, true), l('m10', 'marwa', 'uses', 3, null, true), l('pjhap', 'jhap', 'uses'),
  l('m1', 'm2', 'grew from', 4, 'shringara'), l('m2', 'fs', 'evokes', 4, 'shanta'), l('m3', 'fk', 'evokes', 5, 'karuna'),
  l('m10', 'fk', 'evokes', 4, 'karuna'), l('m10', 'm3', 'resembles', 3, 'karuna'),
  l('schism', 'p74', 'resembles', 4, 'vira'), l('p74', 'c4', 'evokes', 4, 'adbhuta'), l('lat', 'p987', 'part of', 3),
  l('p987', 'c4', 'evokes', 3, 'adbhuta'), l('c4', 'fa', 'evokes', 4, 'adbhuta'), l('pneuma', 'p553', 'grew from', 3, 'vira'),
  l('p553', 'fv', 'evokes', 4, 'vira'), l('f46', 'c2', 'resembles', 3), l('c2', 'schism', 'answers', 3, 'vira'),
  l('m4', 'c3', 'evokes', 4, 'shanta'), l('m4', 'fw2', 'evokes', 4, 'adbhuta'), l('c3', 'fw2', 'resembles', 2, 'shanta'),
  l('m7', 'c1', 'evokes', 4, 'bhayanaka'), l('m7', 'fw1', 'evokes', 4, 'bhayanaka'), l('c1', 'schism', 'resembles', 3, 'bhayanaka'),
  l('m13', 'pot', 'resembles', 4, 'raudra'), l('m13', 'm11', 'contrasts', 2, 'bibhatsa'), l('m8', 'm13', 'contrasts', 3, 'hasya'),
  l('m5', 'p553', 'resembles', 3, 'vira'), l('ph1', 'yaman', 'part of', 3), l('ph2', 'bhairav', 'part of', 3), l('ph3', 'yaman', 'part of', 3),
  l('m12', 'ph3', 'uses', 4, 'shringara'), l('m6', 'c5', 'answers', 3, 'shanta'), l('n1', 'ph1', 'question', 3, 'adbhuta'),
  l('n2', 'm9', 'answers', 4, 'adbhuta'), l('n2', 'bhairav', 'question', 2), l('m9', 'p74', 'grew from', 3, 'adbhuta'),
  l('phum', 'pjhap', 'grew from', 3, 'hasya'), l('m1', 's14', 'part of', 3), l('m6', 's14', 'part of', 3), l('m12', 's14', 'part of', 3),
  l('fw1', 'fv', 'resembles', 2), l('m11', 'fk', 'contrasts', 2, 'bibhatsa'),
];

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

// Pure (just) places in cents for the 12 swaras, Sa = 0.
export const PURE = [0, 112, 204, 316, 386, 498, 590, 702, 814, 884, 996, 1088];

// Raga facts (present-day Hindustani, Bhatkhande). Simplified for the mockup.
export const RAGAS = {
  Yaman: {
    thaat: 'Kalyan', prahar: 'first prahar of the night (about 6 to 9 pm)', prah: 5,
    sw: [0, 2, 4, 6, 7, 9, 11], vadi: 4, samvadi: 11, strong: [2, 4, 11], weak: [0, 7],
    nyas: [4, 7, 11, 2], jati: 'shadav · sampurna (6 up, 7 down)',
    aroha: [-1, 2, 4, 6, 9, 11, 12], avaroha: [12, 11, 9, 7, 6, 4, 2, 0], pakad: [-1, 2, 4, 2, 7, 2, -1, 2, 0],
    vakra: [], shruti: {}, orn: [{ t: 'meend', a: -1, b: 2 }, { t: 'kan', a: 2, b: 4 }], andolan: [],
    rel: [{ name: 'Yaman Kalyan', extra: [5], says: 'same swaras plus a touch of shuddha Ma, as G M G R' }, { name: 'Shuddh Kalyan', extra: [], says: 'same swaras, but climbs like Bhupali (no Ma, no Ni going up)' }],
    rasa: 'shringara, shanta',
  },
  Bhairav: {
    thaat: 'Bhairav', prahar: 'dawn, last prahar of the night', prah: 1,
    sw: [0, 1, 4, 5, 7, 8, 11], vadi: 8, samvadi: 1, strong: [1, 8, 5], weak: [],
    nyas: [8, 1, 0, 7], jati: 'sampurna · sampurna (7 up, 7 down)',
    aroha: [0, 1, 4, 5, 7, 8, 11, 12], avaroha: [12, 11, 8, 7, 5, 4, 1, 0], pakad: [4, 5, 8, 8, 7, 4, 5, 1, 1, 0],
    vakra: [], shruti: { 1: -18, 8: -16 }, orn: [{ t: 'meend', a: 5, b: 1 }], andolan: [1, 8],
    rel: [{ name: 'Kalingda', extra: [], says: 'same swaras, lighter, no slow swing on re and dha' }, { name: 'Ramkali', extra: [6, 10], says: "adds tivra Ma' and komal ni in avaroha" }],
    rasa: 'karuna, shanta, with devotion',
  },
};
export const SCALES = {
  Bilawal: [0, 2, 4, 5, 7, 9, 11], Yaman: [0, 2, 4, 6, 7, 9, 11], Khamaj: [0, 2, 4, 5, 7, 9, 10], Kafi: [0, 2, 3, 5, 7, 9, 10],
  Asavari: [0, 2, 3, 5, 7, 8, 10], Bhairavi: [0, 1, 3, 5, 7, 8, 10], Bhairav: [0, 1, 4, 5, 7, 8, 11], Todi: [0, 1, 3, 6, 7, 8, 11],
  Purvi: [0, 1, 4, 6, 7, 8, 11], Marwa: [0, 1, 4, 6, 9, 11], Bhupali: [0, 2, 4, 7, 9], Durga: [0, 2, 5, 7, 9],
  Malkauns: [0, 3, 5, 8, 10], Hindol: [0, 4, 6, 9, 11], Shivranjani: [0, 2, 3, 7, 9], Megh: [0, 2, 5, 7, 10],
  Lalit: [0, 1, 4, 5, 6, 8, 11], Kalavati: [0, 4, 7, 9, 10],
};
