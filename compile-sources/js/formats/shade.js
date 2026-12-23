// SPDX-License-Identifier: MPL-2.0
// The light painted in the vertices of a model, as the game's buildings carry it: one color for the day and one for the night in
// each vertex (the game mixes them by the hour and adds its ambient light). The editor works it out from the model alone:
//   - the light of the sky, darker where other faces of the model are close (corners, under the eaves);
//   - the sun, from a fixed direction, with the shadows the model casts on itself (or no sun: only the light of the sky);
//   - by night a dim light, the light of the model's own lights (its 2D effects) and its windows lit when it has lights.
// The levels come from the buildings of the game (all of gta3.img): by day about 92 on the faces turned up, 100 on the walls in
// the sun, 50 on the ones in the shade and 42 under them; by night about 33 everywhere, a little orange.
// Pure: runs in a worker (formats/shade.worker.js) and on the main thread.

export const SHADE_DEFAULT = Object.freeze({ strength: 80, sun: true, az: 120, el: 35, night: true });

// The options as they are kept (model.json, the plan of a construction): strength in %, the sun (direction on the compass and
// height, in degrees) or only the light of the sky, and the colors of the night
export function shadeOptions(o) {
  if (!o || typeof o !== 'object') return null;
  const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);
  return {
    strength: num(o.strength, 0, 100, SHADE_DEFAULT.strength),
    sun: o.sun !== false,
    az: ((num(o.az, -360, 720, SHADE_DEFAULT.az) % 360) + 360) % 360,
    el: num(o.el, 5, 90, SHADE_DEFAULT.el),
    night: o.night !== false,
  };
}

const SKY = [58, 58, 56], GROUND = [42, 41, 39], SUN = [66, 64, 60];     // by day, with the sun
const SKY_ONLY = [80, 80, 77], GROUND_ONLY = [58, 57, 54];                // by day, only the sky
const NIGHT = [36, 33, 26], WINDOW = [170, 150, 105];                    // by night; a lit window
const LAMP_REACH = 8;        // how far a lamp without a reach of its own lights (m)
const LAMP_UP = 1.5;
const REACH = 1.6;           // how far the faces that darken a vertex may be (m): corners and eaves, not a whole room
const RAYS = 64;             // rays to the sky from each vertex (fewer in a model with many vertices)
const SUN_RAYS = 4;          // rays to the sun (a soft edge on the shadows)

// ------------------------------------------------------------------------------------------- the triangles, to cast rays

// A tree of boxes over the triangles. tv: the triangles as a, b - a, c - a (9 numbers each)
function buildTree(tv, n) {
  const idx = new Uint32Array(n), cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    idx[i] = i;
    const o = i * 9;
    for (let k = 0; k < 3; k++) cen[i * 3 + k] = tv[o + k] + (tv[o + 3 + k] + tv[o + 6 + k]) / 3;
  }
  const max = Math.max(1, n * 2);
  const box = new Float32Array(max * 6), meta = new Int32Array(max * 2);
  let count = 0;
  const stack = [[0, n, -1]];          // (start, end, the node that waits for it as its right side)
  while (stack.length) {
    const [s, e, parent] = stack.pop();
    const node = count++;
    if (parent >= 0) meta[parent * 2] = node;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let cx0 = Infinity, cy0 = Infinity, cz0 = Infinity, cx1 = -Infinity, cy1 = -Infinity, cz1 = -Infinity;
    for (let i = s; i < e; i++) {
      const t = idx[i], o = t * 9;
      for (let v = 0; v < 3; v++) {
        const px = tv[o] + (v ? tv[o + v * 3] : 0), py = tv[o + 1] + (v ? tv[o + v * 3 + 1] : 0), pz = tv[o + 2] + (v ? tv[o + v * 3 + 2] : 0);
        if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; if (pz < z0) z0 = pz; if (pz > z1) z1 = pz;
      }
      const cx = cen[t * 3], cy = cen[t * 3 + 1], cz = cen[t * 3 + 2];
      if (cx < cx0) cx0 = cx; if (cx > cx1) cx1 = cx; if (cy < cy0) cy0 = cy; if (cy > cy1) cy1 = cy; if (cz < cz0) cz0 = cz; if (cz > cz1) cz1 = cz;
    }
    box.set([x0, y0, z0, x1, y1, z1], node * 6);
    const dx = cx1 - cx0, dy = cy1 - cy0, dz = cz1 - cz0;
    if (e - s <= 4 || Math.max(dx, dy, dz) < 1e-6) { meta[node * 2] = s; meta[node * 2 + 1] = e - s; continue; }
    const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2, cut = [cx0 + dx / 2, cy0 + dy / 2, cz0 + dz / 2][axis];
    let m = s;
    for (let i = s; i < e; i++) if (cen[idx[i] * 3 + axis] < cut) { const t = idx[i]; idx[i] = idx[m]; idx[m] = t; m++; }
    if (m === s || m === e) {           // all on one side: half of them by their order
      const part = Array.from(idx.subarray(s, e)).sort((a, b) => cen[a * 3 + axis] - cen[b * 3 + axis]);
      idx.set(part, s);
      m = (s + e) >> 1;
    }
    meta[node * 2 + 1] = -1;           // inner node: its left side is the next node, its right side is set when it is made
    stack.push([m, e, node], [s, m, -1]);
  }
  return { tv, idx, box, meta, stack: new Int32Array(128) };
}

// The first face a ray meets, up to far (Infinity: none). Faces are seen from both sides.
function hitAt(tree, ox, oy, oz, dx, dy, dz, far) {
  const { tv, idx, box, meta, stack } = tree;
  const ix = 1 / (dx || 1e-30), iy = 1 / (dy || 1e-30), iz = 1 / (dz || 1e-30);
  let sp = 0, best = far;
  stack[sp++] = 0;
  while (sp) {
    const n = stack[--sp], b = n * 6;
    let t0 = (box[b] - ox) * ix, t1 = (box[b + 3] - ox) * ix;
    let lo = Math.min(t0, t1), hi = Math.max(t0, t1);
    t0 = (box[b + 1] - oy) * iy; t1 = (box[b + 4] - oy) * iy;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    t0 = (box[b + 2] - oz) * iz; t1 = (box[b + 5] - oz) * iz;
    lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
    if (hi < Math.max(lo, 0) || lo > best) continue;
    const cnt = meta[n * 2 + 1];
    if (cnt >= 0) {
      for (let i = meta[n * 2], e = i + cnt; i < e; i++) {
        const o = idx[i] * 9;
        const e1x = tv[o + 3], e1y = tv[o + 4], e1z = tv[o + 5], e2x = tv[o + 6], e2y = tv[o + 7], e2z = tv[o + 8];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det, sx = ox - tv[o], sy = oy - tv[o + 1], sz = oz - tv[o + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-6 && t < best) best = t;
      }
    } else if (sp + 2 <= stack.length) {
      stack[sp++] = meta[n * 2];
      stack[sp++] = n + 1;
    }
  }
  return best;
}

// ------------------------------------------------------------------------------------------- the light

// Directions spread over the half sphere, more of them near the top (each counts as much as the others: the light of a face)
function hemisphere(n) {
  const out = new Float32Array(n * 3), golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, r = Math.sqrt(u), a = i * golden;
    out[i * 3] = r * Math.cos(a); out[i * 3 + 1] = r * Math.sin(a); out[i * 3 + 2] = Math.sqrt(1 - u);
  }
  return out;
}

// The normal of each vertex (from the faces around it when the model has none) and the middle of those faces: the rays start a
// little off the vertex, towards it, so a face that passes through the vertex (a wall at the edge of a floor) is met on the side
// where the vertex's own faces are, and only there
function vertexFrames(p) {
  const nv = p.positions.length / 3, pos = p.positions, t = p.tris;
  const own = p.normals && p.normals.length === nv * 3 ? p.normals : null;
  const normals = own || new Float32Array(nv * 3), mid = new Float32Array(nv * 3), count = new Uint16Array(nv);
  for (let i = 0; i + 2 < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const cx = (pos[a] + pos[b] + pos[c]) / 3, cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    for (const k of [a, b, c]) {
      if (!own) { normals[k] += nx; normals[k + 1] += ny; normals[k + 2] += nz; }
      mid[k] += cx; mid[k + 1] += cy; mid[k + 2] += cz;
      if (count[k / 3] < 65535) count[k / 3]++;
    }
  }
  for (let v = 0; v < nv; v++) {
    const n = count[v] || 1;
    for (let j = 0; j < 3; j++) mid[v * 3 + j] = count[v] ? mid[v * 3 + j] / n - pos[v * 3 + j] : 0;
  }
  return { normals, mid };
}

const clamp8 = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

// The direction of the sun of the options, or null (only the light of the sky)
const sunOf = (o) => {
  const az = o.az * Math.PI / 180, el = o.el * Math.PI / 180;
  return o.sun ? [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)] : null;
};

// The light of points with nothing near them, by their normal alone: the same as shadeParts there, with no rays (a terrain while it is
// sculpted). Returns { day(out, at, nx, ny, nz): the three numbers of the day, written in out from at; night: the ones of the night }
export function openLight(options) {
  const o = shadeOptions(options) || { ...SHADE_DEFAULT }, sun = sunOf(o), sky = o.sun ? SKY : SKY_ONLY, ground = o.sun ? GROUND : GROUND_ONLY;
  return {
    night: NIGHT,
    day(out, at, nx, ny, nz) {
      const up = (1 + nz) / 2, lit = sun ? Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]) : 0;
      for (let c = 0; c < 3; c++) out[at + c] = clamp8(sky[c] * up + ground[c] * (1 - up) + SUN[c] * lit);
    },
  };
}

// parts: [{ positions (Float32Array, in the space of the model), normals (optional), tris (a, b, c of each face), glass (optional:
// Uint8Array, 1 for a vertex of a window), day0 / night0 (optional: the colors the vertices already have, RGBA) }]
// lights: [{ at: [x, y, z], color: [r, g, b], range }] in the space of the model. options: shadeOptions.
// progress(done, total) is called now and then. Returns [{ day, night }] (RGBA, 4 numbers a vertex) for each part.
// Nothing between a vertex and a point at (lx, ly, lz) from it, d away (what touches the point itself, its lamp, does not count)
const seenFrom = (tree, ox, oy, oz, lx, ly, lz, d) => { const m = d - Math.min(0.6, d * 0.4); return hitAt(tree, ox, oy, oz, lx / d, ly / d, lz / d, m) >= m; };

export function shadeParts(parts, lights, options, progress = null) {
  const o = shadeOptions(options) || { ...SHADE_DEFAULT };
  const k = o.strength / 100;
  // every face of the model can shade every vertex
  let nt = 0;
  for (const p of parts) nt += Math.floor(p.tris.length / 3);
  const tv = new Float32Array(nt * 9);
  let w = 0, minZ = Infinity, maxSize = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const pos = p.positions, t = p.tris;
    for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], pos[i + a]); hi[a] = Math.max(hi[a], pos[i + a]); }
    for (let i = 0; i + 2 < t.length; i += 3, w += 9) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
      tv[w] = pos[a]; tv[w + 1] = pos[a + 1]; tv[w + 2] = pos[a + 2];
      tv[w + 3] = pos[b] - pos[a]; tv[w + 4] = pos[b + 1] - pos[a + 1]; tv[w + 5] = pos[b + 2] - pos[a + 2];
      tv[w + 6] = pos[c] - pos[a]; tv[w + 7] = pos[c + 1] - pos[a + 1]; tv[w + 8] = pos[c + 2] - pos[a + 2];
    }
  }
  minZ = lo[2];
  maxSize = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 0.01);
  const tree = buildTree(tv, nt);
  const total = parts.reduce((n, p) => n + p.positions.length / 3, 0);
  const rays = total > 40000 ? RAYS / 4 : total > 12000 ? RAYS / 2 : RAYS;
  const dirs = hemisphere(rays);
  const eps = Math.max(0.002, maxSize * 1e-4);
  const sun = sunOf(o);
  const sky = o.sun ? SKY : SKY_ONLY, ground = o.sun ? GROUND : GROUND_ONLY;
  // a few rays around the sun, for a soft edge
  const sunDirs = [];
  if (sun) {
    const ux = Math.abs(sun[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const t1 = [sun[1] * ux[2] - sun[2] * ux[1], sun[2] * ux[0] - sun[0] * ux[2], sun[0] * ux[1] - sun[1] * ux[0]];
    const l1 = Math.hypot(...t1); t1.forEach((v, i) => { t1[i] = v / l1; });
    const t2 = [sun[1] * t1[2] - sun[2] * t1[1], sun[2] * t1[0] - sun[0] * t1[2], sun[0] * t1[1] - sun[1] * t1[0]];
    for (let i = 0; i < SUN_RAYS; i++) {
      const a = (i / SUN_RAYS) * Math.PI * 2, r = 0.02;
      const d = [0, 1, 2].map(j => sun[j] + (Math.cos(a) * t1[j] + Math.sin(a) * t2[j]) * r);
      const l = Math.hypot(...d);
      sunDirs.push(d.map(v => v / l));
    }
  }
  const lit = (lights || []).filter(l => l && Array.isArray(l.at) && Array.isArray(l.color)).map(l => ({ ...l }));
  const hasLights = lit.length > 0;
  // (the light goes up over the lamp's housing only when nothing is right over the lamp: a lamp under a ceiling does not light the floor above)
  for (const l of lit) l.up = hitAt(tree, l.at[0], l.at[1], l.at[2], 0, 0, 1, LAMP_UP) >= LAMP_UP;
  let done = 0, next = 0;
  return parts.map((p) => {
    const nv = p.positions.length / 3, pos = p.positions, { normals: nrm, mid } = vertexFrames(p);
    const day = new Uint8Array(nv * 4), night = new Uint8Array(nv * 4);
    for (let v = 0; v < nv; v++, done++) {
      if (progress && done >= next) { progress(done, total); next = done + 500; }
      let nx = nrm[v * 3], ny = nrm[v * 3 + 1], nz = nrm[v * 3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-9) { nx = 0; ny = 0; nz = 1; } else { nx /= len; ny /= len; nz /= len; }
      // (toward the middle of its faces, but never into the model: on a ridge or a hilltop the middle is under the surface)
      let mx = mid[v * 3], my = mid[v * 3 + 1], mz = mid[v * 3 + 2];
      const into = mx * nx + my * ny + mz * nz;
      if (into < 0) { mx -= into * nx; my -= into * ny; mz -= into * nz; }
      const ml = Math.hypot(mx, my, mz), pull = ml > 1e-9 ? Math.min(0.01, ml * 0.25) / ml : 0;
      const ox = pos[v * 3] + nx * eps + mx * pull, oy = pos[v * 3 + 1] + ny * eps + my * pull, oz = pos[v * 3 + 2] + nz * eps + mz * pull;
      // a frame around the normal, turned by an angle of its own so the vertices do not all miss the same faces
      const tx0 = Math.abs(nz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      let ax = ny * tx0[2] - nz * tx0[1], ay = nz * tx0[0] - nx * tx0[2], az2 = nx * tx0[1] - ny * tx0[0];
      const al = Math.hypot(ax, ay, az2); ax /= al; ay /= al; az2 /= al;
      const bx = ny * az2 - nz * ay, by = nz * ax - nx * az2, bz = nx * ay - ny * ax;
      const turn = ((v * 2654435761) >>> 0) / 4294967296 * Math.PI * 2, cs = Math.cos(turn), sn = Math.sin(turn);
      let up = 0, down = 0, upAll = 0, downAll = 0, shut = 0;
      for (let r = 0; r < rays; r++) {
        const lx = dirs[r * 3] * cs - dirs[r * 3 + 1] * sn, ly = dirs[r * 3] * sn + dirs[r * 3 + 1] * cs, lz = dirs[r * 3 + 2];
        const dx = ax * lx + bx * ly + nx * lz, dy = ay * lx + by * ly + ny * lz, dz = az2 * lx + bz * ly + nz * lz;
        const t = hitAt(tree, ox, oy, oz, dx, dy, dz, REACH);
        const dark = t < REACH ? 1 - t / REACH : 0;          // a face close by takes more of the light than one further away
        shut += dark;
        if (dz >= 0) { up += 1 - k * dark; upAll++; } else { down += 1 - k * dark; downAll++; }
      }
      // the sun: on the faces turned to it, unless the model itself is in the way
      let sunLight = 0, sunAll = 0;
      if (sun) {
        const facing = nx * sun[0] + ny * sun[1] + nz * sun[2];
        if (facing > 0) {
          let seen = 0;
          for (const d of sunDirs) if (hitAt(tree, ox, oy, oz, d[0], d[1], d[2], Infinity) === Infinity) seen++;
          sunLight = facing * (1 - k * (1 - seen / sunDirs.length));
          sunAll = facing;
        }
      }
      const shade = shut / rays;
      let dr, dg, db;
      if (p.day0) {
        // colors of its own: they stay, only darker in the corners and in the shadows
        const all = (sky[0] * upAll + ground[0] * downAll) / rays + (sun ? SUN[0] * sunAll : 0);
        const now = (sky[0] * up + ground[0] * down) / rays + (sun ? SUN[0] * sunLight : 0);
        const f = all > 0 ? now / all : 1;
        dr = p.day0[v * 4] * f; dg = p.day0[v * 4 + 1] * f; db = p.day0[v * 4 + 2] * f;
      } else {
        dr = (sky[0] * up + ground[0] * down) / rays + SUN[0] * sunLight;
        dg = (sky[1] * up + ground[1] * down) / rays + SUN[1] * sunLight;
        db = (sky[2] * up + ground[2] * down) / rays + SUN[2] * sunLight;
      }
      day[v * 4] = clamp8(dr); day[v * 4 + 1] = clamp8(dg); day[v * 4 + 2] = clamp8(db);
      day[v * 4 + 3] = p.day0 ? p.day0[v * 4 + 3] : 255;
      // the night: dim, darker in the corners; the model's own lights and, when it has lights, its windows
      const f = 1 - 0.75 * k * shade;
      let r0, g0, b0;
      if (p.night0) { r0 = p.night0[v * 4]; g0 = p.night0[v * 4 + 1]; b0 = p.night0[v * 4 + 2]; }
      else if (p.day0) { r0 = p.day0[v * 4] * 0.45; g0 = p.day0[v * 4 + 1] * 0.42; b0 = p.day0[v * 4 + 2] * 0.36; }
      else { r0 = NIGHT[0]; g0 = NIGHT[1]; b0 = NIGHT[2]; }
      let nr = r0 * f, ng = g0 * f, nb = b0 * f;
      if (o.night) {
        for (const l of lit) {
          const lx = l.at[0] - ox, ly = l.at[1] - oy, lz = l.at[2] - oz, d = Math.hypot(lx, ly, lz);
          // a light with no reach of its own (only a corona, as the lamps of a billboard) lights LAMP_REACH around it
          const range = +l.range >= 1 ? Math.min(30, +l.range) : LAMP_REACH;
          if (d >= range || d < 1e-6) continue;
          // (the game draws a face from both sides, with the one color of its vertices: a lamp lights it from either side)
          const facing = Math.abs(nx * lx + ny * ly + nz * lz) / d;
          // the lamp, or the light that comes out over its housing (LAMP_UP above it: the lamps of a billboard sit in boxes on its deck,
          // aimed up at it); a face lit from the side still takes some of it (lamps are aimed at what they light)
          let seen = seenFrom(tree, ox, oy, oz, lx, ly, lz, d) ? 1 : 0;
          if (!seen && l.up) { const uz = lz + LAMP_UP, du = Math.hypot(lx, ly, uz); if (seenFrom(tree, ox, oy, oz, lx, ly, uz, du)) seen = 0.8; }
          if (!seen) continue;
          const att = (1 - d / range) ** 2 * (0.4 + 0.6 * facing) * seen;
          nr += l.color[0] * att; ng += l.color[1] * att; nb += l.color[2] * att;
        }
        if (hasLights && p.glass?.[v]) { nr = Math.max(nr, WINDOW[0]); ng = Math.max(ng, WINDOW[1]); nb = Math.max(nb, WINDOW[2]); }
      }
      night[v * 4] = clamp8(nr); night[v * 4 + 1] = clamp8(ng); night[v * 4 + 2] = clamp8(nb);
      night[v * 4 + 3] = p.night0 ? p.night0[v * 4 + 3] : day[v * 4 + 3];
    }
    return { day, night };
  });
}

// ------------------------------------------------------------------------------------------- big faces

export const SPLIT_EDGE = 1.0;          // the faces are cut until no side is longer than this (m)
const BIG_EDGE = 2.5;                   // a face with a side longer than this shades badly: its light is only at its corners

// How much of the surface of a model is in faces too big to shade well (0 to 1)
export function bigFaces(parts) {
  let all = 0, big = 0;
  for (const p of parts) {
    const pos = p.positions, t = p.tris;
    for (let i = 0; i + 2 < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
      const e = (x, y) => Math.hypot(pos[x] - pos[y], pos[x + 1] - pos[y + 1], pos[x + 2] - pos[y + 2]);
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
      all += area;
      if (Math.max(e(a, b), e(b, c), e(c, a)) > BIG_EDGE) big += area;
    }
  }
  return all > 0 ? big / all : 0;
}

// Cuts the faces of a part until no side is longer than edge, with no cracks: a side is cut the same way by the two faces that
// share it (they find it by the places of its ends, also when each face has its own vertices there). The values of the new
// vertices are mixed from the ends of the side: attrs: { name: [array, numbers per vertex] }. tris: a, b, c of each face; mats:
// the material of each face (or null). Stops at maxVerts. Returns { tris, mats, attrs, verts } (attrs as typed arrays of the
// same kinds), or null when nothing was cut.
export function splitFaces({ tris, mats = null, attrs }, edge = SPLIT_EDGE, maxVerts = 60000) {
  const names = Object.keys(attrs), pos = attrs.positions[0];
  let nv = pos.length / 3;
  const store = Object.fromEntries(names.map(n => [n, Array.from(attrs[n][0])]));
  let faces = [];
  for (let i = 0; i + 2 < tris.length; i += 3) faces.push([tris[i], tris[i + 1], tris[i + 2], mats ? mats[i / 3] : 0]);
  const P = (v) => [store.positions[v * 3], store.positions[v * 3 + 1], store.positions[v * 3 + 2]];
  const key = (v) => { const p = P(v); return p.map(x => Math.round(x * 1000)).join(','); };
  const len = (a, b) => { const p = P(a), q = P(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  let cut = false;
  for (let round = 0; round < 12; round++) {
    // the sides to cut, by the places of their ends
    const long = new Set();
    for (const f of faces) for (let s = 0; s < 3; s++) {
      const a = f[s], b = f[(s + 1) % 3];
      if (len(a, b) > edge) { const ka = key(a), kb = key(b); long.add(ka < kb ? ka + '|' + kb : kb + '|' + ka); }
    }
    if (!long.size) break;
    const out = [], made = new Map();         // (a, b) of this face -> its new vertex
    const mid = (a, b) => {
      const id = a < b ? a + ',' + b : b + ',' + a;
      if (made.has(id)) return made.get(id);
      for (const n of names) { const [, w] = attrs[n], s = store[n]; for (let j = 0; j < w; j++) s.push((s[a * w + j] + s[b * w + j]) / 2); }
      made.set(id, nv);
      return nv++;
    };
    const isLong = (a, b) => { const ka = key(a), kb = key(b); return long.has(ka < kb ? ka + '|' + kb : kb + '|' + ka); };
    for (const f of faces) {
      const [a, b, c, m] = f, ab = isLong(a, b), bc = isLong(b, c), ca = isLong(c, a);
      const n = ab + bc + ca;
      if (!n) { out.push(f); continue; }
      if (n === 3) { const x = mid(a, b), y = mid(b, c), z = mid(c, a); out.push([a, x, z, m], [x, b, y, m], [z, y, c, m], [x, y, z, m]); continue; }
      if (n === 1) {
        if (ab) { const x = mid(a, b); out.push([a, x, c, m], [x, b, c, m]); }
        else if (bc) { const x = mid(b, c); out.push([a, b, x, m], [a, x, c, m]); }
        else { const x = mid(c, a); out.push([a, b, x, m], [x, b, c, m]); }
        continue;
      }
      // two sides: the face is turned so the side left whole is c-a ... rotate until the uncut side is the last one
      let q = [a, b, c], l = [ab, bc, ca];
      while (l[2]) { q = [q[1], q[2], q[0]]; l = [l[1], l[2], l[0]]; }
      const [p0, p1, p2] = q, x = mid(p0, p1), y = mid(p1, p2);
      out.push([p0, x, p2, m], [x, p1, y, m], [x, y, p2, m]);
    }
    if (nv > maxVerts) return null;
    faces = out;
    cut = true;
  }
  if (!cut) return null;
  const newTris = new Uint32Array(faces.length * 3), newMats = mats ? new Uint16Array(faces.length) : null;
  faces.forEach((f, i) => { newTris[i * 3] = f[0]; newTris[i * 3 + 1] = f[1]; newTris[i * 3 + 2] = f[2]; if (newMats) newMats[i] = f[3]; });
  const outAttrs = Object.fromEntries(names.map(n => {
    const src = attrs[n][0], Kind = src.constructor;
    const arr = new Kind(store[n].length);
    for (let i = 0; i < arr.length; i++) arr[i] = Kind === Float32Array ? store[n][i] : Math.round(store[n][i]);
    return [n, arr];
  }));
  return { tris: newTris, mats: newMats, attrs: outAttrs, verts: nv };
}
