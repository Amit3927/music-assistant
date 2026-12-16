// Nodes are solid bodies (spec §3.5): each is sprung to its true place, they push
// apart when they touch, and everything settles and stops. Collisions are found
// through a grid of cells, so the cost grows with the number of nodes, not its square.
// Works on plain {x, y, z} objects (three.js vectors are fine). No DOM: tested in node.

export const SPRING = 0.045, DAMP = 0.8, GAP = 0.6, REST = 2e-4;

export class Physics {
  constructor() { this.settled = false; this.quiet = 0; this.steps = 0; this.lastEnergy = 0; }
  wake() { this.settled = false; this.quiet = 0; }

  // nodes: [{ pos, vel, target, r, pinned }]; held: a node being dragged (moved by hand)
  step(nodes, held = null) {
    if (this.settled) return false;
    this.steps++;
    for (const n of nodes) {
      n._px = n.pos.x; n._py = n.pos.y; n._pz = n.pos.z;
      if (n === held || n.pinned) continue;
      n.vel.x = (n.vel.x + (n.target.x - n.pos.x) * SPRING) * DAMP;
      n.vel.y = (n.vel.y + (n.target.y - n.pos.y) * SPRING) * DAMP;
      n.vel.z = (n.vel.z + (n.target.z - n.pos.z) * SPRING) * DAMP;
      n.pos.x += n.vel.x; n.pos.y += n.vel.y; n.pos.z += n.vel.z;
    }
    collide(nodes, held);
    // velocity = how far each node really moved, so a node pressed against a neighbour
    // stops instead of pushing forever (this is what lets the map come to rest)
    let e = 0;
    for (const n of nodes) {
      if (n === held || n.pinned) { n.vel.x = n.vel.y = n.vel.z = 0; continue; }
      n.vel.x = n.pos.x - n._px; n.vel.y = n.pos.y - n._py; n.vel.z = n.pos.z - n._pz;
      e += n.vel.x * n.vel.x + n.vel.y * n.vel.y + n.vel.z * n.vel.z;
    }
    this.lastEnergy = e;
    if (e < REST && !held) { if (++this.quiet > 20) this.settled = true; } else this.quiet = 0;
    return true;
  }
}

export function collide(nodes, held = null) {
  if (nodes.length < 2) return;
  let maxR = 0;
  for (const n of nodes) maxR = Math.max(maxR, n.r);
  const cell = 2 * maxR + GAP, grid = new Map();
  const key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  for (const n of nodes) {
    const i = Math.floor(n.pos.x / cell), j = Math.floor(n.pos.y / cell), k = Math.floor(n.pos.z / cell);
    n._c = [i, j, k];
    const kk = key(i, j, k);
    let b = grid.get(kk); if (!b) grid.set(kk, (b = [])); b.push(n);
  }
  for (const a of nodes) {
    const [i, j, k] = a._c;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) for (let dk = -1; dk <= 1; dk++) {
      const b0 = grid.get(key(i + di, j + dj, k + dk));
      if (!b0) continue;
      for (const b of b0) {
        if (b === a || b._id <= a._id) continue;
        let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, dz = b.pos.z - a.pos.z;
        let len = Math.hypot(dx, dy, dz);
        const min = a.r + b.r + GAP;
        if (len >= min) continue;
        if (len < 1e-4) { dx = Math.sin(a._id * 12.9898 + b._id) || .3; dy = Math.cos(a._id * 78.233 + b._id) || .2; dz = .1; len = Math.hypot(dx, dy, dz); }
        const push = (min - len) / len * .5;
        const fa = a === held || a.pinned ? 0 : (b === held || b.pinned ? 2 : 1);
        const fb = b === held || b.pinned ? 0 : (a === held || a.pinned ? 2 : 1);
        a.pos.x -= dx * push * fa; a.pos.y -= dy * push * fa; a.pos.z -= dz * push * fa;
        b.pos.x += dx * push * fb; b.pos.y += dy * push * fb; b.pos.z += dz * push * fb;
      }
    }
  }
}
