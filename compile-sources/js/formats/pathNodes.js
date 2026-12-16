// SPDX-License-Identifier: MPL-2.0
// The traffic files of the game: NODES0.DAT to NODES63.DAT (one per area of 750 x 750 m, in gta3.img), the points the vehicles, the boats and
// the pedestrians go through, and ROADBLOX.DAT, the points where the police may close the road. Checked against the 64 files of the game: parsed
// and written again they come out byte by byte the same.
//
// NODES<n>.DAT, little endian: header (points, vehicle points, pedestrian points, lane records, links: 5 x uint32), then
//  - points, 28 bytes, the vehicles (roads and boats) first: 8 bytes the game fills in memory, x y z (int16, 1/8 m), 0x7FFE, first link (uint16),
//    area, id (its place in the list), width (uint8), group, flags (uint32). group: a number of the points that can be reached from one another (the
//    vehicles and the pedestrians are numbered apart), so the game never looks for a way between two that do not meet. flags: bits 0-3 how many links,
//    4 the way ends there (a dead end and everything that only leads to it), 5 and 8 no traffic, 6 road block, 7 boats, 10 a path nobody strolls by,
//    12 street, 13 highway, 16-19 how much traffic (15 = full), 20-23 kind of place (2 = parking)
//  - lane records, 14 bytes, one per link between two vehicle points: x y of its middle (int16, 1/8 m), area and id of the point it points to (always
//    the one that comes first: lowest area, then lowest id), direction to it (2 x int8, 1/100), flags (uint32): bits 0-7 width of what divides the two ways (1/8 m),
//    8-10 lanes that go along the direction, 11-13 lanes that come back, 14 the traffic light is at the point it points to (else at the other end),
//    16-17 when it opens (1 north-south, 2 east-west, 0 no light), 18 train crossing. Each one is in the file of the area its middle is in
//  - links, 4 bytes: area and id of the other point. Every link is there both ways
//  - 768 bytes the game keeps room for, then one uint16 per link: its lane record (id in the low 10 bits, area in the high 6; 0 for the pedestrians)
//  - length of each link in whole meters (uint8) and 192 bytes of room
//  - of each pedestrian link: bit 0 it crosses a street, bit 1 the crossing has a traffic light (uint8), and 192 bytes of room
export const AREAS = 64;
export const MAX_LANE_RECORDS = 1024;             // (the 10 bits of the links)
export const MAX_ROADBLOCKS = 325;                // (the list of the game)
const ROOM = 768, SMALL_ROOM = 192;

export const areaAt = (x, y) => Math.min(7, Math.max(0, Math.floor((y + 3000) / 750))) * 8 + Math.min(7, Math.max(0, Math.floor((x + 3000) / 750)));

export function parsePathNodes(buffer) {
  const v = new DataView(buffer), u = (o) => v.getUint32(o, true);
  if (buffer.byteLength < 20) return null;
  const count = u(0), veh = u(4), nLanes = u(12), nLinks = u(16);
  const laneAt = 20 + count * 28, linkAt = laneAt + nLanes * 14, refAt = linkAt + nLinks * 4 + ROOM, lenAt = refAt + nLinks * 2, crossAt = lenAt + nLinks + SMALL_ROOM;
  const end = crossAt + nLinks + SMALL_ROOM;
  if (veh + u(8) !== count || end > buffer.byteLength) return null;
  const nodes = [], lanes = [];
  for (let i = 0; i < count; i++) {
    const o = 20 + i * 28, flags = u(o + 24), first = v.getUint16(o + 16, true), links = [];
    for (let k = first; k < first + (flags & 15) && k < nLinks; k++) {
      const ref = v.getUint16(refAt + k * 2, true);
      links.push({ area: v.getUint16(linkAt + k * 4, true), id: v.getUint16(linkAt + k * 4 + 2, true), laneArea: ref >> 10, lane: ref & 1023, len: v.getUint8(lenAt + k), cross: v.getUint8(crossAt + k) });
    }
    nodes.push({ mem: [u(o), u(o + 4)], x: v.getInt16(o + 8, true), y: v.getInt16(o + 10, true), z: v.getInt16(o + 12, true), cost: v.getUint16(o + 14, true),
      width: v.getUint8(o + 22), group: v.getUint8(o + 23), flags, links });
  }
  for (let i = 0; i < nLanes; i++) {
    const o = laneAt + i * 14;
    lanes.push({ x: v.getInt16(o, true), y: v.getInt16(o + 2, true), area: v.getUint16(o + 4, true), id: v.getUint16(o + 6, true), dx: v.getInt8(o + 8), dy: v.getInt8(o + 9), flags: u(o + 10) });
  }
  const bytes = new Uint8Array(buffer);
  return { veh, nodes, lanes, room: bytes.slice(linkAt + nLinks * 4, refAt), room2: bytes.slice(lenAt + nLinks, crossAt), room3: bytes.slice(crossAt + nLinks, end), size: end };
}

export function writePathNodes({ area, veh, nodes, lanes, room, room2, room3 }) {
  const nLinks = nodes.reduce((n, p) => n + p.links.length, 0);
  const laneAt = 20 + nodes.length * 28, linkAt = laneAt + lanes.length * 14, refAt = linkAt + nLinks * 4 + ROOM, lenAt = refAt + nLinks * 2, crossAt = lenAt + nLinks + SMALL_ROOM;
  const out = new Uint8Array(crossAt + nLinks + SMALL_ROOM), v = new DataView(out.buffer);
  [nodes.length, veh, nodes.length - veh, lanes.length, nLinks].forEach((n, i) => v.setUint32(i * 4, n, true));
  let k = 0;
  nodes.forEach((p, i) => {
    const o = 20 + i * 28;
    v.setUint32(o, p.mem[0], true); v.setUint32(o + 4, p.mem[1], true);
    v.setInt16(o + 8, p.x, true); v.setInt16(o + 10, p.y, true); v.setInt16(o + 12, p.z, true); v.setUint16(o + 14, p.cost, true);
    v.setUint16(o + 16, k, true); v.setUint16(o + 18, area, true); v.setUint16(o + 20, i, true);
    v.setUint8(o + 22, p.width); v.setUint8(o + 23, p.group);
    v.setUint32(o + 24, ((p.flags & ~15) | p.links.length) >>> 0, true);
    for (const l of p.links) {
      v.setUint16(linkAt + k * 4, l.area, true); v.setUint16(linkAt + k * 4 + 2, l.id, true);
      v.setUint16(refAt + k * 2, (l.laneArea << 10) | l.lane, true);
      v.setUint8(lenAt + k, l.len); v.setUint8(crossAt + k, l.cross);
      k++;
    }
  });
  lanes.forEach((n, i) => {
    const o = laneAt + i * 14;
    v.setInt16(o, n.x, true); v.setInt16(o + 2, n.y, true); v.setUint16(o + 4, n.area, true); v.setUint16(o + 6, n.id, true);
    v.setInt8(o + 8, n.dx); v.setInt8(o + 9, n.dy); v.setUint32(o + 10, n.flags >>> 0, true);
  });
  out.set(room, linkAt + nLinks * 4); out.set(room2, lenAt + nLinks); out.set(room3, crossAt + nLinks);
  return out;
}

// ROADBLOX.DAT: how many (uint32) and the area and id of each point (2 x uint16)
export function parseRoadblocks(buffer) {
  const v = new DataView(buffer), n = Math.min(v.getUint32(0, true), (buffer.byteLength - 4) >> 2);
  return Array.from({ length: n }, (_, i) => [v.getUint16(4 + i * 4, true), v.getUint16(6 + i * 4, true)]);
}
export function writeRoadblocks(list) {
  const out = new Uint8Array(4 + MAX_ROADBLOCKS * 4), v = new DataView(out.buffer);
  v.setUint32(0, Math.min(MAX_ROADBLOCKS, list.length), true);
  list.slice(0, MAX_ROADBLOCKS).forEach(([a, i], k) => { v.setUint16(4 + k * 4, a, true); v.setUint16(6 + k * 4, i, true); });
  return out;
}
