// SPDX-License-Identifier: MPL-2.0
// The streets of the game as one network (Singleplayer): the points and the stretches between them of the 64 NODES files (formats/pathNodes.js) with
// what the project changed on top. The project keeps only the differences (project.traffic), so the files come out again from the ones of the game:
//   { base, nodes: { id: null | { what changed } }, links: { 'a|b': null | { go, back, mid, light } } }
// id: "area.place" of a point of the game, or "n..." of a new one, which has everything that is not the default (see NODE); fit: put on the surface
// by Fit to the surface (it is shown apart). null: taken away. A stretch
// goes by its two points in the order of its key: go and back are the lanes from a to b and from b to a, mid what divides them (m) and light the traffic
// light (1 opens north-south, 2 east-west; positive at b, negative at a). base: a print of the files the ids belong to.
import { parsePathNodes, writePathNodes, parseRoadblocks, writeRoadblocks, areaAt, AREAS, MAX_LANE_RECORDS, MAX_ROADBLOCKS } from '../formats/pathNodes.js';

export const LANE = 5.4;                          // m: a lane of the game
export const MAX_LANES = 3;                       // each way (the game has up to 2; its files take 7)
export const MAX_WAYS = 8;                        // streets that meet in one point (the files take 15)
export const EDGE = 4000;                         // m: the farthest place a point of the files can be is 4096 m
export const TYPES = ['car', 'boat', 'ped'];
const NODE = { off: false, highway: false, police: false, parking: false, amount: 15 };
const LINK = { go: 1, back: 1, mid: 0, light: 0 };
const GRID = 50, LGRID = 60, NEAR_END = 4;        // m: cells of the points and of the stretches; a crossing this near a point is at the point
const MANY = 300;                                 // changed points or stretches from which they are looked for in cells

export const eighth = (v) => Math.round(v * 8) / 8;   // (what the files can keep)
export const emptyTraffic = () => ({ base: '', nodes: {}, links: {} });
export const trafficCount = (t) => Object.keys(t?.nodes || {}).length + Object.keys(t?.links || {}).length;
export const keyOf = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const isGame = (id) => id[0] !== 'n';
let last = 0;
const newId = () => { last = Math.max(last + 1, Date.now()); return 'n' + last.toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0'); };

// What a project file brings, with only what makes sense (a file may come from anywhere)
export function makeTraffic(data) {
  const out = emptyTraffic(), num = (v, lo, hi) => Math.max(lo, Math.min(hi, +v || 0)), ok = /^(?:\d{1,2}\.\d{1,5}|n[0-9a-z]{4,20})$/;
  if (!data || typeof data !== 'object') return out;
  out.base = String(data.base || '').slice(0, 20);
  for (const [id, n] of Object.entries(data.nodes || {})) {
    if (!ok.test(id)) continue;
    if (n === null) { if (isGame(id)) out.nodes[id] = null; continue; }
    if (typeof n !== 'object') continue;
    const o = {};
    if (!isGame(id)) o.type = TYPES.includes(n.type) ? n.type : 'car';
    for (const k of ['x', 'y', 'z']) if (Number.isFinite(n[k]) || !isGame(id)) o[k] = eighth(num(n[k], -EDGE, EDGE));
    for (const k of ['off', 'highway', 'police', 'parking']) if (typeof n[k] === 'boolean') o[k] = n[k];
    if (Number.isFinite(n.amount)) o.amount = Math.round(num(n.amount, 0, 15));
    if (n.fit === true && Object.keys(o).length) o.fit = true;
    if (Object.keys(o).length) out.nodes[id] = o;
  }
  for (const [key, l] of Object.entries(data.links || {})) {
    const [a, b, more] = key.split('|');
    if (more !== undefined || !ok.test(a || '') || !ok.test(b || '') || a >= b) continue;
    if (l === null) { if (isGame(a) && isGame(b)) out.links[key] = null; continue; }
    if (typeof l !== 'object') continue;
    out.links[key] = { go: Math.round(num(l.go, 0, 7)), back: Math.round(num(l.back, 0, 7)), mid: eighth(num(l.mid, 0, 31)), light: Math.round(num(l.light, -2, 2)) };
  }
  return out;
}

// The points have the numbers of the files they were made over: the ones made over other files would change other streets
export const sameTraffic = (here, other) => !trafficCount(here) || !trafficCount(other) || !here.base || !other.base || here.base === other.base;
// The network of another project on top of this one (what is already changed here stays). Over other files: it is left out (see sameTraffic)
export function mergeTraffic(here, other) {
  if (!trafficCount(other) || !sameTraffic(here, other)) return here;
  const out = makeTraffic(JSON.parse(JSON.stringify(here))), from = makeTraffic(other);
  if (!out.base || !trafficCount(here)) out.base = from.base;
  for (const k of ['nodes', 'links']) for (const [id, v] of Object.entries(from[k])) if (!(id in out[k])) out[k][id] = v;
  return out;
}

// The files of the game that the changes touch at least (names in lower case)
export function trafficFiles(traffic) {
  const out = new Set(), area = (id) => { if (isGame(id)) out.add(`nodes${id.split('.')[0]}.dat`); };
  if (!trafficCount(traffic)) return out;
  for (const [id, n] of Object.entries(traffic.nodes)) {
    area(id);
    if (n && 'x' in n && 'y' in n) out.add(`nodes${areaAt(n.x, n.y)}.dat`);
    if (n === null || n.police !== undefined) out.add('roadblox.dat');
  }
  for (const key of Object.keys(traffic.links)) key.split('|').forEach(area);
  return out;
}

const sameNode = (a, b) => ['x', 'y', 'z', ...Object.keys(NODE)].every(k => a[k] === b[k]);
const sameLink = (a, b) => Object.keys(LINK).every(k => a[k] === b[k]);
const cellKey = (x, y, size) => Math.floor(x / size) * 4096 + Math.floor(y / size);
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// Where two stretches cross on the map: { x, y, z (of the first one), f (how far along it), dz (how much higher the first one is) }, or null
export function crossing(a, b, c, d) {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y, det = rx * sy - ry * sx;
  if (Math.abs(det) < 1e-6) return null;
  const f = ((c.x - a.x) * sy - (c.y - a.y) * sx) / det, g = ((c.x - a.x) * ry - (c.y - a.y) * rx) / det;
  if (f < 0 || f > 1 || g < 0 || g > 1) return null;
  const z = a.z + (b.z - a.z) * f;
  return { x: a.x + rx * f, y: a.y + ry * f, z, f, dz: z - (c.z + (d.z - c.z) * g) };
}

// The point of the stretch a-b nearest to p on the map: { f, x, y, z, d }
export function footOn(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy, f = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  const x = a.x + dx * f, y = a.y + dy * f;
  return { f, x, y, z: a.z + (b.z - a.z) * f, d: Math.hypot(x - p.x, y - p.y) };
}

// Half the width of the road of a stretch (m)
export const halfWidth = (l) => (l.go && l.back ? l.mid / 2 + Math.max(l.go, l.back) * LANE : Math.max(1, l.go + l.back) * LANE / 2);

// How far to the right of the middle of the road each lane of one way is (m), as the game counts them
export function laneOffsets(l, from) {
  const here = from === l.a ? l.go : l.back, other = from === l.a ? l.back : l.go;
  return Array.from({ length: here }, (_, k) => (other ? l.mid / 2 + (k + 0.5) * LANE : (k + 0.5 - here / 2) * LANE));
}

export class TrafficNet {
  constructor(files) {
    this.files = files;                           // what parsePathNodes gave for each area
    this.baseNodes = new Map(); this.baseLinks = new Map(); this.baseAdj = new Map();
    this.grid = new Map(); this.linkGrid = new Map();
    let h = 0x811c9dc5;
    const mix = (n) => { h ^= n; h = Math.imul(h, 0x01000193) >>> 0; };
    files.forEach((file, area) => {
      mix(file.nodes.length); mix(file.veh); mix(file.lanes.length);
      file.nodes.forEach((p, i) => {
        const id = `${area}.${i}`, fl = p.flags, place = (fl >> 20) & 15;
        const n = { id, type: i >= file.veh ? 'ped' : fl & 128 ? 'boat' : 'car', x: p.x / 8, y: p.y / 8, z: p.z / 8, off: !!(fl & 32), highway: !!(fl & 0x2000), police: !!(fl & 64), parking: place === 2, amount: (fl >> 16) & 15 };
        mix(p.x); mix(p.y);
        this.baseNodes.set(id, n); this.baseAdj.set(id, []);
        this.put(this.grid, cellKey(n.x, n.y, GRID), id);
      });
    });
    files.forEach((file, area) => file.nodes.forEach((p, i) => {
      for (const t of p.links) {
        if (t.area < area || (t.area === area && t.id < i)) continue;         // (each one once, from the point that comes first)
        const low = `${area}.${i}`, high = `${t.area}.${t.id}`, key = keyOf(low, high);
        if (this.baseLinks.has(key) || !this.baseNodes.has(high)) continue;
        const l = { key, a: low < high ? low : high, b: low < high ? high : low, go: 1, back: 1, mid: 0, light: 0, lane: null };
        const rec = i < file.veh ? files[t.laneArea]?.lanes[t.lane] : null;
        if (rec) {                                                             // (it points to the one that comes first)
          const toLow = (rec.flags >> 8) & 7, toHigh = (rec.flags >> 11) & 7, phase = (rec.flags >> 16) & 3, atLow = !!(rec.flags & 0x4000);
          l.go = l.a === low ? toHigh : toLow; l.back = l.a === low ? toLow : toHigh;
          l.mid = (rec.flags & 255) / 8;
          l.light = phase ? (atLow === (l.b === low) ? phase : -phase) : 0;
          l.lane = [t.laneArea, t.lane];
        }
        this.baseLinks.set(key, l);
        this.baseAdj.get(low).push(l); this.baseAdj.get(high).push(l);
        this.gridLink(l, (id) => this.baseNodes.get(id), this.linkGrid);
      }
    }));
    this.print = h.toString(36);
    this.setDiff(emptyTraffic());
  }

  put(map, key, v) { const list = map.get(key); if (list) list.push(v); else map.set(key, [v]); }
  gridLink(l, nodeOf, grid) {
    const a = nodeOf(l.a), b = nodeOf(l.b);
    for (let gx = Math.floor(Math.min(a.x, b.x) / LGRID); gx <= Math.floor(Math.max(a.x, b.x) / LGRID); gx++) {
      for (let gy = Math.floor(Math.min(a.y, b.y) / LGRID); gy <= Math.floor(Math.max(a.y, b.y) / LGRID); gy++) this.put(grid, gx * 4096 + gy, l.key);
    }
  }

  // ---------------------------------------------------------------- reading
  node(id) { const o = this.nodes.get(id); return o !== undefined ? o : this.baseNodes.get(id) || null; }
  link(key) { const o = this.links.get(key); return o !== undefined ? o : this.baseLinks.get(key) || null; }
  linksOf(id) { return this.adj.get(id) || this.baseAdj.get(id) || []; }
  between(a, b) { return this.link(keyOf(a, b)); }
  isNew(id) { return !isGame(id); }
  get changed() { return trafficCount(this.diff) > 0; }

  // The points at most r from x, y
  nodesNear(x, y, r, type = null) {
    const out = [], take = (n) => { if (n && (!type || n.type === type) && Math.hypot(n.x - x, n.y - y) <= r) out.push(n); };
    for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) {
      for (let gy = Math.floor((y - r) / GRID); gy <= Math.floor((y + r) / GRID); gy++) for (const id of this.grid.get(gx * 4096 + gy) || []) if (!this.nodes.has(id)) take(this.baseNodes.get(id));
    }
    if (this.nodes.size < MANY) for (const n of this.nodes.values()) take(n);
    else {
      const { nodes } = this.diffGrids();
      for (let gx = Math.floor((x - r) / GRID); gx <= Math.floor((x + r) / GRID); gx++) {
        for (let gy = Math.floor((y - r) / GRID); gy <= Math.floor((y + r) / GRID); gy++) for (const n of nodes.get(gx * 4096 + gy) || []) take(n);
      }
    }
    return out;
  }
  // The changed points and stretches in cells, when there are many of them (a whole file of points is all new): made again after a change
  diffGrids() {
    if (this.dgrid) return this.dgrid;
    const nodes = new Map(), links = new Map();
    for (const n of this.nodes.values()) if (n) this.put(nodes, cellKey(n.x, n.y, GRID), n);
    for (const k of this.moved) { const l = this.link(k); if (l) this.gridLink(l, (id) => this.node(id), links); }
    return (this.dgrid = { nodes, links });
  }
  // The stretches that may pass in the box a-b (with r of room)
  linksNear(a, b, r, type = null) {
    const keys = new Set(), x1 = Math.min(a.x, b.x) - r, x2 = Math.max(a.x, b.x) + r, y1 = Math.min(a.y, b.y) - r, y2 = Math.max(a.y, b.y) + r;
    for (let gx = Math.floor(x1 / LGRID); gx <= Math.floor(x2 / LGRID); gx++) for (let gy = Math.floor(y1 / LGRID); gy <= Math.floor(y2 / LGRID); gy++) for (const k of this.linkGrid.get(gx * 4096 + gy) || []) keys.add(k);
    // the ones that changed, or whose point did, are where they are now and not in the cells
    if (this.moved.size < MANY) for (const k of this.moved) keys.add(k);
    else {
      const { links } = this.diffGrids();
      for (let gx = Math.floor(x1 / LGRID); gx <= Math.floor(x2 / LGRID); gx++) for (let gy = Math.floor(y1 / LGRID); gy <= Math.floor(y2 / LGRID); gy++) for (const k of links.get(gx * 4096 + gy) || []) keys.add(k);
    }
    const out = [];
    for (const k of keys) {
      const l = this.link(k);
      if (!l) continue;
      const p = this.node(l.a), q = this.node(l.b);
      if ((type && p.type !== type) || Math.max(p.x, q.x) < x1 || Math.min(p.x, q.x) > x2 || Math.max(p.y, q.y) < y1 || Math.min(p.y, q.y) > y2) continue;
      out.push(l);
    }
    return out;
  }

  // ---------------------------------------------------------------- the changes
  setDiff(diff) {
    this.diff = diff;
    this.nodes = new Map(); this.links = new Map(); this.adj = new Map(); this.moved = new Set(); this.dgrid = null;
    for (const [id, d] of Object.entries(diff.nodes)) {
      const base = this.baseNodes.get(id);
      if (isGame(id) && !base) continue;                                      // (a point these files do not have)
      this.placeNode(id, d === null ? null : { ...(base || { id, ...NODE }), ...d });
    }
    for (const [key, d] of Object.entries(diff.links)) {
      const [a, b] = key.split('|'), p = this.node(a), q = this.node(b);
      if (!p || !q || p.type !== q.type) continue;
      this.placeLink(key, d === null ? null : { ...(this.baseLinks.get(key) || { key, a, b, ...LINK, lane: null }), ...d });
    }
  }
  placeNode(id, n) {
    if (!n) for (const l of [...this.linksOf(id)]) this.placeLink(l.key, null);
    this.dgrid = null;
    if (n || isGame(id)) this.nodes.set(id, n); else { this.nodes.delete(id); this.adj.delete(id); }
    if (n) for (const l of this.linksOf(id)) this.moved.add(l.key);
  }
  placeLink(key, l) {
    const [a, b] = key.split('|'), game = this.baseLinks.has(key);
    if (l || game) this.links.set(key, l); else this.links.delete(key);
    this.dgrid = null;
    if (l) this.moved.add(key); else this.moved.delete(key);
    for (const id of [a, b]) {
      const list = this.linksOf(id), i = list.findIndex(x => x.key === key), out = [...list];
      if (i >= 0) { if (l) out[i] = l; else out.splice(i, 1); } else if (l) out.push(l);
      this.adj.set(id, out);
    }
  }
  writeNode(id, n) {
    const base = this.baseNodes.get(id), d = this.diff.nodes;
    if (!n) {
      for (const l of this.linksOf(id)) delete this.diff.links[l.key];
      for (const l of this.baseAdj.get(id) || []) delete this.diff.links[l.key];        // (they go with the point)
      if (base) d[id] = null; else delete d[id];
    } else if (base) {
      const part = {};
      for (const k of ['x', 'y', 'z', ...Object.keys(NODE)]) if (n[k] !== base[k]) part[k] = n[k];
      if (Object.keys(part).length && n.fit) part.fit = true;                 // (taken to the surface: shown apart until it goes back)
      if (Object.keys(part).length) d[id] = part; else delete d[id];
    } else {
      d[id] = { type: n.type, x: n.x, y: n.y, z: n.z };
      for (const k of Object.keys(NODE)) if (n[k] !== NODE[k]) d[id][k] = n[k];
      if (n.fit) d[id].fit = true;
    }
    this.placeNode(id, n);
    if (base && n && sameNode(n, base)) { this.nodes.delete(id); this.dgrid = null; }
  }
  writeLink(key, l) {
    const base = this.baseLinks.get(key);
    if (!l) { if (base) this.diff.links[key] = null; else delete this.diff.links[key]; }
    else if (base && sameLink(base, l)) delete this.diff.links[key];
    else this.diff.links[key] = { go: l.go, back: l.back, mid: l.mid, light: l.light };
    this.placeLink(key, l);
  }

  // ---------------------------------------------------------------- editing
  addNode(type, at, props = {}) {
    const id = newId();
    this.writeNode(id, { id, ...NODE, ...props, type, x: eighth(at.x), y: eighth(at.y), z: eighth(at.z) });
    return id;
  }
  patchNode(id, patch) {
    const n = this.node(id);
    if (!n) return;
    const p = { ...patch };
    for (const k of ['x', 'y', 'z']) if (k in p) p[k] = eighth(Math.max(-EDGE, Math.min(EDGE, p[k])));
    this.writeNode(id, { ...n, ...p });
  }
  removeNode(id) { if (this.node(id)) this.writeNode(id, null); }
  cut(key) { if (this.link(key)) this.writeLink(key, null); }
  patchLink(key, patch) {
    const l = this.link(key);
    if (!l) return;
    const n = { ...l, ...patch };
    if (!n.go && !n.back) return;                                             // (a street with no lane is no street)
    this.writeLink(key, n);
  }
  // Joins two points of the same kind; the lanes go from the first to the second. false when it cannot be
  connect(from, to, { go = 1, back = 1, mid = 0, light = 0 } = {}) {
    const p = this.node(from), q = this.node(to), key = keyOf(from, to);
    if (!p || !q || from === to || p.type !== q.type || this.link(key)) return false;
    if (this.linksOf(from).length >= MAX_WAYS || this.linksOf(to).length >= MAX_WAYS) return false;
    const same = from < to, [a, b] = key.split('|');
    this.writeLink(key, { ...(this.baseLinks.get(key) || { key, a, b, lane: null }), go: same ? go : back, back: same ? back : go, mid, light: same ? light : -light });
    return true;
  }
  // What a stretch is seen from one of its points
  from(l, id) { return id === l.a ? { to: l.b, go: l.go, back: l.back, mid: l.mid, light: l.light } : { to: l.a, go: l.back, back: l.go, mid: l.mid, light: -l.light }; }

  // A new point in a stretch, at f of the way or at a place: the two halves keep its lanes, and the light stays at its end
  split(key, at) {
    const l = this.link(key);
    if (!l) return null;
    const p = this.node(l.a), q = this.node(l.b), w = typeof at === 'number' ? { x: p.x + (q.x - p.x) * at, y: p.y + (q.y - p.y) * at, z: p.z + (q.z - p.z) * at } : at;
    const id = this.addNode(p.type, w, { off: p.off && q.off, highway: p.highway && q.highway, parking: p.parking && q.parking, police: false, amount: Math.min(p.amount, q.amount) });
    const { go, back, mid, light } = l;
    this.cut(key);
    this.connect(l.a, id, { go, back, mid, light: Math.min(0, light) });
    this.connect(id, l.b, { go, back, mid, light: Math.max(0, light) });
    return id;
  }
  // Takes a point out of the middle of a street, which goes on straight between its neighbours
  canDissolve(id) {
    const ls = this.linksOf(id);
    if (ls.length !== 2) return false;
    const [a, b] = ls.map(l => this.from(l, id).to);
    return a !== b && !this.between(a, b);
  }
  dissolve(id) {
    if (!this.canDissolve(id)) return false;
    const [u, v] = this.linksOf(id).map(l => this.from(l, id));                // (seen from the point)
    const go = Math.min(u.back, v.go), back = Math.min(u.go, v.back), none = !go && !back;
    this.removeNode(id);
    return this.connect(u.to, v.to, { go: none ? u.back : go, back: none ? u.go : back, mid: Math.max(u.mid, v.mid), light: v.light > 0 ? v.light : Math.min(0, -u.light) });
  }
  // Several points become the first one, which takes their streets (at: where it goes)
  merge(ids, at = null) {
    const [keep, ...others] = ids;
    for (const id of others) {
      for (const l of [...this.linksOf(id)]) {
        const v = this.from(l, id);
        if (v.to !== keep && !ids.includes(v.to)) this.connect(keep, v.to, v);
      }
      this.removeNode(id);
    }
    if (at) this.patchNode(keep, at);
  }
  // Each street of a point gets an end of its own, a little back along it: the point stays with the first one
  separate(id) {
    const n = this.node(id), ls = [...this.linksOf(id)], out = [];
    for (const l of ls.slice(1)) {
      const v = this.from(l, id), m = this.node(v.to), d = dist3(n, m) || 1, f = Math.min(0.4, 2 / d);
      const { off, highway, parking, amount } = n;
      this.cut(l.key);
      const end = this.addNode(n.type, { x: n.x + (m.x - n.x) * f, y: n.y + (m.y - n.y) * f, z: n.z + (m.z - n.z) * f }, { off, highway, parking, amount });
      this.connect(end, v.to, { ...v, light: Math.max(0, v.light) });
      out.push(end);
    }
    return out;
  }
  // The points of the game go back to what they were
  restore(id) {
    const base = this.baseNodes.get(id);
    if (!base) return;
    this.writeNode(id, { ...base });
    for (const l of this.baseAdj.get(id)) if (this.node(l.a) && this.node(l.b)) this.writeLink(l.key, { ...l });
  }

  // The whole street of a stretch: both ways until it meets another one, ends or turns into another kind
  street(key) {
    const first = this.link(key), keys = new Set([key]), nodes = new Set([first.a, first.b]);
    for (const start of [first.a, first.b]) {
      let id = start, cur = first;
      while (this.linksOf(id).length === 2) {
        cur = this.linksOf(id).find(l => l.key !== cur.key);
        if (!cur || keys.has(cur.key)) break;
        keys.add(cur.key);
        id = cur.a === id ? cur.b : cur.a;
        nodes.add(id);
      }
    }
    return { links: [...keys], nodes: [...nodes] };
  }

  // Draws a way through places: each one is { x, y, z } or { id } of a point that is there. cross: it meets the ones of its kind it crosses at about the
  // same height, in a junction. Returns the ids it goes through, in order
  addWay(type, places, link, props, cross = true) {
    const ids = [];
    let prev = null;
    const go = (to) => {
      if (prev && prev !== to) this.connect(prev, to, link);
      if (prev !== to) ids.push(to);
      prev = to;
    };
    for (const w of places) {
      const to = w.id || this.addNode(type, w, props);
      if (prev && cross) {
        const a = this.node(prev), b = this.node(to), met = [];
        for (const l of this.linksNear(a, b, 1, type)) {
          if ([prev, to].includes(l.a) || [prev, to].includes(l.b)) continue;
          const c = crossing(a, b, this.node(l.a), this.node(l.b));
          if (c && Math.abs(c.dz) < 2.5) met.push({ ...c, l });
        }
        met.sort((u, v) => u.f - v.f);
        for (const c of met) {
          const end = [c.l.a, c.l.b].find(id => dist2(this.node(id), c) < NEAR_END);
          if (end && this.linksOf(end).length >= MAX_WAYS - 1) continue;
          const at = end || (this.link(c.l.key) ? this.split(c.l.key, c) : null);
          if (!at || at === prev) continue;
          // a new loose end right at the crossing is the crossing itself
          if (!w.id && dist2(this.node(to), c) < NEAR_END && this.linksOf(to).length === 0) { this.removeNode(to); go(at); break; }
          go(at);
        }
        if (!this.node(to)) continue;
      }
      go(to);
    }
    return ids;
  }

  // A street with what goes along it. points: the line of its middle, { x, y, z } or { id }; o: { type, go, back, mid, off, highway, police, parking,
  // amount, walk (sidewalks on both sides), walkAt (m from the middle) }; ground(x, y, z): the height there. Returns the ids of its points
  addStreet(points, o, ground) {
    const { type, go, back, mid, off, highway, police, parking, amount } = o, ped = type === 'ped';
    const props = ped ? { off, amount } : { off, highway: type === 'car' && highway, police: type === 'car' && police, parking: type === 'car' && parking, amount };
    const before = points.map(p => (p.id ? this.linksOf(p.id).length : 0)), tips = [points[0], points[points.length - 1]].map((p, i) => ({ id: p.id, joined: !!p.id && before[i ? points.length - 1 : 0] > 0 }));
    const ids = this.addWay(type, points, ped ? {} : { go, back, mid }, props, ped || o.cross !== false);
    if (type === 'car' && o.walk && ids.length > 1) this.addWalks(ids, tips, o, ground);
    return ids;
  }
  addWalks(ids, tips, o, ground) {
    const mid = ids.map(id => this.node(id)), props = { off: o.off, amount: o.amount }, ends = [];
    const height = (x, y, z) => { const g = ground(x, y, z); return g !== null && Math.abs(g - z) < 3 ? g : z; };
    for (const side of [1, -1]) {
      // the line beside the street: each corner where the lines beside its two stretches meet
      let line = mid.map((p, i) => {
        const a = mid[i - 1] || p, b = mid[i + 1] || p, u = { x: p.x - a.x, y: p.y - a.y }, v = { x: b.x - p.x, y: b.y - p.y };
        const lu = Math.hypot(u.x, u.y) || 1, lv = Math.hypot(v.x, v.y) || 1;
        let dx = (a === p ? 0 : u.x / lu) + (b === p ? 0 : v.x / lv), dy = (a === p ? 0 : u.y / lu) + (b === p ? 0 : v.y / lv);
        const len = Math.hypot(dx, dy) || 1, half = a === p || b === p ? 1 : Math.max(0.5, len / 2);
        dx /= len; dy /= len;
        const off = o.walkAt / half * side, x = p.x + dy * off, y = p.y - dx * off;
        return { x, y, z: height(x, y, p.z) };
      });
      for (const last of [false, true]) {
        if (last) line.reverse();
        if (tips[last ? 1 : 0].joined) line = this.trimWalk(line, ids[last ? ids.length - 1 : 0], ids);
        if (last) line.reverse();
      }
      if (line.length < 2) { ends.push(null); continue; }
      const way = this.addWay('ped', line, {}, props);
      for (const last of [false, true]) {                                      // the end of a sidewalk that is there goes on with this one
        const id = way[last ? way.length - 1 : 0], n = this.node(id);
        if (!tips[last ? 1 : 0].joined || !n || this.linksOf(id).length !== 1) continue;
        const near = this.nodesNear(n.x, n.y, 10, 'ped').filter(m => !way.includes(m.id) && Math.abs(m.z - n.z) < 2).sort((p, q) => dist2(p, n) - dist2(q, n))[0];
        if (near) this.connect(id, near.id, {});
      }
      ends.push(way);
    }
    // where the street ends, the two sidewalks meet
    const [r, l] = ends;
    if (r && l) tips.forEach((t, i) => { if (!t.joined) this.connect(i ? r[r.length - 1] : r[0], i ? l[l.length - 1] : l[0], {}); });
  }
  // A sidewalk starts where it meets the one of the street it comes from, or beside that street when there is none
  trimWalk(line, joint, own) {
    let run = 0;
    for (let i = 1; i < line.length && run < 30; i++) {
      const a = line[i - 1], b = line[i];
      const met = this.linksNear(a, b, 1, 'ped').map(l => ({ l, c: crossing(a, b, this.node(l.a), this.node(l.b)) })).filter(m => m.c && Math.abs(m.c.dz) < 2.5 && run + dist2(a, m.c) < 30).sort((u, v) => u.c.f - v.c.f)[0];
      if (met) {
        const end = [met.l.a, met.l.b].find(id => dist2(this.node(id), met.c) < 2);
        return [{ id: end || this.split(met.l.key, met.c) }, ...line.slice(i)];
      }
      run += dist2(a, b);
    }
    const n = this.node(joint), next = line[1], dir = Math.atan2(next.y - line[0].y, next.x - line[0].x);
    let away = 0;
    for (const l of this.linksOf(joint)) {
      const v = this.from(l, joint);
      if (own.includes(v.to)) continue;
      const m = this.node(v.to), turn = Math.abs(Math.sin(Math.atan2(m.y - n.y, m.x - n.x) - dir));
      if (turn > 0.5) away = Math.max(away, halfWidth(l) + 1.5);
    }
    while (away > 0 && line.length > 1) {
      const d = dist2(line[0], line[1]);
      if (d > away) { const f = away / d, a = line[0], b = line[1]; return [{ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, ...line.slice(1)]; }
      away -= d;
      line = line.slice(1);
    }
    return line;
  }

  // ---------------------------------------------------------------- the files
  // The lane records each area would have (a file takes up to 1024)
  laneCounts() {
    const count = this.files.map(f => f.lanes.length);
    const areaOf = (l) => { const a = this.node(l.a), b = this.node(l.b); return areaAt((a.x + b.x) / 2, (a.y + b.y) / 2); };
    for (const [key, l] of this.baseLinks) if (l.lane && !this.link(key)) count[l.lane[0]]--;
    for (const key of this.moved) {
      const l = this.link(key);
      if (!l || this.node(l.a).type === 'ped') continue;
      const base = this.baseLinks.get(key);
      if (base) count[base.lane[0]]--;
      count[areaOf(l)]++;
    }
    return count;
  }

  // The files the project changes: { files: Map(area -> bytes), roadblocks: bytes or null, full: [areas with too many lanes], left: road blocks left out }.
  // Every area is made again from the ones of the game and only the ones that came out different are given. blocks: ROADBLOX.DAT of the game
  compile(blocks = null) {
    // 1. the points of each area, the ones of the game in their places and the new ones after them, the vehicles before the pedestrians
    const order = Array.from({ length: AREAS }, () => ({ veh: [], ped: [] })), late = [], at = new Map();
    const putIn = (n, area) => order[area][n.type === 'ped' ? 'ped' : 'veh'].push(n);
    const moved = (n, base) => n.x !== base.x || n.y !== base.y || n.z !== base.z;
    this.files.forEach((file, area) => file.nodes.forEach((_, i) => {
      const id = `${area}.${i}`, n = this.node(id), base = this.baseNodes.get(id);
      if (!n) return;
      if (n !== base && moved(n, base) && areaAt(n.x, n.y) !== area) late.push(n); else putIn(n, area);
    }));
    for (const [id, n] of this.nodes) if (n && !isGame(id)) late.push(n);
    for (const n of late) putIn(n, areaAt(n.x, n.y));
    const out = order.map(({ veh, ped }) => ({ veh: veh.length, nodes: [...veh, ...ped], lanes: [] }));
    out.forEach((o, area) => o.nodes.forEach((n, i) => at.set(n.id, [area, i])));
    const first = (a, b) => { const p = at.get(a), q = at.get(b); return p[0] < q[0] || (p[0] === q[0] && p[1] < q[1]); };

    // 2. the lanes: the records of the game that are still right, in their places, and the others at the end of their area
    const laneAt = new Map(), records = new Map();                             // "area.place" of the game -> its new place; key of a stretch -> its place
    const still = (l) => l === this.baseLinks.get(l.key) || (sameLink(l, this.baseLinks.get(l.key) || {}) && !this.endsMoved(l, moved));
    const users = new Map();
    for (const l of this.baseLinks.values()) if (l.lane) this.put(users, l.lane.join('.'), l);
    this.files.forEach((file, area) => file.lanes.forEach((rec, i) => {
      const l = (users.get(`${area}.${i}`) || []).map(u => this.link(u.key)).find(u => u && still(u) && !this.endsMoved(u, moved));
      if (!l && users.has(`${area}.${i}`)) return;
      let r = rec;
      if (l) {
        const game = `${rec.area}.${rec.id}`, t = [l.a, l.b].includes(game) ? game : l.a, o = t === l.a ? l.b : l.a;
        const low = first(t, o), [ar, id] = at.get(low ? t : o);
        r = { ...rec, area: ar, id };
        if (!low) { const f = rec.flags; Object.assign(r, { dx: -rec.dx, dy: -rec.dy, flags: (f & ~0x7F00) | ((f >> 8) & 7) << 11 | ((f >> 11) & 7) << 8 | ((f >> 16) & 3 ? (f ^ 0x4000) & 0x4000 : 0) }); }
      }
      laneAt.set(`${area}.${i}`, [area, out[area].lanes.length]);
      out[area].lanes.push(r);
    }));
    for (const key of new Set([...this.links.keys(), ...this.moved])) {
      const l = this.link(key);
      if (!l || this.node(l.a).type === 'ped') continue;
      if (l.lane && still(l) && !this.endsMoved(l, moved)) continue;
      const low = first(l.a, l.b) ? l.a : l.b, v = this.from(l, low), t = this.node(low), o = this.node(v.to), x = (t.x + o.x) / 2, y = (t.y + o.y) / 2;
      const area = areaAt(x, y), len = dist2(t, o) || 1, [ar, id] = at.get(low), train = l.lane ? this.files[l.lane[0]].lanes[l.lane[1]].flags & 0x40000 : 0;
      const flags = Math.min(255, Math.round(l.mid * 8)) | v.back << 8 | v.go << 11 | (l.light ? Math.abs(l.light) << 16 | (v.light < 0 ? 0x4000 : 0) : 0) | train;
      records.set(key, [area, out[area].lanes.length]);
      out[area].lanes.push({ x: Math.round(x * 8), y: Math.round(y * 8), area: ar, id, dx: Math.trunc((t.x - o.x) / len * 100), dy: Math.trunc((t.y - o.y) / len * 100), flags });
    }
    const full = out.map((o, i) => (o.lanes.length > MAX_LANE_RECORDS ? i : -1)).filter(i => i >= 0);

    // 3. what the game works out from the whole network: the groups and the dead ends
    const groups = this.groups(), dead = this.deadEnds();

    // 4. the points with their links
    const files = new Map();
    const crossOf = this.crossings(moved);
    out.forEach((o, area) => {
      const file = this.files[area];
      const nodes = o.nodes.map((n) => {
        const base = isGame(n.id) ? this.files[+n.id.split('.')[0]].nodes[+n.id.split('.')[1]] : null, ls = this.linksOf(n.id), ped = n.type === 'ped', links = [], seen = new Set();
        const add = (l, raw) => {
          const to = l.a === n.id ? l.b : l.a, [ar, id] = at.get(to), rec = ped ? [0, 0] : records.get(l.key) || laneAt.get(l.lane.join('.'));
          const same = raw && !this.endsMoved(l, moved);
          links.push({ area: ar, id, laneArea: rec[0], lane: rec[1], len: same ? raw.len : Math.min(255, Math.floor(dist3(n, this.node(to)))), cross: ped ? crossOf(l, raw?.cross || 0, same) : 0 });
          seen.add(l.key);
        };
        for (const raw of base?.links || []) { const l = this.link(keyOf(n.id, `${raw.area}.${raw.id}`)); if (l) add(l, raw); }
        for (const l of ls) if (!seen.has(l.key)) add(l, null);
        let flags = base ? base.flags : ped ? 0 : 0x1000, width = base ? base.width : ped ? 16 : 0;
        const bit = (mask, on) => { flags = on ? flags | mask : flags & ~mask; };
        const game = base && this.baseNodes.get(n.id);
        if (!game || n.off !== game.off) bit(0x120, n.off);
        if (!game || n.police !== game.police) bit(0x40, n.police);
        if (!game) bit(0x80, n.type === 'boat');
        if (!ped && (!game || n.highway !== game.highway)) { bit(0x1000, !n.highway); bit(0x2000, n.highway); }
        if (!game || n.amount !== game.amount) flags = (flags & ~0xF0000) | n.amount << 16;
        if (!game || n.parking !== game.parking) flags = (flags & ~0xF00000) | (n.parking ? 0x200000 : 0);
        if (!ped) {
          bit(0x10, dead.has(n.id));
          if (!game || ls.some(l => l !== this.baseLinks.get(l.key) && l.mid !== this.baseLinks.get(l.key)?.mid)) width = Math.min(255, Math.round(Math.max(0, ...ls.map(l => l.mid)) * 8));
        }
        return { mem: base ? base.mem : [0, 0], cost: 0x7FFE, x: Math.round(n.x * 8), y: Math.round(n.y * 8), z: Math.round(n.z * 8), width, group: groups.get(n.id), flags, links };
      });
      if (o.lanes.length > MAX_LANE_RECORDS) return;
      const bytes = writePathNodes({ area, veh: o.veh, nodes, lanes: o.lanes, room: file.room, room2: file.room2, room3: file.room3 });
      if (!sameBytes(bytes, this.original(area))) files.set(area, bytes);
    });

    // 5. the road blocks of the police: the ones of the game in their order, with their points where they went, and the new ones before them (the list is full)
    let roadblocks = null, left = 0;
    if (blocks) {
      const list = [], had = parseRoadblocks(blocks);
      for (const [id, n] of this.nodes) if (n?.police && !this.baseNodes.get(id)?.police) list.push(at.get(id));
      for (const [a, i] of had) { const n = this.node(`${a}.${i}`); if (n?.police) list.push(at.get(n.id)); }
      left = Math.max(0, list.length - MAX_ROADBLOCKS);
      const bytes = writeRoadblocks(list);
      if (!sameBytes(bytes, new Uint8Array(blocks).subarray(0, bytes.length))) roadblocks = bytes;
    }
    return { files, roadblocks, full, left };
  }
  original(area) {
    this.bytes ||= [];
    const f = this.files[area];
    return this.bytes[area] ||= writePathNodes({ area, veh: f.veh, nodes: f.nodes, lanes: f.lanes, room: f.room, room2: f.room2, room3: f.room3 });
  }
  endsMoved(l, moved) { return [l.a, l.b].some(id => { const base = this.baseNodes.get(id); return !base || moved(this.node(id), base); }); }

  // Every point with the number of its group: each group keeps the number most of it had in the game, and the others take free ones
  groups() {
    const out = new Map(), gameGroup = (id) => { const [a, i] = id.split('.'); return this.files[a].nodes[i].group; };
    if (!this.changed) { for (const id of this.baseNodes.keys()) out.set(id, gameGroup(id)); return out; }
    for (const ped of [false, true]) {
      const parts = this.parts(ped), claims = [], taken = new Set(), given = new Map();
      parts.forEach((ids, k) => {
        const n = new Map();
        for (const id of ids) if (isGame(id)) { const g = gameGroup(id); n.set(g, (n.get(g) || 0) + 1); }
        for (const [g, c] of n) claims.push([c, g, k]);
      });
      claims.sort((a, b) => b[0] - a[0]);
      for (const [, g, k] of claims) if (!given.has(k) && !taken.has(g)) { given.set(k, g); taken.add(g); }
      let free = 1;
      parts.forEach((ids, k) => {
        if (!given.has(k)) { while (taken.has(free) && free < 255) free++; given.set(k, free); taken.add(free); }
        for (const id of ids) out.set(id, given.get(k));
      });
    }
    return out;
  }
  *everyNode() {
    for (const [id, n] of this.baseNodes) if (!this.nodes.has(id)) yield n;
    for (const n of this.nodes.values()) if (n) yield n;
  }
  // The points that can be reached from one another: [[ids]]
  parts(ped) {
    const seen = new Set(), out = [];
    for (const n of this.everyNode()) {
      if ((n.type === 'ped') !== ped || seen.has(n.id)) continue;
      const ids = [n.id];
      seen.add(n.id);
      for (let i = 0; i < ids.length; i++) for (const l of this.linksOf(ids[i])) { const to = l.a === ids[i] ? l.b : l.a; if (!seen.has(to)) { seen.add(to); ids.push(to); } }
      out.push(ids);
    }
    return out;
  }
  // The vehicle points that lead nowhere: an end, and what is left as an end without it, up to a junction with two ways on
  deadEnds() {
    const left = new Map(), dead = new Set(), stack = [];
    for (const n of this.everyNode()) { if (n.type === 'ped') continue; const c = this.linksOf(n.id).length; left.set(n.id, c); if (c <= 1) stack.push(n.id); }
    while (stack.length) {
      const id = stack.pop();
      if (dead.has(id)) continue;
      dead.add(id);
      for (const l of this.linksOf(id)) {
        const to = l.a === id ? l.b : l.a;
        if (dead.has(to)) continue;
        const c = left.get(to) - 1;
        left.set(to, c);
        if (c <= 1) stack.push(to);
      }
    }
    return dead;
  }
  // The crossings of the sidewalks, as the files mark them: 1 over a street, 3 with a traffic light. The ones of the game stay as they are, unless a street
  // near them changed
  crossings(moved) {
    const roads = [...new Set([...this.moved, ...this.links.keys()])].filter(k => { const l = this.link(k) || this.baseLinks.get(k); return l && (this.node(l.a) || this.baseNodes.get(l.a))?.type === 'car'; });
    const spots = new Set();
    for (const k of roads) for (const [l, nodeOf] of [[this.link(k), (id) => this.node(id)], [this.baseLinks.get(k), (id) => this.baseNodes.get(id)]]) {
      if (!l) continue;
      const a = nodeOf(l.a), b = nodeOf(l.b);
      for (let gx = Math.floor(Math.min(a.x, b.x) / LGRID); gx <= Math.floor(Math.max(a.x, b.x) / LGRID); gx++) for (let gy = Math.floor(Math.min(a.y, b.y) / LGRID); gy <= Math.floor(Math.max(a.y, b.y) / LGRID); gy++) spots.add(gx * 4096 + gy);
    }
    const touched = (a, b) => {
      for (let gx = Math.floor(Math.min(a.x, b.x) / LGRID); gx <= Math.floor(Math.max(a.x, b.x) / LGRID); gx++) for (let gy = Math.floor(Math.min(a.y, b.y) / LGRID); gy <= Math.floor(Math.max(a.y, b.y) / LGRID); gy++) if (spots.has(gx * 4096 + gy)) return true;
      return false;
    };
    const mark = (a, b, links, nodeOf) => {
      let m = 0;
      for (const l of links) {
        const p = nodeOf(l.a), q = nodeOf(l.b);
        if (!p || !q || p.type !== 'car') continue;
        const c = crossing(a, b, p, q);
        if (c && Math.abs(c.dz) < 4) m |= l.light ? 3 : 1;
      }
      return m;
    };
    const cache = new Map();
    return (l, raw, same) => {
      const a = this.node(l.a), b = this.node(l.b);
      if (same && !touched(a, b)) return raw;
      if (cache.has(l.key)) return cache.get(l.key);
      const now = mark(a, b, this.linksNear(a, b, 1, 'car'), (id) => this.node(id));
      let out = now;
      if (same) {
        const keys = new Set();
        for (let gx = Math.floor((Math.min(a.x, b.x) - 1) / LGRID); gx <= Math.floor((Math.max(a.x, b.x) + 1) / LGRID); gx++) for (let gy = Math.floor((Math.min(a.y, b.y) - 1) / LGRID); gy <= Math.floor((Math.max(a.y, b.y) + 1) / LGRID); gy++) for (const k of this.linkGrid.get(gx * 4096 + gy) || []) keys.add(k);
        if (mark(a, b, [...keys].map(k => this.baseLinks.get(k)), (id) => this.baseNodes.get(id)) === now) out = raw;
      }
      cache.set(l.key, out);
      return out;
    };
  }
}

const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// The network of the game, read once from gta3.img (the copies in data/Paths are not read by the game)
// (showing or hiding a mod may change them: then they are read again)
let loading = null, loadedOf = null;
export function loadNet(gd) {
  if (loadedOf !== gd.entries) { loading = null; loadedOf = gd.entries; }
  loading ||= (async () => {
    const files = await Promise.all(Array.from({ length: AREAS }, async (_, a) => {
      const buf = await gd.readEntry(`nodes${a}.dat`), file = buf && parsePathNodes(buf);
      if (!file) throw new Error(`NODES${a}.DAT`);
      return file;
    }));
    return new TrafficNet(files);
  })();
  const mine = loading;
  mine.catch(() => { if (loading === mine) loading = null; });
  return loading;
}
export const roadblockFile = (gd) => gd.fs.read('data/Paths/ROADBLOX.DAT').catch(() => null);
