// SPDX-License-Identifier: MPL-2.0
// Building in series: pieces laid along a path drawn on the map (fences, rails, lamps, trees) and copies of the selection
// repeated in a line, a grid, a ring, straight stairs or a spiral. Only the math is here; the panel is ui/builder.js.
// Everything works in the SA-MP rotation order (Z, X, Y), so the results go straight into the project.
import * as THREE from 'three';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
const normDeg = (a) => { let v = ((a % 360) + 360) % 360; if (v > 359.99995) v = 0; return round(v, 4); };
export const MAX_PIECES = 1500;

// ------------------------------------------------------------------------------------------------ path

// The smooth curve through the clicked points (centripetal, so it does not loop between close points)
export function pathCurve(points, smooth = true) {
  if (points.length < 2) return null;
  if (!smooth || points.length === 2) {
    const path = new THREE.CurvePath();
    for (let i = 1; i < points.length; i++) path.add(new THREE.LineCurve3(points[i - 1].clone(), points[i].clone()));
    return path;
  }
  return new THREE.CatmullRomCurve3(points.map(p => p.clone()), false, 'centripetal');
}

// The long side of a model on the ground (by its collision box): 'x' or 'y', and its length
export function longSide(size) {
  if (!size) return { axis: 'x', len: 1 };
  return size[1] > size[0] ? { axis: 'y', len: size[1] } : { axis: 'x', len: size[0] };
}

const boxSize = (box) => box ? [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z] : null;

// The length a piece takes in a row: its long side and the gap
export function pieceLength(box, gap = 0) { return Math.max(0.1, longSide(boxSize(box)).len) + (gap || 0); }

// The way as a line of points: the corners themselves (straight lines), or the curve every half meter or so
function wayPoints(curve, corners) {
  const src = corners?.length >= 2 ? corners : curve.getSpacedPoints(Math.min(4000, Math.max(16, Math.ceil(curve.getLength() / 0.5))));
  return src.filter((p, i) => !i || p.distanceTo(src[i - 1]) > 1e-3).map(p => p.clone());
}

// The same way moved to the side (meters to the left; negative: to the right). At a corner the point goes along the bisector,
// a little further, so that both sides keep the distance
function sideWay(pts, side) {
  if (!side || pts.length < 2) return pts;
  const n = [];
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y, l = Math.hypot(dx, dy);
    n.push(l > 1e-6 ? [-dy / l, dx / l] : null);
  }
  for (let i = 0; i < n.length; i++) if (!n[i]) n[i] = n[i - 1] || n.find(Boolean) || [0, 1];
  return pts.map((p, i) => {
    const a = n[Math.max(0, i - 1)], b = n[Math.min(n.length - 1, i)];
    let nx = a[0] + b[0], ny = a[1] + b[1];
    const l = Math.hypot(nx, ny);
    if (l < 1e-6) { nx = b[0]; ny = b[1]; } else { nx /= l; ny /= l; }
    const k = Math.max(0.35, nx * b[0] + ny * b[1]);
    return new THREE.Vector3(p.x + nx * side / k, p.y + ny * side / k, p.z);
  });
}

// Pieces in a row as chords of the way: each one starts exactly where the previous ended, so the ends meet on curves and corners
// too. flat: the length counts on the ground plane (the pieces lie flat); else in 3D (they lean with the slope)
function chordWalk(pts, lengthOf, flat, max) {
  const d = (a, b) => flat ? Math.hypot(b.x - a.x, b.y - a.y) : a.distanceTo(b);
  const out = [];
  if (pts.length < 2) return out;
  let a = pts[0].clone(), seg = 1;                                   // a lies on the segment seg-1 -> seg
  for (let i = 0; out.length < max; i++) {
    const len = lengthOf(i);
    let j = seg;
    while (j < pts.length && d(a, pts[j]) < len) j++;
    if (j >= pts.length) {
      // the way ends before this piece does: it still goes when more than a quarter of it fits, along the last stretch
      const end = pts[pts.length - 1], rest = d(a, end);
      if (rest > len * 0.25 && rest > 1e-3) out.push({ a, b: a.clone().lerp(end, len / rest), i });
      break;
    }
    // between s0 (closer than len) and pts[j] (len or more away), the point at exactly len
    const s0 = j === seg ? a : pts[j - 1];
    let lo = 0, hi = 1;
    const at = (u) => s0.clone().lerp(pts[j], u);
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (d(a, at(m)) < len) lo = m; else hi = m; }
    const b = at(hi);
    out.push({ a, b, i });
    a = b; seg = j;
  }
  return out;
}

// Auto fit: the distance between two points rounded to whole pieces (the lengths in sequence from the piece `first`), so the
// row ends right at the point. Returns the distance and how many pieces it takes
export function fitDistance(dist, lengths, first = 0) {
  if (!lengths.length) return { dist, count: 0 };
  let best = lengths[first % lengths.length], count = 1, acc = 0;
  for (let k = 0; k < MAX_PIECES; k++) {
    acc += lengths[(first + k) % lengths.length];
    if (Math.abs(acc - dist) < Math.abs(best - dist)) { best = acc; count = k + 1; }
    if (acc > dist) break;
  }
  return { dist: best, count };
}

// Auto fit of the point i of a way: at the distance from its neighbor (the previous one; for the first, the next) that makes the pieces end right on it.
// opts as in pathPieces; surface: fn(x, y, z) -> z | null, or null to keep the height. Returns the place, or null when it stays
export function fittedPoint(points, i, opts, surface) {
  const touch = opts.spacing === 'touch', lengths = touch ? opts.models.map(id => pieceLength(opts.boxes.get(id), opts.gap)) : [opts.spacing], flat = !opts.tilt;
  const dist = (a, b) => flat ? Math.hypot(b.x - a.x, b.y - a.y) : a.distanceTo(b);
  const k = i === 0 ? 1 : i - 1;                                    // the neighbor that stays
  let first = 0;
  if (touch && i > 0) for (let j = 1; j < i; j++) first += fitDistance(dist(points[j - 1], points[j]), lengths, first).count;
  const a = points[k], p = points[i], dx = p.x - a.x, dy = p.y - a.y, hd = Math.hypot(dx, dy);
  if (hd < 0.05) return null;
  const want = fitDistance(dist(a, p), lengths, first).dist;
  let z = p.z, h = want, out = null;
  for (let n = 0; n < 3; n++) {
    if (!flat) h = Math.sqrt(Math.max(0.0001, want * want - (z - a.z) ** 2));
    const x = a.x + dx / hd * h, y = a.y + dy / hd * h;
    if (surface) z = surface(x, y, p.z) ?? a.z + (p.z - a.z) * h / hd;
    out = new THREE.Vector3(x, y, z);
    if (flat) break;
  }
  return out;
}

// Pieces along the curve. o: { models: [ids], boxes: Map(id -> Box3, the model's own box), spacing: 'touch' | meters, yaw (extra
// degrees), follow (turn with the path), tilt (lean with the slope), side (meters to the side), both (the two sides),
// ground (fn(x, y, z) -> z | null: the surface at x, y near the height z; the bottom of the piece sits on it, like the Surface
// button), lift (meters above), gap (meters between pieces), corners (the clicked points, when the way is made of straight lines) }
export function pathPieces(curve, o) {
  if (!curve) return [];
  const total = curve.getLength();
  if (!(total > 1e-6)) return [];                                    // all the points on one spot: no way to follow (getPointAt would give null)
  const models = o.models.length ? o.models : [0];
  const touch = o.spacing === 'touch';
  const out = [];
  const groundZ = (p) => { const g = o.ground ? o.ground(p.x, p.y, p.z) : null; return g === null || g === undefined ? p.z : g; };
  // one piece: `at` is where the way passes (on the ground: the bottom of the piece; in a row: also the middle of its long side)
  const piece = (model, at, heading, pitch) => {
    const box = o.boxes?.get(model) || null;
    const ls = longSide(boxSize(box));
    const rz = (o.follow === false ? 0 : (ls.axis === 'x' ? heading : heading - 90)) + (o.yaw || 0);
    let rx = 0, ry = 0;
    if (o.tilt && o.follow !== false && pitch) { if (ls.axis === 'x') ry = -pitch; else rx = pitch; }
    const local = new THREE.Vector3();
    if (box && touch) { const c = box.getCenter(new THREE.Vector3()); if (ls.axis === 'x') local.x = c.x; else local.y = c.y; }
    if (box && o.ground) local.z = box.min.z;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx * D2R, ry * D2R, rz * D2R, 'ZXY'));
    const pos = at.clone().sub(local.applyQuaternion(q));
    pos.z += o.lift || 0;
    out.push({ model, x: round(pos.x), y: round(pos.y), z: round(pos.z), rx: normDeg(rx), ry: normDeg(ry), rz: normDeg(rz) });
  };
  const sides = !o.side ? [0] : o.both ? [o.side, -o.side] : [o.side];
  if (touch) {
    // each piece takes its own length, so pieces of different sizes still meet end to end
    const base = wayPoints(curve, o.corners);
    const lengthOf = (i) => pieceLength(o.boxes?.get(models[i % models.length]), o.gap);
    for (const sd of sides) {
      for (const { a, b, i } of chordWalk(sideWay(base, sd), lengthOf, !o.tilt, MAX_PIECES - out.length)) {
        const mid = a.clone().add(b).multiplyScalar(0.5);
        let za = a.z, zb = b.z;
        if (o.ground) { if (o.tilt) { za = groundZ(a); zb = groundZ(b); mid.z = (za + zb) / 2; } else mid.z = groundZ(mid); }
        const flat = Math.hypot(b.x - a.x, b.y - a.y);
        piece(models[i % models.length], mid, Math.atan2(b.y - a.y, b.x - a.x) * R2D, Math.atan2(zb - za, flat || 1e-6) * R2D);
      }
    }
  } else {
    const step = Math.max(0.2, +o.spacing || 5);
    for (let i = 0, s = 0; s <= total + 1e-6 && out.length < MAX_PIECES; i++, s = i * step) {
      const u = Math.min(1, Math.max(0, s / total));
      const p = curve.getPointAt(u), t = curve.getTangentAt(u);
      const flat = Math.hypot(t.x, t.y) || 1;
      const nx = -t.y / flat, ny = t.x / flat;                       // to the left of the way
      for (const sd of sides) {
        const at = new THREE.Vector3(p.x + nx * sd, p.y + ny * sd, p.z);
        at.z = groundZ(at);
        piece(models[i % models.length], at, Math.atan2(t.y, t.x) * R2D, Math.atan2(t.z, flat) * R2D);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ repetition

export const REPEAT_TYPES = ['line', 'grid', 'ring', 'stairs', 'spiral'];
export const REPEAT_NAMES = { line: 'Linha', grid: 'Grade', ring: 'Anel', stairs: 'Escada', spiral: 'Caracol' };       // (keys of the translations)

// Defaults for a base whose box (world axes) has the size sz
export function repeatDefaults(sz) {
  const w = Math.max(0.5, round(sz.x, 2)), d = Math.max(0.5, round(sz.y, 2)), h = Math.max(0.1, round(sz.z, 2));
  return {
    line: { count: 5, dx: w, dy: 0, dz: 0, turn: 0 },
    grid: { cols: 3, rows: 3, floors: 1, dx: w, dy: d, dz: h },
    ring: { count: 8, radius: Math.max(3, round(w * 2, 2)), arc: 360, face: true },
    stairs: { count: 10, rise: Math.min(0.4, h) || 0.25, run: Math.min(0.6, d) || 0.4, dir: 'y' },
    spiral: { count: 16, radius: Math.max(1.5, round(w, 2)), rise: 0.3, turn: 22.5 },
  };
}

// The transform of each copy (index 1 to count-1; 0 is the base itself), as Matrix4 applied in the world.
// c: the base point (middle of the base's box on the floor); f: the base's forward (unit, ground plane, its local +Y);
// center: the turning point picked on the map (ring and spiral), or null
export function repeatMatrices(type, prm, c, f, center = null) {
  const out = [];
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const aboutZ = (p, deg) => T(p.x, p.y, p.z).multiply(new THREE.Matrix4().makeRotationZ(deg * D2R)).multiply(T(-p.x, -p.y, -p.z));
  const right = new THREE.Vector3(f.y, -f.x, 0);                       // the base's local +X
  const ringCenter = (r) => center ? center.clone() : c.clone().addScaledVector(right, r);
  if (type === 'line') {
    for (let i = 1; i < Math.min(MAX_PIECES, prm.count | 0); i++) {
      const m = T(prm.dx * i, prm.dy * i, prm.dz * i);
      if (prm.turn) m.multiply(aboutZ(c, prm.turn * i));
      out.push(m);
    }
  } else if (type === 'grid') {
    for (let l = 0; l < Math.max(1, prm.floors | 0); l++) for (let r = 0; r < Math.max(1, prm.rows | 0); r++) for (let k = 0; k < Math.max(1, prm.cols | 0); k++) {
      if (!k && !r && !l) continue;
      if (out.length >= MAX_PIECES) break;
      out.push(T(prm.dx * k, prm.dy * r, prm.dz * l));
    }
  } else if (type === 'ring') {
    const n = Math.max(2, prm.count | 0);
    const cen = ringCenter(prm.radius);
    const arc = Math.max(1, Math.min(360, +prm.arc || 360));
    const step = arc >= 360 ? 360 / n : arc / Math.max(1, n - 1);
    for (let i = 1; i < Math.min(MAX_PIECES, n); i++) {
      const ang = step * i;
      if (prm.face !== false) out.push(aboutZ(cen, ang));
      else {
        const p = c.clone().sub(cen).applyAxisAngle(new THREE.Vector3(0, 0, 1), ang * D2R).add(cen);
        out.push(T(p.x - c.x, p.y - c.y, 0));
      }
    }
  } else if (type === 'stairs') {
    const dir = prm.dir === 'x' ? right : f;
    for (let i = 1; i < Math.min(MAX_PIECES, prm.count | 0); i++) out.push(T(dir.x * prm.run * i, dir.y * prm.run * i, prm.rise * i));
  } else if (type === 'spiral') {
    const cen = ringCenter(prm.radius);
    for (let i = 1; i < Math.min(MAX_PIECES, prm.count | 0); i++) out.push(T(0, 0, prm.rise * i).multiply(aboutZ(cen, prm.turn * i)));
  }
  return out;
}

// An item moved by a world transform (position and rotation, SA-MP order); yawOnly for the kinds with a heading
export function transformItem(item, m, yawOnly = false) {
  const own = new THREE.Matrix4().compose(
    new THREE.Vector3(item.x, item.y, item.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler((item.rx || 0) * D2R, (item.ry || 0) * D2R, (item.rz || 0) * D2R, 'ZXY')),
    new THREE.Vector3(1, 1, 1));
  const res = m.clone().multiply(own);
  const pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  res.decompose(pos, q, sc);
  const e = new THREE.Euler().setFromQuaternion(q, 'ZXY');
  const out = { x: round(pos.x), y: round(pos.y), z: round(pos.z), rz: normDeg(e.z * R2D) };
  if (!yawOnly) { out.rx = normDeg(e.x * R2D); out.ry = normDeg(e.y * R2D); }
  return out;
}
