// Three families of node shapes, to compare by eye. Each returns a THREE.Group
// whose materials can all be recoloured (colour channel) and faded (selection, slice).
export const STYLES = { sound: 'Drawn from its own sound', sky: 'Sky of bodies', orb: 'One calm orb' };

// a small stable random from a node id, so a glyph never changes between visits
function rng(id) { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }

export function buildNode(THREE, n, style) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const std = (o = {}) => new THREE.MeshStandardMaterial({ color: '#fff', transparent: true, roughness: .55, metalness: .05, ...o });
  const glow = (op) => new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: op, depthWrite: false });
  const g = new THREE.Group(), r = rng(n.id), v = n.v || {};
  const add = (geo, mat, p, rot) => { const m = new THREE.Mesh(geo, mat); if (p) m.position.copy(p); if (rot) m.rotation.set(...rot); g.add(m); return m; };
  const tube = (pts, rad, mat) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, rad, 6, false), mat);
  let R = 1.3;

  if (style === 'orb') {
    const kindMat = {
      moment: std({ opacity: .6, roughness: .05, metalness: .1 }), song: std({ metalness: .9, roughness: .25 }),
      pattern: std({ roughness: .3, metalness: .4 }), swara: std({ opacity: .6, roughness: .05 }),
      raga: std({ metalness: .85, roughness: .35, emissiveIntensity: .25 }), taal: std({ metalness: .7, roughness: .4 }),
      concept: std({ emissiveIntensity: 1.1 }), feeling: std({ emissiveIntensity: 1.3 }),
      note: std({ roughness: 1, metalness: 0 }), sitting: std({ opacity: .22, depthWrite: false }),
    }[n.kind];
    if (['concept', 'feeling', 'raga'].includes(n.kind)) kindMat.emissive = new THREE.Color('#fff');
    R = { raga: 2.2, taal: 1.9, sitting: 2.6, feeling: 1.4 }[n.kind] || 1.2;
    add(new THREE.SphereGeometry(R, 32, 20), kindMat);
    if (n.kind === 'feeling') add(new THREE.SphereGeometry(R * 1.6, 20, 14), glow(.1));
    return { g, R };
  }

  if (style === 'sky') {
    switch (n.kind) {
      case 'raga': { R = 2.2; const m = std({ emissiveIntensity: 1.2 }); m.emissive = new THREE.Color('#fff'); add(new THREE.SphereGeometry(1.5, 24, 16), m); add(new THREE.SphereGeometry(2.4, 20, 14), glow(.14)); for (let i = 0; i < 4; i++) add(new THREE.ConeGeometry(.18, 1.6, 6), glow(.5), V(Math.cos(i * Math.PI / 2) * 2.2, Math.sin(i * Math.PI / 2) * 2.2, 0), [0, 0, i * Math.PI / 2 - Math.PI / 2]); break; }
      case 'taal': { R = 1.9; add(new THREE.SphereGeometry(1, 20, 14), std({ metalness: .6 })); add(new THREE.TorusGeometry(1.8, .08, 6, 48), std(), null, [Math.PI / 2.4, 0, 0]); break; }
      case 'song': { R = 1.8; add(new THREE.SphereGeometry(1.2, 24, 16), std({ roughness: .8 })); add(new THREE.RingGeometry(1.5, 2.2, 40), std({ side: THREE.DoubleSide, opacity: .7 }), null, [Math.PI / 2.3, 0, 0]); break; }
      case 'pattern': { R = 1.6; add(new THREE.TorusGeometry(1.4, .07, 6, 48), std(), null, [Math.PI / 2, 0, 0]); const k = Math.round(v.cycle || 8); for (let i = 0; i < Math.min(k, 6); i++) { const a = i / Math.min(k, 6) * Math.PI * 2; add(new THREE.SphereGeometry(.26, 10, 8), std(), V(Math.cos(a) * 1.4, 0, Math.sin(a) * 1.4)); } break; }
      case 'moment': { R = 1.15; add(new THREE.SphereGeometry(1.1, 24, 16), std({ roughness: .9 })); break; }
      case 'swara': { R = .8; add(new THREE.SphereGeometry(.75, 16, 12), std({ roughness: 1 })); break; }
      case 'concept': { R = 1.4; const m = std({ emissiveIntensity: 1 }); m.emissive = new THREE.Color('#fff'); add(new THREE.SphereGeometry(.6, 16, 12), m); add(new THREE.ConeGeometry(.55, 3, 12, 1, true), glow(.25), V(-1.7, 0, 0), [0, 0, Math.PI / 2]); break; }
      case 'feeling': { R = 1.6; for (let i = 0; i < 5; i++) add(new THREE.SphereGeometry(.7 + r() * .7, 14, 10), glow(.16), V((r() - .5) * 1.6, (r() - .5) * 1.2, (r() - .5) * 1.6)); break; }
      case 'note': { R = 1; add(new THREE.BoxGeometry(.6, .6, .6), std({ metalness: .7 })); add(new THREE.BoxGeometry(2, .05, .6), std({ metalness: .3 })); break; }
      case 'sitting': { R = 2.6; add(new THREE.SphereGeometry(2.6, 24, 16), std({ opacity: .18, depthWrite: false })); (n.children || []).forEach((_, i) => add(new THREE.SphereGeometry(.4, 10, 8), std(), V(Math.cos(i * 2.1) * 1.2, (r() - .5), Math.sin(i * 2.1) * 1.2))); break; }
    }
    return { g, R };
  }

  // 'sound': each node draws itself from its own data
  switch (n.kind) {
    case 'moment': { // its pitch trail, as a short ribbon in the air
      R = 1.5; const pts = []; let y = 0;
      for (let i = 0; i < 9; i++) { y += (r() - .5) * (.4 + (v.bright || .5)); pts.push(V(-1.6 + i * .4, clamp(y, -1.1, 1.1), (r() - .5) * .5)); }
      tube(pts, .12 + (v.loud || .4) * .1, std()); add(new THREE.SphereGeometry(.28, 10, 8), std(), pts[pts.length - 1]); break;
    }
    case 'song': { // its stems, stacked as discs, wider = louder
      R = 1.5; const k = Math.max(2, Math.round(v.layers || 3) + 1);
      for (let i = 0; i < k; i++) add(new THREE.CylinderGeometry(.6 + r() * .8, .6 + r() * .8, .22, 28), std({ metalness: .3 }), V(0, -1 + i * 2 / (k - 1), 0)); break;
    }
    case 'pattern': { // its cycle: one bead per matra, accents larger
      R = 1.6; const k = Math.round(v.cycle || 8);
      add(new THREE.TorusGeometry(1.35, .035, 4, 48), std({ opacity: .6 }), null, [Math.PI / 2, 0, 0]);
      for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2, acc = i === 0 ? .36 : r() > .6 ? .26 : .15; add(new THREE.SphereGeometry(acc, 10, 8), std(), V(Math.sin(a) * 1.35, 0, -Math.cos(a) * 1.35)); }
      break;
    }
    case 'swara': { // the phrase as a little path of swaras
      R = 1.3; const pts = [0, 1, 2, 3].map((i) => V(-1.2 + i * .8, (r() - .5) * 1.6, 0));
      tube(pts, .07, std({ opacity: .8 })); pts.forEach((p) => add(new THREE.SphereGeometry(.22, 10, 8), std(), p)); break;
    }
    case 'raga': { // a tiny raga body: a helix with its swaras as weights
      R = 2.2; const pts = []; for (let c = 0; c <= 1300; c += 50) { const a = c / 1200 * Math.PI * 2; pts.push(V(Math.sin(a) * 1.6, c / 1200 * 2.6 - 1.4, -Math.cos(a) * 1.6)); }
      tube(pts, .05, std({ opacity: .6 }));
      [0, 2, 4, 6, 7, 9, 11].forEach((s, i) => { const c = s * 100, a = c / 1200 * Math.PI * 2; add(new THREE.SphereGeometry(i === 2 ? .42 : i === 6 ? .34 : .2 + r() * .1, 12, 8), std({ emissiveIntensity: .3 }), V(Math.sin(a) * 1.6, c / 1200 * 2.6 - 1.4, -Math.cos(a) * 1.6)); });
      break;
    }
    case 'taal': { // the cycle with sam (solid, large) and khali (hollow)
      R = 1.9; const k = Math.round(v.cycle || 16);
      for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2, p = V(Math.sin(a) * 1.7, 0, -Math.cos(a) * 1.7); if (i === Math.round(k / 2)) add(new THREE.TorusGeometry(.28, .07, 6, 16), std(), p); else add(new THREE.BoxGeometry(i === 0 ? .55 : .14, i === 0 ? .55 : .3, i === 0 ? .55 : .14), std(), p); }
      break;
    }
    case 'concept': { // a point of light: an idea, with no body yet
      R = 1.2; const m = std({ emissiveIntensity: 1.2 }); m.emissive = new THREE.Color('#fff'); add(new THREE.SphereGeometry(.45, 14, 10), m);
      for (let i = 0; i < 3; i++) add(new THREE.CylinderGeometry(.03, .03, 2.6, 4), glow(.55), null, [i === 0 ? Math.PI / 2 : 0, 0, i === 2 ? Math.PI / 2 : 0]);
      add(new THREE.SphereGeometry(1, 14, 10), glow(.08)); break;
    }
    case 'feeling': { // a soft glow, no hard edge
      R = 1.6; add(new THREE.SphereGeometry(.8, 20, 14), glow(.55)); add(new THREE.SphereGeometry(1.3, 20, 14), glow(.2)); add(new THREE.SphereGeometry(1.9, 20, 14), glow(.08)); break;
    }
    case 'note': { // a page with lines of writing
      R = 1.5; add(new THREE.PlaneGeometry(2, 2.6), std({ side: THREE.DoubleSide, roughness: 1, opacity: .9 }));
      for (let i = 0; i < 4; i++) add(new THREE.PlaneGeometry(1.4 - (i === 3 ? .6 : 0), .08), glow(.6), V(-(i === 3 ? .3 : 0), .8 - i * .45, .02));
      g.userData.billboard = true; break;
    }
    case 'sitting': { // a shell holding its moments
      R = 2.6; add(new THREE.SphereGeometry(2.6, 24, 16), std({ opacity: .16, depthWrite: false }));
      (n.children || []).forEach((_, i) => { const pts = [0, 1, 2, 3].map((k) => V(Math.cos(i * 2.1) * 1.1 + k * .3 - .45, Math.sin(i * 2.1) * 1.1 + (r() - .5) * .5, 0)); tube(pts, .09, std()); });
      break;
    }
  }
  // far away, every glyph becomes a plain dot so the map stays calm
  const lod = new THREE.LOD();
  lod.addLevel(g, 0);
  const dot = new THREE.Group(); dot.add(new THREE.Mesh(new THREE.SphereGeometry(R * .55, 12, 8), std()));
  lod.addLevel(dot, 150);
  const outer = new THREE.Group(); outer.add(lod); outer.userData.billboard = g.userData.billboard;
  return { g: outer, R };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
