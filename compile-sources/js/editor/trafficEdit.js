// SPDX-License-Identifier: MPL-2.0
// What the Traffic window does with the streets (a TrafficNet, editor/trafficNet.js), without the window: used by it and by the AI (ai/gameWorld.js).
// ground(x, y, z) is the height under a place, looked for from a little over z, or null. What cannot be done gives why, a word.
import { halfWidth, footOn, keyOf, MAX_LANES, MAX_WAYS } from './trafficNet.js';
import { groundFit, surfaceNear } from './trafficWay.js';
import { MAX_LANE_RECORDS } from '../formats/pathNodes.js';

export const STREET = { type: 'car', go: 1, back: 1, mid: 0, curve: true, walk: true, highway: false, parking: false, police: false, amount: 15, cross: true };
const FIT_OFF = 0.25, FIT_OFF_NEW = 0.15;            // m off the surface that makes a point move (the ones of the game are up to 0.17 under it)

// An area with more stretches than the game takes, and more than it had: the change does not fit
export const tooFull = (net) => net.laneCounts().some((n, a) => n > MAX_LANE_RECORDS && n > net.files[a].lanes.length);
// The middle of the sidewalks of a street, in m from its middle
export const walkAtOf = (o) => o.walkAt || Math.round((halfWidth(o) + 2) * 2) / 2;
// As many lanes as fit in a road this wide, unless it is for one way only
export const lanesOf = (width, o) => (width > 4 && o.go && o.back ? Math.max(1, Math.min(MAX_LANES, Math.floor(width / 10 + 0.2))) : 0);

// ---------------------------------------------------------------------------  the ground

// The height of the surface under a point, when it is near it (m), else null. Under a roof, a porch or a bridge the surface is the one just
// under the point, not the one over it
export const nearGround = (g, n, reach = 3) => {
  if (n.type === 'boat') return null;
  // (a point on a surface already stays on it, even with a step or a kerb a little over it: the ones of the game are up to 0.17 under theirs)
  const on = g(n.x, n.y, n.z - 2.7);
  if (on !== null && Math.abs(n.z - on) < 0.3) return on;
  const low = surfaceNear(g, n.x, n.y, n.z), z = low !== null && n.z - low < reach ? low : g(n.x, n.y, n.z);
  return z !== null && Math.abs(z - n.z) < reach ? z : null;
};
// Where a point goes when it is fitted to the surface (the height it has, when it is on it already)
export function fitHeight(net, n, g) {
  const z = nearGround(g, n);
  if (z === null) return n.z;
  const to = Math.floor(z * 8) / 8;
  return Math.abs(to - n.z) > (net.isNew(n.id) ? FIT_OFF_NEW : FIT_OFF) ? to : n.z;
}
// Lays stretches on the surface: their points go onto it, and new ones go wherever a stretch would pass into it or over it
export function fitTo(net, keys, g) {
  let moved = 0, added = 0;
  for (const id of new Set(keys.flatMap(k => [net.link(k).a, net.link(k).b]))) {
    const n = net.node(id), to = fitHeight(net, n, g);
    if (to !== n.z) { net.patchNode(id, { z: to, fit: true }); moved++; }
  }
  for (const key of keys) {
    const l = net.link(key);
    if (!l) continue;
    let cur = key;
    for (const p of groundFit(net.node(l.a), net.node(l.b), g)) {
      const id = net.split(cur, { x: p.x, y: p.y, z: Math.floor(p.z * 8) / 8 });
      if (!id) break;
      net.patchNode(id, { fit: true });
      added++;
      cur = keyOf(id, l.b);
    }
  }
  return { moved, added };
}
// New points in the middle of a stretch go to the ground when it is close
export function settle(net, ids, g) {
  for (const id of ids) {
    const n = net.node(id), z = n && nearGround(g, n);
    if (z !== null && z !== undefined) net.patchNode(id, { z });
  }
}

// ---------------------------------------------------------------------------  what is picked

// Stretches (a Set of keys), all looked at in the same way along each street: Map(key -> the point it comes from)
export function orient(net, links) {
  const out = new Map();
  for (const key of links) {
    if (out.has(key) || !net.link(key)) continue;
    const todo = [[key, net.link(key).a]];
    while (todo.length) {
      const [k, from] = todo.pop();
      if (out.has(k)) continue;
      out.set(k, from);
      const l = net.link(k), to = l.a === from ? l.b : l.a;
      for (const [id, ahead] of [[to, true], [from, false]]) {
        const next = net.linksOf(id).filter(x => x.key !== k && links.has(x.key));
        if (next.length !== 1 || out.has(next[0].key)) continue;
        todo.push([next[0].key, ahead ? id : next[0].a === id ? next[0].b : next[0].a]);
      }
    }
  }
  return out;
}
// The points the properties go to: the picked ones, and the ones of the picked stretches that are not a junction with others (or both ends when
// there are only junctions). nodes, links: Sets
export function pointsOf(net, nodes, links) {
  const out = new Set(nodes);
  for (const k of links) {
    const l = net.link(k), inner = [l.a, l.b].filter(id => net.linksOf(id).length < 3 || net.linksOf(id).every(x => links.has(x.key)));
    for (const id of inner.length ? inner : [l.a, l.b]) out.add(id);
  }
  return [...out].map(id => net.node(id)).filter(Boolean);
}
// The stretches of the whole streets that pass by the points (a point of a junction gives the streets that meet there)
export const streetsOf = (net, nodes) => [...new Set(nodes.flatMap(id => net.linksOf(id).flatMap(l => net.street(l.key).links)))];
// The stretches of keys as lines of points one after the other (a fork starts another line)
export function chainsOf(net, keys) {
  const left = new Set(keys), out = [], deg = (id) => net.linksOf(id).filter(l => left.has(l.key)).length;
  while (left.size) {
    let start = null;
    for (const k of left) { const l = net.link(k); start = [l.a, l.b].find(id => deg(id) === 1) || start; if (start && deg(start) === 1) break; }
    if (!start) { const l = net.link(left.values().next().value); start = l.a; }
    const ids = [start];
    for (let at = start; ;) {
      const l = net.linksOf(at).find(x => left.has(x.key));
      if (!l) break;
      left.delete(l.key);
      at = net.from(l, at).to;
      ids.push(at);
      if (deg(at) > 1 && net.linksOf(at).length > 2) break;           // (a junction: the line ends there)
    }
    if (ids.length > 1) out.push(ids);
  }
  return out;
}

// ---------------------------------------------------------------------------  new streets

// The ends of a way that are on no street, joined to the streets they touch
export function joinEnds(net, marks, type) {
  for (const m of new Set([marks[0], marks[marks.length - 1]])) {
    if (!m || m.id || m.link) continue;
    const far = (n) => Math.hypot(n.x - m.x, n.y - m.y);
    const near = net.nodesNear(m.x, m.y, 9, type).filter(n => Math.abs(n.z - m.z) < 3 && net.linksOf(n.id).length < MAX_WAYS).sort((a, b) => far(a) - far(b))[0];
    if (near) { Object.assign(m, { id: near.id, x: near.x, y: near.y, z: near.z }); continue; }
    const best = net.linksNear(m, m, 9, type).map(l => ({ l, p: footOn(m, net.node(l.a), net.node(l.b)) })).filter(h => h.p.d < 9 && Math.abs(h.p.z - m.z) < 3).sort((a, b) => a.p.d - b.p.d)[0];
    if (best) Object.assign(m, { x: best.p.x, y: best.p.y, z: best.p.z, link: best.l.key });
  }
}
// (two marks on the same stretch: the second one is on one of its halves now)
function joinHere(net, p, type) {
  const l = net.linksNear(p, p, 2, type).map(x => ({ x, f: footOn(p, net.node(x.a), net.node(x.b)) })).filter(h => h.f.d < 1 && Math.abs(h.f.z - p.z) < 1).sort((a, b) => a.f.d - b.f.d)[0];
  if (l) p.id = net.split(l.x.key, p);
}
// A street over the line of wayOf (editor/trafficWay.js; its points are changed): { made: the ids of its points, why }
export function makeStreet(net, way, o, ground) {
  for (const p of way) {                         // the marks on a stretch become points of it
    const l = p.link && net.link(p.link);
    if (l) p.id = [l.a, l.b].find(id => { const n = net.node(id); return Math.hypot(n.x - p.x, n.y - p.y) < 4; }) || net.split(l.key, p);
    else if (p.link) joinHere(net, p, o.type);
  }
  if (way.some(p => p.id && net.linksOf(p.id).length >= MAX_WAYS)) return { made: [], why: 'ways' };
  const made = net.addStreet(way, { ...o, off: false, walkAt: walkAtOf(o) }, ground);
  return { made, why: made.length > 1 ? '' : 'short' };
}
// A street that already has sidewalks beside it (the middle of its points has walking points at both sides, not far)
function hasWalks(net, ids) {
  const near = ids.filter((id, i) => {
    const n = net.node(id), m = net.node(ids[Math.min(ids.length - 1, i + 1)] === id ? ids[i - 1] : ids[i + 1]);
    if (!m) return false;
    const dx = m.x - n.x, dy = m.y - n.y, len = Math.hypot(dx, dy) || 1, sides = new Set();
    for (const p of net.nodesNear(n.x, n.y, 14, 'ped')) if (Math.abs(p.z - n.z) < 3) sides.add(Math.sign((p.x - n.x) * dy / len - (p.y - n.y) * dx / len));
    return sides.has(1) && sides.has(-1);
  });
  return near.length > ids.length / 2;
}
// The streets of these stretches with no sidewalks yet, as lines of points; and the sidewalks put on both sides of each one
export const withoutWalks = (net, keys) => chainsOf(net, keys.filter(k => net.node(net.link(k).a).type === 'car')).filter(ids => !hasWalks(net, ids));
export function putWalks(net, chains, g) {
  for (const ids of chains) {
    const ls = ids.slice(1).map((id, i) => net.between(ids[i], id)), first = net.node(ids[0]);
    const walkAt = Math.round((Math.max(...ls.map(halfWidth)) + 2) * 2) / 2;
    const tips = [ids[0], ids[ids.length - 1]].map(id => ({ id, joined: net.linksOf(id).length > (id === ids[0] || id === ids[ids.length - 1] ? 1 : 2) }));
    net.addWalks(ids, tips, { walkAt, off: first.off, amount: first.amount }, g);
  }
}

// ---------------------------------------------------------------------------  the points and the stretches

export function takeAway(net, nodes, links) {
  const ends = new Set();
  for (const k of links) { const l = net.link(k); if (l) { ends.add(l.a); ends.add(l.b); net.cut(k); } }
  for (const id of nodes) { for (const l of net.linksOf(id)) ends.add(net.from(l, id).to); net.removeNode(id); }
  for (const id of ends) if (net.node(id) && !net.linksOf(id).length) net.removeNode(id);       // (a point with nothing is of no use)
}
export function joinPoints(net, a, b) {
  const p = net.node(a), q = net.node(b);
  if (p.type !== q.type) return 'type';
  const like = net.linksOf(p.id)[0] || net.linksOf(q.id)[0], twoWay = !like || (like.go && like.back), most = like ? Math.max(like.go, like.back) : 1;
  return net.connect(p.id, q.id, { go: most, back: twoWay ? most : 0, mid: like?.mid || 0 }) ? '' : 'joined';
}
// Points made one: a junction stays where it is and takes the others; ends meet in the middle. { why } before anything changes, or { id, make }
export function mergePoints(net, nodes) {
  const ns = nodes.map(id => net.node(id)), one = new Set(nodes);
  if (new Set(ns.map(n => n.type)).size > 1) return { why: 'type' };
  if (new Set(nodes.flatMap(id => net.linksOf(id).map(l => net.from(l, id).to)).filter(id => !one.has(id))).size > MAX_WAYS) return { why: 'merged' };
  const mid = (k) => ns.reduce((s, n) => s + n[k], 0) / ns.length, main = ns.reduce((a, b) => (net.linksOf(b.id).length > net.linksOf(a.id).length ? b : a));
  return { why: '', id: main.id, make: () => net.merge([main.id, ...nodes.filter(id => id !== main.id)], net.linksOf(main.id).length > 2 ? null : { x: mid('x'), y: mid('y'), z: mid('z') }) };
}
// (a street with the same lanes both ways is the same turned round)
export const sameBothWays = (net, keys) => keys.every(k => { const l = net.link(k); return l.go === l.back; });
export const turnRound = (net, keys) => { for (const k of keys) { const l = net.link(k); net.patchLink(k, { go: l.back, back: l.go }); } };
// The lanes of stretches (a Set): patch { go, back, mid }, seen along each street (way: the point each stretch comes from). false: a street with no lane at all
export function setLanes(net, links, patch, way = orient(net, links)) {
  for (const [key, from] of way) {
    const l = net.link(key), s = { ...net.from(l, from), ...patch };
    if (!s.go && !s.back) return false;
    net.patchLink(key, { mid: s.mid, go: l.a === from ? s.go : s.back, back: l.a === from ? s.back : s.go });
  }
  return true;
}
export function bringBack(net, nodes, links) {
  links = new Set(links);
  for (const n of pointsOf(net, nodes, links)) net.restore(n.id);
  for (const k of links) { const base = net.baseLinks.get(k); if (base) net.writeLink(k, { ...base }); }
}
// The same for all that changed in a place (has(x, y)): the new points go, and what was taken away comes back
export function bringBackIn(net, has) {
  const { nodes, links } = net.diff, middle = (l) => { const a = net.baseNodes.get(l.a), b = net.baseNodes.get(l.b); return [(a.x + b.x) / 2, (a.y + b.y) / 2]; }, near = [];
  let count = 0;
  for (const id of Object.keys(nodes)) {
    const n = net.node(id), base = net.baseNodes.get(id);
    if (base ? !has(base.x, base.y) && !(n && has(n.x, n.y)) : !n || !has(n.x, n.y)) continue;
    if (base) net.restore(id); else { near.push(n); net.removeNode(id); }
    count++;
  }
  for (const k of Object.keys(links)) {
    const l = net.baseLinks.get(k);
    // (a stretch that a new point divided is whole again without it, also when its middle is outside the place)
    if (!l || !net.node(l.a) || !net.node(l.b) || !(has(...middle(l)) || (links[k] === null && near.some(n => footOn(n, net.node(l.a), net.node(l.b)).d < 1)))) continue;
    net.writeLink(k, { ...l });
    count++;
  }
  return count;
}

// ---------------------------------------------------------------------------  traffic lights

// The lights of a junction: the streets that go north and south have one phase, the others the other one
export function setLight(net, id, on) {
  const at = net.node(id);
  for (const l of [...net.linksOf(id)]) {
    const s = net.from(l, id), m = net.node(s.to);
    if (s.light > 0) continue;                 // (a stretch has one light, and this one has it at the other end)
    const phase = !on ? 0 : Math.abs(m.y - at.y) > Math.abs(m.x - at.x) ? 1 : 2;
    net.patchLink(l.key, { light: l.a === id ? -phase : phase });
  }
}
// The posts of the lights of a junction, as the game has them: one for each street that comes into it, about 9 m before its middle on the
// right of who comes, facing the same way (the game shows on each post the light of the way it faces). They are objects of the project
export const POLE = 1350, POLE_TAG = 'traffic_light';
export const POLES = [1350, 1283, 1315, 1284, 1351, 1352, 3855, 3516];          // the posts of traffic lights of the game (the first: the one it uses most)
export const polesNear = (p, at) => p.objects.filter(o => o.comment === POLE_TAG && Math.hypot(o.x - at.x, o.y - at.y) < 30);
// base: the lowest height of the model, which goes on the ground
export function polePlaces(net, id, model, base, g) {
  const at = net.node(id), ways = net.linksOf(id), items = [];
  for (const l of ways) {
    const s = net.from(l, id), to = net.node(s.to);
    if (!s.back) continue;                                                       // (no lane comes in by it)
    const len = Math.hypot(to.x - at.x, to.y - at.y) || 1, dx = (to.x - at.x) / len, dy = (to.y - at.y) / len, tx = -dx, ty = -dy;
    const across = Math.max(0, ...ways.filter(o => o !== l).map(halfWidth)), ahead = Math.min(len * 0.8, across + 4), side = halfWidth(l) + 0.4;
    const x = at.x + dx * ahead + ty * side, y = at.y + dy * ahead - tx * side, z = g(x, y, at.z + 2) ?? at.z;
    items.push({ model, x, y, z: z - base, rz: (Math.atan2(-tx, ty) * 180) / Math.PI, comment: POLE_TAG });
  }
  return items;
}
