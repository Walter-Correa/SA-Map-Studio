// SPDX-License-Identifier: MPL-2.0
// GPS.DAT, the text file of points of the GPS plugins of SA-MP (RouteConnector and the ones made after it), taken from the NODES files of the
// game. One line each, numbers apart by spaces:
//   3 <numbers>                          the first line, kept as it came
//   0 x y z -1 id kind flags             a point: kind 0 street, 1 pedestrian, 2 boat; flags 1 highway, 2 no traffic, 4 police roadblock
//   1 a b 0 width back go oneWay         a stretch from a to b, every one written both ways: go the lanes from a to b, back the ones from b to a,
//                                        width (m) the lanes x 5.4 plus what divides the two ways (2.5 on the sidewalks, 15 on the water),
//                                        oneWay 1 when one of the ways has no lane
// The GPS plugins read every field (GPS Plugin Plus uses the width for the lanes and the nearest point of a street, and keeps more flags: 8
// crosswalk, 16 one way), so the file is written back as it came: each line that was not changed in the editor goes out as it was read, in its
// place, with its id; a changed point keeps its id, its flags the editor does not know and, when it did not move, its coordinates as they were
// written; the new points get the ids after the last one, and the new lines go after the ones of the file.
// Checked against a GPS.DAT of the game: the kinds, the flags and the lanes are the ones of the NODES files.
import { TrafficNet, LANE, keyOf, emptyTraffic, eighth } from '../editor/trafficNet.js';
import { parsePathNodes, AREAS, areaAt } from './pathNodes.js';

const KINDS = ['car', 'ped', 'boat'];
const PED_WIDTH = 2.5, BOAT_WIDTH = 15;
const KNOWN = 7;                                    // (the flags the editor changes: highway, no traffic, roadblock)

// { head, nodes: Map(id -> { x, y, z, type, highway, off, police, flags }), links: [{ a, b, go, back, mid }], lines: [the file, line by line:
// { node: id } | { link: { a, b, go, back } } | { text }], raw: Map(id -> the line of the point) }, or null when it is not one
export function parseGpsNodes(text) {
  const nodes = new Map(), pairs = new Map(), lines = [], raw = new Map();
  let head = '', bad = 0;
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (!p[0]) { if (line) lines.push({ text: line }); continue; }
    if (p[0] === '3' && !head && !nodes.size) { head = line; continue; }
    if (p[0] === '0' && p.length >= 6) {
      const [x, y, z, id] = [+p[1], +p[2], +p[3], +p[5]];
      if (![x, y, z].every(Number.isFinite) || !Number.isInteger(id) || id < 0 || nodes.has(id)) { bad++; lines.push({ text: line }); continue; }
      const flags = +p[7] || 0;
      nodes.set(id, { x, y, z, type: KINDS[+p[6]] || 'car', highway: !!(flags & 1), off: !!(flags & 2), police: !!(flags & 4), flags, xyz: p.slice(1, 4) });
      raw.set(id, line);
      lines.push({ node: id });
      continue;
    }
    if (p[0] === '1' && p.length >= 3) {
      const a = +p[1], b = +p[2];
      if (!Number.isInteger(a) || !Number.isInteger(b) || a === b || +p[3] === 2) { bad++; lines.push({ text: line }); continue; }  // (2: a stretch the plugins leave out)
      const key = a < b ? `${a}|${b}` : `${b}|${a}`, o = pairs.get(key) || { a: Math.min(a, b), b: Math.max(a, b), ways: 0, lanes: null, width: Infinity };
      o.ways |= a === o.a ? 1 : 2;
      const full = p.length >= 7, go = full ? Math.max(0, Math.min(7, Math.round(+p[6] || 0))) : null, back = full ? Math.max(0, Math.min(7, Math.round(+p[5] || 0))) : null;
      if (full && !o.lanes) o.lanes = a === o.a ? [go, back] : [back, go];                              // (go and back from the one written first)
      if (full) o.width = Math.min(o.width, +p[4] || 0);                                                 // (a few streets of the game have each way of a width)
      pairs.set(key, o);
      lines.push({ link: { a, b, go, back }, text: line });
      continue;
    }
    bad++;
    lines.push({ text: line });
  }
  if (!nodes.size || bad > nodes.size) return null;
  const links = [];
  for (const o of pairs.values()) {
    const A = nodes.get(o.a), B = nodes.get(o.b);
    if (!A || !B) continue;
    const [go, back] = o.lanes || [o.ways & 1 ? 1 : 0, o.ways & 2 ? 1 : 0];
    const mid = A.type === 'car' && o.lanes && go && back && Number.isFinite(o.width) ? Math.max(0, Math.min(31, eighth(o.width - (go + back) * LANE))) : 0;
    links.push({ a: o.a, b: o.b, go, back, mid });
  }
  return { head, nodes, links, lines, raw, eol: /\r\n/.test(text) ? '\r\n' : '\n', end: /\n\s*$/.test(text) };
}

const emptyArea = () => ({ veh: 0, nodes: [], lanes: [], room: new Uint8Array(768), room2: new Uint8Array(192), room3: new Uint8Array(192), size: 0 });
const parseBytes = (bytes) => parsePathNodes(bytes.slice().buffer);

// The 64 areas of NODES files with the points of the GPS file, for the traffic network of the editor. { files, full: [areas over the limit],
// ids: Map(id of the file -> id of the point in the network), net: that network, loaded: the stretches in it ("a|b" of the file) }. A point of an
// area over the limit, or a stretch the network cannot have (between a street and a sidewalk), is not in it, and stays in the file as it was
export function gpsToFiles(gps) {
  const empty = Array.from({ length: AREAS }, emptyArea), net = new TrafficNet(empty), traffic = emptyTraffic(), id = (n) => `n${n}`;
  for (const [n, p] of gps.nodes) {
    traffic.nodes[id(n)] = { type: p.type, x: eighth(p.x), y: eighth(p.y), z: eighth(p.z), off: p.off, highway: p.highway, police: p.police, parking: false, amount: 15 };
  }
  for (const l of gps.links) {
    const a = id(l.a), b = id(l.b), key = keyOf(a, b), straight = key.startsWith(a + '|');
    traffic.links[key] = { go: straight ? l.go : l.back, back: straight ? l.back : l.go, mid: l.mid, light: 0 };
  }
  net.setDiff(traffic);
  const made = net.compile(null);
  const files = empty.map((f, area) => (made.files.has(area) ? parseBytes(made.files.get(area)) : f));
  // where compile puts each point: the new points of an area in their order, the vehicles before the pedestrians (TrafficNet.compile)
  const order = Array.from({ length: AREAS }, () => ({ veh: [], ped: [] }));
  for (const [n, p] of gps.nodes) order[areaAt(eighth(p.x), eighth(p.y))][p.type === 'ped' ? 'ped' : 'veh'].push(n);
  const ids = new Map();
  order.forEach(({ veh, ped }, area) => {
    if (!made.files.has(area)) return;
    [...veh, ...ped].forEach((n, i) => {
      const f = files[area].nodes[i], p = gps.nodes.get(n);                                         // (the files keep 1/8 m)
      if (f && f.x === Math.round(p.x * 8) && f.y === Math.round(p.y * 8) && f.z === Math.round(p.z * 8)) ids.set(n, `${area}.${i}`);
    });
  });
  const loaded = new Set(), out = new TrafficNet(files);
  for (const l of gps.links) { const A = ids.get(l.a), B = ids.get(l.b); if (A !== undefined && B !== undefined && out.between(A, B)) loaded.add(`${l.a}|${l.b}`); }
  return { files, full: made.full || [], ids, net: out, loaded };
}

const widthOf = (type, go, back, mid) => (type === 'ped' ? PED_WIDTH : type === 'boat' ? BOAT_WIDTH : (go + back) * LANE + (go && back ? mid : 0));
const flagsOf = (n, old = 0) => (old & ~KNOWN) | (n.highway ? 1 : 0) | (n.off ? 2 : 0) | (n.police ? 4 : 0);

// The text of the GPS file after the changes of the network: gps (parseGpsNodes) and ids (gpsToFiles) of the file as it was opened
export function writeGpsNodes(net, gps, ids, loaded) {
  const back = new Map([...ids].map(([n, id]) => [id, n])), out = [], done = new Set();
  let next = Math.max(-1, ...gps.nodes.keys()) + 1;
  const made = new Map();                                       // the points made in the editor -> their new ids
  const idOf = (id) => (back.has(id) ? back.get(id) : made.get(id));
  const alive = (n) => !ids.has(n) || !!net.node(ids.get(n));   // (a point not in the network stays as it was)
  const nodeLine = (id, n) => `0 ${n.x.toFixed(6)} ${n.y.toFixed(6)} ${n.z.toFixed(6)} -1 ${id} ${KINDS.indexOf(n.type)} ${flagsOf(n)}`;
  const linkLine = (a, b, type, go, bk, mid) => `1 ${a} ${b} 0 ${widthOf(type, go, bk, mid).toFixed(2)} ${bk} ${go} ${go && bk ? 0 : 1}`;
  for (const n of net.everyNode()) if (!back.has(n.id)) made.set(n.id, next++);
  if (gps.head) out.push(gps.head);
  let lastNode = -1;
  for (const line of gps.lines) {
    if (line.node !== undefined) {
      const o = gps.nodes.get(line.node), id = ids.get(line.node);
      lastNode = out.length;
      if (id === undefined) { out.push(gps.raw.get(line.node)); continue; }
      const n = net.node(id);
      if (!n) continue;                                                                          // (taken away in the editor)
      const still = ['x', 'y', 'z'].map(k => n[k] === eighth(o[k]));                            // (an axis that did not move keeps what was written)
      if (still.every(Boolean) && n.type === o.type && flagsOf(n, o.flags) === o.flags) { out.push(gps.raw.get(line.node)); continue; }
      const [x, y, z] = ['x', 'y', 'z'].map((k, i) => (still[i] ? o.xyz[i] : n[k].toFixed(6)));
      out.push(`0 ${x} ${y} ${z} -1 ${line.node} ${KINDS.indexOf(n.type)} ${flagsOf(n, o.flags)}`);
      continue;
    }
    if (line.link) {
      const { a, b } = line.link;
      if (!gps.nodes.has(a) || !gps.nodes.has(b)) { out.push(line.text); continue; }               // (to a point the file does not have: as it was)
      if (!alive(a) || !alive(b)) continue;
      const A = ids.get(a), B = ids.get(b);
      if (A === undefined || B === undefined || !loaded.has(a < b ? `${a}|${b}` : `${b}|${a}`)) { out.push(line.text); continue; }  // (not in the network)
      const l = net.between(A, B);
      if (!l) continue;                                                                          // (taken away in the editor)
      done.add(`${A}>${B}`).add(`${B}>${A}`);                                                    // (a way the file did not write stays out)
      const s = net.from(l, A), old = pairOf(gps, a, b);
      if (s.go === old.go && s.back === old.back && l.mid === old.mid) { out.push(line.text); continue; }
      out.push(linkLine(a, b, net.node(A).type, s.go, s.back, l.mid));
      continue;
    }
    out.push(line.text);
  }
  // the new points after the ones of the file, and the new stretches (both ways) after the ones of the file
  const newNodes = [...made].map(([id, n]) => nodeLine(n, net.node(id)));
  out.splice(lastNode + 1, 0, ...newNodes);
  for (const n of net.everyNode()) {
    for (const l of net.linksOf(n.id)) {
      const s = net.from(l, n.id);
      if (done.has(`${n.id}>${s.to}`)) continue;
      done.add(`${n.id}>${s.to}`);
      out.push(linkLine(idOf(n.id), idOf(s.to), n.type, s.go, s.back, l.mid));
    }
  }
  return { text: out.join(gps.eol) + (gps.end ? gps.eol : ''), full: [] };
}
// The lanes and the median of a stretch as they were read (from a to b)
function pairOf(gps, a, b) {
  if (!gps.pairs) { gps.pairs = new Map(); for (const l of gps.links) gps.pairs.set(`${l.a}|${l.b}`, l); }
  const l = gps.pairs.get(a < b ? `${a}|${b}` : `${b}|${a}`);
  return !l ? { go: 0, back: 0, mid: 0 } : l.a === a ? l : { go: l.back, back: l.go, mid: l.mid };
}
