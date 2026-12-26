// SPDX-License-Identifier: MPL-2.0
// Routes through the streets for the open.mp NPCs: the open.mp NPC component only wanders through the street nodes (NPC_PlayNode), it
// does not find the way from one place to another. The editor finds it here, over the same official files (NODES0.DAT to NODES63.DAT,
// served by /api/npc/nodes/<area>), and the route becomes the points of a NPC path (NPC_CreatePath / NPC_MoveByPath).
// Also reads the NPC recordings (.rec) to show their path in the 3D view.

const areas = new Map(); // area -> Promise<{ nodes, veh } | null>

// NODES<n>.DAT: header (nodes, vehicle nodes, ped nodes, navi nodes, links), nodes of 28 bytes (position in 1/8 m, first link, area,
// id, width, flood, flags: the low 4 bits are the number of links, bit 7 a way of the boats, over the water), navi nodes of 14 bytes (position, area, node, direction x and y,
// flags: bits 8-10 lanes on the left of the direction, 11-13 lanes on the right), links of 4 bytes (area, node), 768 bytes, then
// one navi link per link (2 bytes: navi node in the low 10 bits, its area in the high 6). The navi node of a road link says which way
// its traffic goes: the lanes counted on its left go along its direction and the ones on its right against it (checked on the divided
// roads of Los Santos: with this, the way back runs on the left of the way there, as in right-hand traffic).
export function parseArea(buf) {
  const v = new DataView(buf);
  if (buf.byteLength < 20) return null;
  const count = v.getUint32(0, true), veh = v.getUint32(4, true), navi = v.getUint32(12, true), nLinks = v.getUint32(16, true);
  const linkBase = 20 + count * 28 + navi * 14;
  if (linkBase + nLinks * 4 > buf.byteLength) return null;
  const naviBase = 20 + count * 28, naviLinkBase = linkBase + nLinks * 4 + 768;
  const navis = [];
  for (let i = 0; i < navi; i++) {
    const o = naviBase + i * 14, fl = v.getUint32(o + 10, true);
    navis.push({ dx: v.getInt8(o + 8), dy: v.getInt8(o + 9), left: (fl >> 8) & 7, right: (fl >> 11) & 7 });
  }
  const hasNaviLinks = naviLinkBase + nLinks * 2 <= buf.byteLength;
  const nodes = [];
  for (let i = 0; i < count; i++) {
    const o = 20 + i * 28;
    const first = v.getUint16(o + 16, true), flags = v.getUint32(o + 24, true), n = flags & 15;
    const links = [];
    for (let k = 0; k < n; k++) {
      const lo = linkBase + (first + k) * 4;
      if (lo + 4 > buf.byteLength) continue;
      const nl = hasNaviLinks ? v.getUint16(naviLinkBase + (first + k) * 2, true) : 0xFFFF;
      links.push([v.getUint16(lo, true), v.getUint16(lo + 2, true), nl >> 10, nl & 1023]);
    }
    nodes.push({ x: v.getInt16(o + 8, true) / 8, y: v.getInt16(o + 10, true) / 8, z: v.getInt16(o + 12, true) / 8, links, car: i < veh, water: (flags & 128) !== 0 });
  }
  return { nodes, veh, navis };
}

// Rejects when the file could not be read; a failed download is not kept, so the next call tries again
export function loadArea(a) {
  if (a < 0 || a > 63) return Promise.resolve(null);
  if (!areas.has(a)) {
    const p = fetch(`/api/npc/nodes/${a}`)
      .then(r => { if (!r.ok) throw new Error(`NODES${a}.DAT: HTTP ${r.status}`); return r.arrayBuffer(); })
      .then(b => { const d = parseArea(b); if (!d) throw new Error(`NODES${a}.DAT: unreadable`); return d; });
    areas.set(a, p);
    p.catch(() => { if (areas.get(a) === p) areas.delete(a); });
  }
  return areas.get(a);
}

export const areaOf = (x, y) => Math.min(7, Math.max(0, Math.floor((y + 3000) / 750))) * 8 + Math.min(7, Math.max(0, Math.floor((x + 3000) / 750)));

// The pieces of road (each link between two vehicle nodes, each way) at (x, y, z), the nearest first: the point of the piece nearest to
// the place, how far it is (d, on the map), half the width of the road there and whether that way goes against its traffic. z: null when
// only the place on the map is known (the radar). far: only the pieces up to this far
const LANE = 5.4; // m: a lane of the game
function roadPieces(loaded, p, far = Infinity) {
  const out = [];
  for (const [area, d] of loaded) {
    for (let i = 0; i < d.nodes.length; i++) {
      const n = d.nodes[i];
      if (!n.car || n.water) continue;
      for (const [la, li, na, ni] of n.links) {
        const m = loaded.get(la)?.nodes[li];
        if (!m?.car || m.water) continue;
        const dx = m.x - n.x, dy = m.y - n.y, l2 = dx * dx + dy * dy;
        const f = l2 ? Math.max(0, Math.min(1, ((p.x - n.x) * dx + (p.y - n.y) * dy) / l2)) : 0;
        const q = { x: n.x + dx * f, y: n.y + dy * f, z: n.z + (m.z - n.z) * f }, off = Math.hypot(q.x - p.x, q.y - p.y);
        if (off > far) continue;
        const nv = loaded.get(na)?.navis[ni], along = nv ? dx * nv.dx + dy * nv.dy >= 0 : true;
        out.push({ from: area * 65536 + i, to: la * 65536 + li, dx, dy, dz: m.z - n.z, ax: n.x, ay: n.y, az: n.z, len: Math.sqrt(l2), f, ...q, d: off, rank: Math.hypot(off, p.z === null || p.z === undefined ? 0 : (q.z - p.z) * 2),
          half: Math.max(1, nv ? nv.left + nv.right : 0) * LANE / 2, against: !!nv && (nv.left || nv.right) > 0 && (along ? nv.left : nv.right) === 0 });
      }
    }
  }
  return out.sort((u, v) => u.rank - v.rank);
}

// The point in the middle of the street nearest to a place: { x, y, z, d (how far, on the map), half (half the width of the road) }, or
// null where there is none near
export async function nearestStreet(x, y, z = null) {
  const s = roadPieces(await areasAround(x, y), { x, y, z })[0];
  return s ? { x: s.x, y: s.y, z: s.z, d: s.d, half: s.half } : null;
}
// All the pieces of street up to `reach` m from a place, each one once: [{ x, y, z, dx, dy, dz (from one end to the other), len, half }]
export async function streetPieces(x, y, reach) {
  const out = new Map();
  for (const s of roadPieces(await areasAround(x, y), { x, y, z: null }, reach)) {
    const key = s.from < s.to ? `${s.from}-${s.to}` : `${s.to}-${s.from}`, was = out.get(key);
    if (was) was.half = Math.max(was.half, s.half); else out.set(key, { x: s.ax, y: s.ay, z: s.az, dx: s.dx, dy: s.dy, dz: s.dz, len: s.len, half: s.half });
  }
  return [...out.values()];
}
// The block of streets a place is in: the shortest way by the streets that goes around it, or null when there is none near. As [{ x, y, z }]: the middle of its longest
// straight, and from there a point at each bend.
// Of a place on a street it is the shorter one of the blocks at its two sides. Only streets that really meet count: one that goes over another does not turn into it
const BLOCK_REACH = 450, BLOCK_LONG = 3000, BLOCK_SHORT = 150;
export async function blockAround(x, y) {
  const loaded = await areasAround(x, y), at = new Map(), next = new Map(), edges = [];
  for (const [area, d] of loaded) for (let i = 0; i < d.nodes.length; i++) {
    const n = d.nodes[i], u = area * 65536 + i;
    if (!n.car || n.water || Math.hypot(n.x - x, n.y - y) > BLOCK_REACH) continue;
    for (const [la, li] of n.links) {
      const m = loaded.get(la)?.nodes[li], v = la * 65536 + li;
      if (!m?.car || m.water || u === v || Math.hypot(m.x - x, m.y - y) > BLOCK_REACH || next.get(u)?.has(v)) continue;
      at.set(u, n); at.set(v, m);
      const long = Math.hypot(m.x - n.x, m.y - n.y);
      for (const [p, q] of [[u, v], [v, u]]) { if (!next.has(p)) next.set(p, new Map()); next.get(p).set(q, long); }
      edges.push([u, v]);
    }
  }
  // the shortest way around one place: a line goes from it to the east, and a way that crosses it an odd number of times has the place inside
  const around = (cx, cy, most) => {
    const cuts = (u, v) => { const a = at.get(u), b = at.get(v); return (a.y > cy) !== (b.y > cy) && cx < (b.x - a.x) * (cy - a.y) / (b.y - a.y) + a.x; };
    let best = null;
    for (const [from, to] of edges) {
      if (!cuts(from, to)) continue;
      const far = new Map([[from * 2, 0]]), back = new Map(), heap = [[0, from * 2]], done = new Set();
      while (heap.length) {
        // (a heap: the smallest at the top)
        const [d, k] = heap[0], last = heap.pop();
        if (heap.length) { heap[0] = last; for (let i = 0; ;) { let j = i * 2 + 1; if (j >= heap.length) break; if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++; if (heap[i][0] <= heap[j][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } }
        if (done.has(k)) continue;
        done.add(k);
        if (d >= (best?.long ?? most)) break;
        if (k === from * 2 + 1) { const out = []; for (let q = k; q !== from * 2; q = back.get(q)) out.push(at.get((q - q % 2) / 2)); best = { out: out.reverse(), long: d }; break; }
        const u = (k - k % 2) / 2;
        for (const [v, long] of next.get(u)) {
          const q = v * 2 + (k % 2 ^ +cuts(u, v)), e = d + long;
          if (e >= (far.get(q) ?? Infinity)) continue;
          far.set(q, e); back.set(q, k); heap.push([e, q]);
          for (let i = heap.length - 1; i > 0;) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; }
        }
      }
    }
    return best;
  };
  let near = null;
  for (const [u, v] of edges) {
    const a = at.get(u), b = at.get(v), dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy) || 1, f = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / long ** 2)), d = Math.hypot(a.x + dx * f - x, a.y + dy * f - y);
    if (d < (near?.d ?? 7)) near = { d, x: a.x + dx * f, y: a.y + dy * f, ox: -dy / long, oy: dx / long };
  }
  let got = null;
  for (const [cx, cy] of near ? [1, -1].map(k => [near.x + near.ox * 9 * k, near.y + near.oy * 9 * k]) : [[x, y]]) { const one = around(cx, cy, got?.long ?? BLOCK_LONG); if (one) got = one; }
  if (!got || got.long < BLOCK_SHORT) return null;
  const l = got.out, n = l.length, dir = (a, b) => Math.atan2(b.y - a.y, b.x - a.x), len = (i) => Math.hypot(l[(i + 1) % n].x - l[i].x, l[(i + 1) % n].y - l[i].y);
  const bends = l.map((p, i) => i).filter(i => { const k = dir(l[i], l[(i + 1) % n]) - dir(l[(i + n - 1) % n], l[i]); return Math.abs(Math.atan2(Math.sin(k), Math.cos(k))) > 0.3; });
  if (bends.length < 3) return null;
  let from = 0, most = 0;
  bends.forEach((b, i) => { let s = 0; for (let k = b; k !== bends[(i + 1) % bends.length]; k = (k + 1) % n) s += len(k); if (s > most) { most = s; from = i; } });
  let k = bends[from], left = most / 2;
  while (left > len(k)) { left -= len(k); k = (k + 1) % n; }
  const a = l[k], b = l[(k + 1) % n], f = left / (len(k) || 1), mid = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
  return [mid, ...bends.slice(from + 1).concat(bends.slice(0, from + 1)).map(i => ({ x: l[i].x, y: l[i].y, z: l[i].z }))];
}
async function areasAround(x, y) {
  const loaded = new Map(), gx = Math.floor((x + 3000) / 750), gy = Math.floor((y + 3000) / 750);
  const want = [];
  for (let j = Math.max(0, gy - 1); j <= Math.min(7, gy + 1); j++) for (let i = Math.max(0, gx - 1); i <= Math.min(7, gx + 1); i++) want.push(j * 8 + i);
  await Promise.all(want.map(async (id) => { const d = await loadArea(id).catch(() => null); if (d) loaded.set(id, d); }));
  return loaded;
}

// The middle line of the street nearest to a place, up to `reach` m from it to each side, going straight on at the crossings: { d (how far the place is
// from it), points: [{ x, y, z, half (half the width of the road), cross (streets meet there) }] }, or null where there is none
const TURN = Math.cos(50 * Math.PI / 180);        // (more than this is another street)
export async function streetLine(x, y, z, reach) {
  const loaded = await areasAround(x, y), s = roadPieces(loaded, { x, y, z })[0];
  if (!s) return null;
  const node = (k) => loaded.get(Math.floor(k / 65536))?.nodes[k % 65536], halfOf = (l) => { const nv = loaded.get(l[2])?.navis[l[3]]; return Math.max(1, nv ? nv.left + nv.right : 0) * LANE / 2; };
  const walk = (from, to) => {
    const out = [], been = new Set([from]);
    let was = node(from), k = to, half = s.half;
    while (!been.has(k)) {
      const n = node(k);
      if (!n) break;
      been.add(k);
      const roads = n.links.filter(l => { const m = loaded.get(l[0])?.nodes[l[1]]; return m?.car && !m.water; });
      out.push({ x: n.x, y: n.y, z: n.z, half, cross: roads.length > 2 });
      if (Math.hypot(n.x - s.x, n.y - s.y) > reach) break;
      const dx = n.x - was.x, dy = n.y - was.y, len = Math.hypot(dx, dy) || 1;
      let best = null, straight = TURN;
      for (const l of roads) {
        const id = l[0] * 65536 + l[1], m = node(id), ex = m.x - n.x, ey = m.y - n.y, c = (dx * ex + dy * ey) / (len * (Math.hypot(ex, ey) || 1));
        if (!been.has(id) && c > straight) { straight = c; best = [id, halfOf(l)]; }
      }
      if (!best) break;
      was = n; [k, half] = best;
    }
    return out;
  };
  return { d: s.d, points: [...walk(s.to, s.from).reverse(), { x: s.x, y: s.y, z: s.z, half: s.half, here: true }, ...walk(s.from, s.to)] };
}

// The way through some points ({ x, y, z }) by the streets of the game (or by the sidewalks): { pts, missed: how many stretches have no way there and go straight }
export async function streetWay(points, roads) {
  const all = [];
  let missed = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = await streetRoute(points[i - 1], points[i], roads, 0).catch(() => null);
    if (!seg?.length) missed++;
    all.push(...(seg?.length ? seg : [points[i - 1], points[i]]));
  }
  return { pts: all.filter((p, i) => !i || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y, p.z - all[i - 1].z) > 0.05), missed };
}

// The route from a to b ({x, y, z}) through the streets: car = vehicle nodes (roads), else ped nodes (sidewalks, paths).
// middle: the route of the roads starts and ends at the points in the middle of the road nearest to a and b (or on the other side of the
// same avenue, when that saves more than CROSS meters of going round), not at the nearest nodes, which may be of another street.
// Returns the points (z at the height of a character) or null when there is no way.
const OTHER_SIDE = 20, CROSS = 300; // m (OTHER_SIDE: how much farther than the nearest road the other side of the same avenue may be)
export async function streetRoute(a, b, car, lane = 0, middle = false) {
  car = !!car;
  const ax = Math.floor((a.x + 3000) / 750), ay = Math.floor((a.y + 3000) / 750), bx = Math.floor((b.x + 3000) / 750), by = Math.floor((b.y + 3000) / 750);
  const want = [];
  for (let gy = Math.max(0, Math.min(ay, by) - 1); gy <= Math.min(7, Math.max(ay, by) + 1); gy++) {
    for (let gx = Math.max(0, Math.min(ax, bx) - 1); gx <= Math.min(7, Math.max(ax, bx) + 1); gx++) want.push(gy * 8 + gx);
  }
  const loaded = new Map();
  await Promise.all(want.map(async (id) => { const d = await loadArea(id).catch(() => null); if (d) loaded.set(id, d); }));
  if (!loaded.size) return null;
  const isType = (area, i) => { const d = loaded.get(area); return !!d && d.nodes[i]?.car === car; };
  const nearest = (p) => {
    let best = null, bd = Infinity;
    for (const [area, d] of loaded) {
      for (let i = 0; i < d.nodes.length; i++) {
        const n = d.nodes[i];
        if (n.car !== car) continue;
        const dd = (n.x - p.x) ** 2 + (n.y - p.y) ** 2 + ((n.z - p.z) * 2) ** 2;
        if (dd < bd) { bd = dd; best = [area, i]; }
      }
    }
    return best;
  };
  const sides = (p) => { // the pieces of the road of the place: both ways, and the other side of an avenue
    const all = roadPieces(loaded, p), n = all[0];
    return all.filter(q => q.rank <= n.rank + OTHER_SIDE && Math.abs(q.z - n.z) < 4
      && (q.rank - n.rank < 0.01 || Math.abs(q.dx * n.dx + q.dy * n.dy) > 0.9 * q.len * n.len))
      .map(q => ({ ...q, extra: q.rank - n.rank < 0.01 ? 0 : CROSS + q.d * 3 }));
  };
  const from = middle ? sides(a) : null, into = middle ? sides(b) : null;
  const s = !middle && nearest(a), g = !middle && nearest(b);
  if (middle ? !from.length || !into.length : !s || !g) return null;
  const key = (area, i) => area * 65536 + i;
  const END = -1, START = -2; // the end in the middle of a road, and the places the route may start from (START, START - 1...)
  let end = null;
  const node = (k) => (k >= 0 ? loaded.get(Math.floor(k / 65536))?.nodes[k % 65536] : k === END ? end : from[START - k]);
  const goal = middle ? b : node(key(...g)), sk = middle ? START : key(...s), gk = middle ? END : key(...g);
  const h = (n) => Math.hypot(n.x - goal.x, n.y - goal.y, n.z - goal.z);
  // A* with a binary heap
  const open = middle ? [] : [[h(node(sk)), sk]], gScore = new Map([[sk, 0]]), came = new Map(), closed = new Set(), twoWayTo = new Map();
  const push = (e) => { open.push(e); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
  const reach = (k, prev, cost, to) => {
    if (cost >= (gScore.get(k) ?? Infinity)) return;
    if (k === END) end = to;
    gScore.set(k, cost); came.set(k, prev); push([cost + (k === END ? 0 : h(node(k))), k]);
  };
  const price = (q, m) => m * (q.against ? 8 : 1); // (as in the links below)
  const lastTo = new Map(); // node -> the pieces of road that go from it to the end
  if (middle) {
    for (const q of into) { if (!lastTo.has(q.from)) lastTo.set(q.from, []); lastTo.get(q.from).push(q); }
    from.forEach((q, i) => {
      reach(q.to, START - i, q.extra + price(q, q.len * (1 - q.f)));
      for (const e of into) if (e.from === q.from && e.to === q.to && e.f >= q.f) reach(END, START - i, q.extra + e.extra + price(q, q.len * (e.f - q.f)), e);
    });
  }
  let found = false, steps = 0;
  while (open.length && steps++ < 400000) {
    const [, k] = pop();
    if (k === gk) { found = true; break; }
    if (closed.has(k)) continue;
    closed.add(k);
    const n = node(k);
    for (const e of lastTo.get(k) || []) reach(END, k, gScore.get(k) + e.extra + price(e, e.len * e.f), e);
    for (const [la, li, na, ni] of n.links) {
      if (!loaded.has(la) || !isType(la, li)) continue;
      const nk = key(la, li), m = node(nk);
      if (!m || closed.has(nk)) continue;
      let twoWay = true, against = false;
      const nv = car ? loaded.get(na)?.navis[ni] : null;
      if (nv && (nv.left || nv.right)) {
        const along = (m.x - n.x) * nv.dx + (m.y - n.y) * nv.dy >= 0;
        // Against the traffic of a one-way road: allowed only when there is no other way (it costs much more)
        if ((along ? nv.left : nv.right) === 0) against = true; // measured on the divided roads of Los Santos
        twoWay = nv.left > 0 && nv.right > 0;
      }
      const gs = gScore.get(k) + Math.hypot(m.x - n.x, m.y - n.y, m.z - n.z) * (against ? 8 : 1);
      if (gs < (gScore.get(nk) ?? Infinity)) { gScore.set(nk, gs); came.set(nk, k); twoWayTo.set(nk, twoWay); push([gs + h(m), nk]); }
    }
  }
  if (!found) return null;
  const path = [];
  for (let k = gk; k !== undefined; k = came.get(k)) path.push({ ...node(k), twoWay: twoWayTo.get(k) ?? twoWayTo.get(came.get(k) === undefined ? k : k) ?? true });
  path.reverse();
  if (path.length > 1) path[0].twoWay = path[1].twoWay;
  return simplify(keepRight(path, car ? lane : 0)).map(p => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3), z: +(p.z + 1).toFixed(3) }));
}

// ---------------------------------------------------------------------------  streets of an area
// "Walk the streets" inside a radius or an area: the native wander (NPC_PlayNode) follows the middle of the road, places the NPC on
// the street point (a teleport) and cannot be kept inside an area. Inside a limit the editor gives the NPC the street graph of that
// place: points, and from each one the ways it can go (to which point and the side offset of the lane: a driver keeps to the right
// on a road with traffic both ways and never goes against a one-way road). The NPC wanders over it point by point (NPC paths).
// Only the part where it can always go on and come back is kept (strongly connected), so it never gets stuck at a one-way exit.
export const MAX_STREET_NODES = 1500;

// The place a NPC wanders around: its vehicle when it drives one
export function npcHome(a, project) {
  const v = a.npc?.vehicle && (project?.vehicles || []).find(x => x.uid === a.npc.vehicle.uid);
  return v ? { x: v.x, y: v.y, z: v.z } : { x: a.x, y: a.y, z: a.z };
}
export const npcDrives = (a) => !!a.npc?.vehicle && a.npc.vehicle.seat === 0;

// What the graph of a NPC depends on (null = the NPC needs none)
export function streetsKey(a, project) {
  const n = a.npc;
  if (!n || n.mode !== 'wander' || n.wanderLimit === 'free') return null;
  if (n.wanderLimit === 'radius' && !(n.wanderRadius > 0)) return null;
  if (n.wanderLimit === 'area' && !n.area) return null;
  const h = npcHome(a, project), car = npcDrives(a), r = (v) => Math.round(v * 2) / 2;
  return JSON.stringify(n.wanderLimit === 'area' ? ['a', n.area.x1, n.area.y1, n.area.x2, n.area.y2, car, car ? n.lane : 0, r(h.x), r(h.y)]
    : ['r', n.wanderRadius, r(h.x), r(h.y), car, car ? n.lane : 0]);
}

export async function streetGraph(a, project) {
  const n = a.npc, h = npcHome(a, project), car = npcDrives(a), lane = car ? n.lane : 0;
  const rect = n.wanderLimit === 'area'
    ? { x1: Math.min(n.area.x1, n.area.x2), y1: Math.min(n.area.y1, n.area.y2), x2: Math.max(n.area.x1, n.area.x2), y2: Math.max(n.area.y1, n.area.y2) }
    : { x1: h.x - n.wanderRadius, y1: h.y - n.wanderRadius, x2: h.x + n.wanderRadius, y2: h.y + n.wanderRadius };
  const inside = n.wanderLimit === 'area' ? (p) => p.x >= rect.x1 && p.x <= rect.x2 && p.y >= rect.y1 && p.y <= rect.y2
    : (p) => Math.hypot(p.x - h.x, p.y - h.y) <= n.wanderRadius;
  const ids = [];
  for (let gy = areaOf(0, rect.y1) >> 3; gy <= areaOf(0, rect.y2) >> 3; gy++) {
    for (let gx = areaOf(rect.x1, 0) & 7; gx <= (areaOf(rect.x2, 0) & 7); gx++) ids.push(gy * 8 + gx);
  }
  const loaded = new Map();
  await Promise.all(ids.map(async (id) => { const d = await loadArea(id); if (d) loaded.set(id, d); }));
  // The street points inside the limit
  const index = new Map(), nodes = [];
  for (const [area, d] of loaded) {
    for (let i = 0; i < d.nodes.length; i++) if (d.nodes[i].car === car && inside(d.nodes[i])) { index.set(area * 65536 + i, nodes.length); nodes.push({ ...d.nodes[i], area, i }); }
  }
  // The ways out of each one (not against a one-way road), with the lane offset
  const adj = nodes.map((nd) => {
    const out = [];
    for (const [la, li, na, ni] of nd.links) {
      const j = index.get(la * 65536 + li);
      if (j === undefined) continue;
      const m = nodes[j];
      let twoWay = true;
      const nv = car ? loaded.get(na)?.navis[ni] : null;
      if (nv && (nv.left || nv.right)) {
        const along = (m.x - nd.x) * nv.dx + (m.y - nd.y) * nv.dy >= 0;
        if ((along ? nv.left : nv.right) === 0) continue;
        twoWay = nv.left > 0 && nv.right > 0;
      }
      let ox = 0, oy = 0;
      if (lane > 0 && twoWay) {
        const dx = m.x - nd.x, dy = m.y - nd.y, len = Math.hypot(dx, dy) || 1;
        ox = dy / len * lane; oy = -dx / len * lane;
      }
      out.push([j, ox, oy]);
    }
    return out;
  });
  // Strongly connected parts: keeps the one nearest to the NPC (or the biggest, when that one is tiny)
  const N = nodes.length;
  if (!N) return { nodes: [], adj: [] };
  const all = Array.from({ length: N }, (_, i) => i);
  const nearest = (list) => {
    let near = list[0], nd = Infinity;
    for (const i of list) { const p = nodes[i], d = Math.hypot(p.x - h.x, p.y - h.y, (p.z - h.z) * 2); if (d < nd) { nd = d; near = i; } }
    return near;
  };
  // The part to keep among the points of `list` (only the ways between them count)
  const pick = (list) => {
    const { comp, sizes } = strongParts(list, adj);
    let keep = comp.get(nearest(list));
    if (sizes[keep] < 8) keep = sizes.indexOf(Math.max(...sizes));
    return list.filter(i => comp.get(i) === keep);
  };
  let members = pick(all);
  const cut = members.length > MAX_STREET_NODES;
  if (cut) {
    // Too many: the points nearest to the NPC along the streets (a walk outwards from its nearest point), then again only the part
    // where it can always go on and come back, so no point is left without a way out (the NPC would stop there)
    const inPart = new Set(members), start = nearest(members), taken = new Set([start]), queue = [start];
    for (let q = 0; q < queue.length && taken.size < MAX_STREET_NODES; q++) {
      for (const [j] of adj[queue[q]]) {
        if (taken.size >= MAX_STREET_NODES) break;
        if (inPart.has(j) && !taken.has(j)) { taken.add(j); queue.push(j); }
      }
    }
    members = pick([...taken].sort((x, y) => x - y));
  }
  const remap = new Map();
  members.forEach((i) => remap.set(i, remap.size));
  const r2 = (v) => Math.round(v * 100) / 100;
  const outNodes = [], outAdj = [];
  for (const [i] of remap) {
    outNodes.push([r2(nodes[i].x), r2(nodes[i].y), r2(nodes[i].z + 1)]);
    outAdj.push(adj[i].filter(([j]) => remap.has(j)).map(([j, ox, oy]) => [remap.get(j), r2(ox), r2(oy)]));
  }
  return { nodes: outNodes, adj: outAdj, cut };
}

// Strongly connected parts (Kosaraju) of the points of `list` over the ways between them: comp (point -> part), sizes (of each part)
function strongParts(list, adj) {
  const inList = new Set(list), order = [], seen = new Set();
  const out = (u) => adj[u].filter(([v]) => inList.has(v));
  for (const s of list) {
    if (seen.has(s)) continue;
    const stack = [[s, out(s), 0]]; seen.add(s);
    while (stack.length) {
      const top = stack[stack.length - 1], e = top[1][top[2]++];
      if (e) { if (!seen.has(e[0])) { seen.add(e[0]); stack.push([e[0], out(e[0]), 0]); } } else { order.push(top[0]); stack.pop(); }
    }
  }
  const radj = new Map(list.map(i => [i, []]));
  for (const u of list) for (const [v] of out(u)) radj.get(v).push(u);
  const comp = new Map(), sizes = [];
  for (let i = order.length - 1; i >= 0; i--) {
    const s = order[i];
    if (comp.has(s)) continue;
    const c = sizes.length, stack = [s];
    comp.set(s, c); let size = 0;
    while (stack.length) { const u = stack.pop(); size++; for (const v of radj.get(u)) if (!comp.has(v)) { comp.set(v, c); stack.push(v); } }
    sizes.push(size);
  }
  return { comp, sizes };
}

// Keys of the graphs whose street files could not be read (the inspector says so instead of trying again at every redraw)
const failedKeys = new Set();
export const streetsFailed = (key) => failedKeys.has(key);

// Brings the street graphs of the NPCs of these projects (a project or a list of them) up to date: only the ones whose key is stale
// (the NPC moved, its radius, area, vehicle or lane changed, or the project was imported). Awaited before a test and an export.
// A graph is kept only when every street file was read: after a failed download the NPC has none and the next call tries again.
export async function refreshNpcStreets(projects) {
  let changed = false;
  for (const p of Array.isArray(projects) ? projects : [projects]) {
    if (!p || p.mode === 'sp') continue;
    for (const a of p.actors || []) {
      const key = streetsKey(a, p);
      if (!key) { if (a.npc?.streets) { a.npc.streets = null; changed = true; } continue; }
      if (a.npc.streets?.key === key) continue;
      try {
        a.npc.streets = { key, ...(await streetGraph(a, p)) };
        failedKeys.delete(key);
      } catch (err) {
        console.warn('NPC streets', err);
        a.npc.streets = null;
        failedKeys.add(key);
      }
      changed = true;
    }
  }
  return changed;
}

// The vehicle nodes run along the middle of the road: on a road with traffic both ways a driver keeps to its lane, `lane` metres to the
// right of the way it goes; a one-way road keeps the middle (at a bend, the offset follows the mean of the two directions)
function keepRight(pts, lane) {
  if (!lane || pts.length < 2) return pts;
  return pts.map((p, i) => {
    if (p.twoWay === false) return p;
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    return { x: p.x + dy * lane, y: p.y - dx * lane, z: p.z };
  });
}

// Keeps the points where the way turns (straight runs become one segment, at most 60 m long)
function simplify(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
    const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    const turn = lu > 0 && lv > 0 ? Math.abs(ux * vy - uy * vx) / (lu * lv) : 0;
    if (turn > 0.08 || Math.abs(c.z - a.z) > 2.5 || Math.hypot(c.x - a.x, c.y - a.y) > 60) out.push(b);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------------------------------------------------------------------------  recordings
// .rec (SA-MP / open.mp NPC recording): version (1000), type (1 driver, 2 on foot), then frames of time + sync data:
// on foot 4 + 68 bytes (position after the keys, at +10), driver 4 + 63 bytes (position after the vehicle, keys and rotation, at +28)
export function parseRec(base64) {
  try {
    const bin = atob(base64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const v = new DataView(u.buffer);
    if (u.length < 8) return null;
    const type = v.getInt32(4, true), size = type === 1 ? 67 : 72, at = type === 1 ? 28 : 10;
    const pts = [];
    for (let o = 8; o + size <= u.length; o += size) {
      pts.push({ t: v.getUint32(o, true), x: v.getFloat32(o + at, true), y: v.getFloat32(o + at + 4, true), z: v.getFloat32(o + at + 8, true) });
    }
    const ok = pts.length && pts.every(p => Number.isFinite(p.x) && Math.abs(p.x) < 20000 && Math.abs(p.y) < 20000);
    return ok ? { type: type === 1 ? 'driver' : 'onfoot', points: pts, duration: pts[pts.length - 1].t - pts[0].t } : null;
  } catch { return null; }
}
