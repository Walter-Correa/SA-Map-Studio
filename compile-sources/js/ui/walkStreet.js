// SPDX-License-Identifier: MPL-2.0
// The things of the street in "Test in editor", as in the game: what a vehicle, a person, a bullet or an explosion does to the lamp posts, cones, signs, hydrants,
// boxes, pumps and window panes of the map. Each one follows its line of data/object.dat: how hard it has to be struck to come loose (then it flies as
// a body of its own weight, world/looseBody.js), how much breaks it (into its pieces, or away) and what is seen then. Nothing of the map changes: at the end of the
// test, or some time after he is gone, everything is back in its place. The objects of the project do it too, in both modes: the client of SA-MP does the same with
// the objects of a server (seen in it: shots, explosions and vehicles break them, and the server never hears of it).
import * as THREE from 'three';
import { app } from './common.js';
import { LooseBody } from '../world/looseBody.js';

const HEALTH = 1000, BREAKS = 150, FEELS = 20;       // what each one stands, the blow that breaks it at once, and the least one that counts
const NEVER = 9999;                                   // from this limit on it never comes loose
const HARD = 200;                                     // above this limit it also pushes the vehicle back
const GLASS = 0x200 | 0x400;                          // the flags of the .ide of a window pane
const PERSON = 70;                                    // kg of who runs into something
const AWAY = 160, BACK = 25;                          // m and s: how far he has to be, and for how long, for a thing to be back
const BODIES = 24, PIECES = 10;                       // loose things, and broken ones with their pieces in the air, at most
const FALL = 1 / 125, LIFE = [256, 288], FRAME = 1 / 30;     // of the pieces: the weight, and how many frames of the game they last (they fade at the end)
const BREAK_PLUGIN = 0x253F2FD;
const rnd = (a, b) => a + Math.random() * (b - a);
const V = new THREE.Vector3(), W = new THREE.Vector3(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 0, 1);

// name of the model -> its line of object.dat
let rows = null;
const readRows = () => rows ||= app.gd.fs.tryText('data/object.dat').then((text) => {
  const out = new Map();
  for (const line of String(text || '').split(/\r?\n/)) {
    const a = /^\s*(;|\*|#|$)/.test(line) ? [] : line.trim().split(/[\s,]+/), n = (i, or = 0) => { const v = parseFloat(a[i]); return Number.isFinite(v) ? v : or; };
    if (a.length < 12 || !Number.isFinite(+a[1])) continue;
    out.set(a[0].toLowerCase(), {
      mass: n(1, 100), turn: n(2, 100), air: n(3, 0.99), elastic: n(4), sinks: n(5, 50), limit: n(6, NEVER), times: n(7, 1), effect: n(8), blows: n(11) !== 0,
      fxWhen: n(12), fxAt: [n(13), n(14), n(15)], fx: /^(none|noname)$/i.test(a[16] || 'none') ? '' : a[16].toLowerCase(),
      smash: n(17, 1), speed: [n(18), n(19), n(20)], loose: n(21, 0.1), gun: n(22), sparks: n(23) !== 0,
    });
  }
  return out;
}).catch(() => { rows = null; return new Map(); });

// Whether a model has the pieces it breaks into (the breakable part of its geometry)
function hasPieces(buf) {
  const v = new DataView(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength);
  const inside = (at, end) => {
    while (at + 12 <= end) {
      const id = v.getUint32(at, true), size = v.getUint32(at + 4, true), from = at + 12, to = Math.min(end, from + size);
      if (id === BREAK_PLUGIN) { if (size > 4 && v.getUint32(from, true)) return true; } else if ((id === 0x10 || id === 0x1a || id === 0x0f || id === 0x03) && inside(from, to)) return true;
      at = from + size;
    }
    return false;
  };
  return inside(0, v.byteLength);
}

export class WalkStreet {
  // hooks: { col, fx (world/gameFx.js), sound (ui/walkSound.js), blast(x, y, z, kind), water(x, y, z), at() (the person: { x, y, z, vx, vy, mode }), grip() }
  constructor(hooks) {
    Object.assign(this, hooks);
    this.t = 0; this.count = 0;
    this.bodies = new Map();              // uid -> { uid, node, body, row, model, name, hp, from (what was hidden for it) }
    this.gone = [];                       // what is out of its place: { inst or node, c, t (since when he is far) }
    this.broken = [];                     // the ones in pieces: { mesh, parts, mats, ground, normal }
    this.breaks = new Map();              // model -> whether it has pieces (undefined: not read yet)
    this.later = [];                      // explosions that follow: { t, go }
    const st = this.st = app.streamer;
    if (st) st.gone = new Set();
    readRows().then((r) => { if (!this.over) this.rows = r; });
    this.col.street = this;
  }

  // The line of a collider, or null when it is no thing of the street
  of(c) {
    if (c.street !== undefined) return c.street;
    if (!this.rows) return null;
    const b = c.uid && this.bodies.get(c.uid);
    if (b) return (c.street = b.row);
    if (c.kind === 'vehicles') return (c.street = null);
    const def = c.inst?.def || app.gd.models.get(c.node?.userData.model), row = def && this.rows.get(String(def.model || '').toLowerCase());
    if (row && c.node) { const item = app.project.find?.(c.uid); if (!item || item.attach) return (c.street = null); }
    if (row && row.effect >= 200) this.piecesOf(def);
    return (c.street = row ? { ...row, glass: !!((def.flags || 0) & GLASS), model: def.id, name: String(def.model).toLowerCase() } : null);
  }
  piecesOf(def) {
    if (this.breaks.has(def.id)) return;
    this.breaks.set(def.id, true);
    app.gd.readEntry(`${def.model}.dff`).then((buf) => { if (buf) this.breaks.set(def.id, hasPieces(buf)); }).catch(() => {});
  }
  placeOf(c) { const e = c.place.m; return { x: e[12], y: e[13], z: e[14], q: Q.setFromRotationMatrix(M.fromArray(e)).toArray() }; }

  // A vehicle strikes it. force: how hard (mass x speed, in the game's units); at: { x, y, z, nx, ny, nz } of the blow; bike: a bike counts three times as much.
  // null: it stands as a wall. Else { back: how much of the blow the vehicle feels, body: what it became, which takes its share }
  strike(c, force, at, bike = false) {
    const row = this.of(c);
    if (!row || c.loose) return null;
    const loose = this.bodies.has(c.uid), blow = force * (bike ? 3 : 1);
    if (row.effect && blow > FEELS) {
      this.harm(c, row, blow, at);
      if (c.loose) return { back: force / (2 * Math.max(0.1, row.times)), body: null };
    }
    if (loose || row.limit >= NEVER || force <= row.limit) { if (row.glass && force > 50 && !c.cracked) this.crack(c, at); return null; }
    if (row.glass) { this.shatter(c, row, at, force > 300 ? 1 : 0.5); return { back: 0, body: null }; }
    const b = this.free(c, row);
    this.sound.play('crash', at.x, at.y, at.z, Math.min(1, force / 500));
    return { back: row.limit > HARD ? force * 0.2 : 0, body: b?.body || null };
  }
  // It loses health; when it has none, or the blow is a hard one, it breaks
  harm(c, row, blow, at) {
    c.hp = (c.hp ?? HEALTH) - blow * row.times;
    if (!row.effect || (blow * row.times <= BREAKS && c.hp > 0)) { if (row.fx && (row.fxWhen === 1 && blow > 30 || row.fxWhen === 3)) this.shows(c, row, at); return; }
    const p = this.placeOf(c);
    if (row.effect === 1 || (row.effect === 21 && !c.bent)) { c.bent = true; return; }
    if (row.effect >= 200) this.pieces(c, row, blow * row.times > row.smash * BREAKS);
    else this.sound.play('part', p.x, p.y, p.z, 1);
    this.hide(c);
    if (row.blows) this.explodes(p); else if (row.fx) this.shows(c, row, at, p);
  }
  shows(c, row, at, p = this.placeOf(c)) {
    const own = row.fxAt[0] < -500;
    if (own && !at) return;
    const q = own ? [at.x, at.y, at.z] : V.set(...row.fxAt).applyQuaternion(Q.fromArray(p.q)).add(W.set(p.x, p.y, p.z)).toArray();
    this.fx.play(row.fx, q);
  }
  explodes(p, wait = 0) { this.later.push({ t: this.t + wait, go: () => this.blast(p.x, p.y, p.z + 0.5, 'car') }); }

  // Out of its place: nobody sees it nor touches it
  hide(c) {
    const { col } = this, i = col.list.indexOf(c), b = c.uid && this.bodies.get(c.uid);
    c.loose = true;
    if (i >= 0) col.list.splice(i, 1);
    if (b) { this.drop(b); return; }
    if (c.inst) {
      const { st } = this, o = st.shown.get(c.inst.index);
      st.gone.add(c.inst.index);
      if (o) { st.root.remove(o); st.shown.delete(c.inst.index); }
      this.gone.push({ inst: c.inst, c, x: c.inst.x, y: c.inst.y, t: 0 });
    } else if (c.node) {
      c.node.visible = false; c.node.userData.walkSkip = true;
      c.node.userData.walkGone = { show: true };                  // (what an action of the test does to it meanwhile: ui/walkTest.js hide)
      col.items = col.items.filter(q => q !== c);
      this.gone.push({ node: c.node, c, x: c.cx, y: c.cy, t: 0 });
    }
    app.vp.requestRender();
  }
  // It comes loose: from now on it is a body. { uid, node, body }, or null when its model is not there
  free(c, row) {
    if (c.uid && this.bodies.has(c.uid)) return this.bodies.get(c.uid);
    const node = app.editor.models.instantiate(row.model), p = this.placeOf(c);
    if (!node) return null;
    this.dress(c, node);
    this.hide(c);
    const uid = `street:${++this.count}`, one = { uid, node, row, body: new LooseBody(this.col, uid, c.shape, p, row, { grip: this.grip(), water: this.water }), hp: c.hp };
    node.userData = { ...node.userData, kind: 'objects', model: row.model, inGame: true, noPick: true };
    node.traverse((o) => { o.userData.noPick = true; });
    app.vp.scene.add(node);
    this.bodies.set(uid, one);
    this.show(one);
    this.col.extra.set(uid, node);
    // (its collider at once: the others are looked for again a moment later)
    const q = { shape: c.shape, node, place: new c.place.constructor(), kind: 'objects', uid, cx: 0, cy: 0, cz: 0, rad: 0, body: one.body, street: row, hp: c.hp };
    this.col.placeOf(q); this.col.items.push(q); this.col.byUid.set(uid, q);
    if (/hydrant/.test(row.name)) { this.fx.play('water_hydrant', [p.x, p.y, p.z], { seconds: 20 }); this.sound.play('splash', p.x, p.y, p.z, 0.5); }
    if (this.bodies.size > BODIES) this.drop(this.bodies.values().next().value);
    return one;
  }
  // The textures the project gave to the object
  dress(c, node) { const o = c.uid && app.project.find(c.uid); return o?.materials?.length ? app.editor.models.applyMaterials(node, o.materials).catch(() => { }) : null; }
  drop(b) { b.node.removeFromParent(); this.bodies.delete(b.uid); this.col.forget(b.uid); }
  show(b) { const { body: d, node: n } = b; n.position.set(d.x, d.y, d.z); n.quaternion.fromArray(d.q); n.updateMatrixWorld(true); }

  // ------------------------------------------------------------- broken
  crack(c, at) { c.cracked = true; this.sound.play('glass', at.x, at.y, at.z, 0.5); }
  shatter(c, row, at, strong = 1) {
    const s = c.shape, p = this.placeOf(c), n = Math.min(40, 14 + Math.round((s.hi[0] - s.lo[0] + s.hi[1] - s.lo[1]) * (s.hi[2] - s.lo[2]) * 3));
    Q.fromArray(p.q);
    for (let i = 0; i < n; i++) {
      V.set(rnd(s.lo[0], s.hi[0]), rnd(s.lo[1], s.hi[1]), rnd(s.lo[2], s.hi[2])).applyQuaternion(Q);
      this.fx.emit('prt_glass', p.x + V.x, p.y + V.y, p.z + V.z, rnd(-1.2, 1.2) * strong - (at?.nx || 0) * 2, rnd(-1.2, 1.2) * strong - (at?.ny || 0) * 2, rnd(-0.5, 1.5), { size: 0.03, life: 0.25 });
    }
    this.sound.play('glass', p.x, p.y, p.z, 1);
    this.hide(c);
  }
  // Into the pieces of its model (one for each of its materials), or into its triangles when the blow was a very hard one
  pieces(c, row, small, dressed = null) {
    const from = dressed || (this.breaks.get(row.model) !== false && app.editor.models.instantiate(row.model));
    if (!from) return;
    const wait = !dressed && this.dress(c, from);
    if (wait) { wait.then(() => { if (!this.over) this.pieces(c, row, small, from); }); return; }
    const p = this.placeOf(c), parts = [], pos = [], extra = new Map(), mats = [], groups = [];
    from.position.set(p.x, p.y, p.z); from.quaternion.fromArray(p.q); from.updateMatrixWorld(true);
    from.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry?.attributes.position) return;
      const g = o.geometry, at = g.attributes, ix = g.index?.array, all = ix ? ix.length : at.position.count, list = [o.material].flat();
      for (const k of (g.groups.length ? g.groups : [{ start: 0, count: all, materialIndex: 0 }])) {
        const m = list[k.materialIndex || 0], end = Math.min(all, k.start + k.count);
        if (!m || end <= k.start) continue;
        const first = pos.length / 3;
        for (let i = k.start; i < end; i++) {
          const v = ix ? ix[i] : i;
          V.fromBufferAttribute(at.position, v).applyMatrix4(o.matrixWorld);
          pos.push(V.x, V.y, V.z);
          for (const name in at) {
            if (name === 'position') continue;
            const a = at[name], e = extra.get(name) || extra.set(name, { size: a.itemSize, norm: a.normalized, type: a.array.constructor, list: [], n: 0 }).get(name);
            while (e.n < pos.length / 3 - 1) { for (let q = 0; q < e.size; q++) e.list.push(0); e.n++; }
            for (let q = 0; q < e.size; q++) e.list.push(a.array[v * a.itemSize + q]);
            e.n++;
          }
        }
        const count = pos.length / 3 - first, mine = m.clone();
        // (the copy keeps what the material does with the light of the hour)
        mine.onBeforeCompile = m.onBeforeCompile; mine.customProgramCacheKey = m.customProgramCacheKey;
        Object.assign(mine, { transparent: true, side: THREE.DoubleSide }); mine.userData = { opacity: m.opacity };
        groups.push({ start: first, count, materialIndex: mats.length }); mats.push(mine);
        for (let i = 0; i < count; i += small ? 3 : count) parts.push({ from: first + i, count: small ? 3 : count });
      }
    });
    if (!parts.length) return;
    const geo = new THREE.BufferGeometry(), P = new THREE.BufferAttribute(new Float32Array(pos), 3), n = pos.length / 3;
    P.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', P);
    for (const [name, e] of extra) { while (e.n < n) { for (let q = 0; q < e.size; q++) e.list.push(0); e.n++; } geo.setAttribute(name, new THREE.BufferAttribute(new e.type(e.list), e.size, e.norm)); }
    for (const g of groups) geo.addGroup(g.start, g.count, g.materialIndex);
    const mesh = new THREE.Mesh(geo, mats);
    mesh.frustumCulled = false; mesh.userData.inGame = mesh.userData.noPick = true;
    app.vp.scene.add(mesh);
    const s = c.shape;
    V.set(s.cx, s.cy, s.cz).applyQuaternion(Q.fromArray(p.q));
    this.col.near(p.x + V.x, p.y + V.y, p.z, 3);
    const g = this.col.floor(p.x + V.x, p.y + V.y, p.z + V.z + 0.25, p.z - 30, this.col.list.filter(q => q.kind !== 'vehicles'));
    for (const q of parts) {
      // (each one turns around its middle, and lies flat on its thinnest side)
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], a = q.from * 3, e = a + q.count * 3, inv = Q.fromArray(p.q).invert().clone();
      for (let i = a; i < e; i += 3) { V.set(pos[i] - p.x, pos[i + 1] - p.y, pos[i + 2] - p.z).applyQuaternion(inv); pos[i] = V.x; pos[i + 1] = V.y; pos[i + 2] = V.z; for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); } }
      const mid = lo.map((v, k) => (v + hi[k]) / 2), long = lo.map((v, k) => hi[k] - v), thin = long.indexOf(Math.min(...long));
      q.own = new Float32Array(q.count * 3);
      for (let i = 0; i < q.own.length; i++) q.own[i] = pos[a + i] - mid[i % 3];
      q.q = new THREE.Quaternion().fromArray(p.q); q.p = new THREE.Vector3(...mid).applyQuaternion(q.q).add(W.set(p.x, p.y, p.z));
      q.v = new THREE.Vector3(...row.speed.map(v => v + rnd(-row.loose, row.loose)));
      q.axis = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(); q.spin = rnd(3, 6) * Math.PI / 180;
      q.face = new THREE.Vector3(thin === 0 ? 1 : 0, thin === 1 ? 1 : 0, thin === 2 ? 1 : 0); q.size = long[thin] / 2; q.life = rnd(...LIFE); q.still = false;
    }
    this.broken.push({ mesh, parts, mats, small, sparks: row.sparks, ground: g ? g.z : p.z - 30, up: g ? new THREE.Vector3(g.nx, g.ny, g.nz) : UP.clone(), age: 0 });
    if (this.broken.length > PIECES) this.sweep(this.broken.shift());
    this.sound.play('crash', p.x, p.y, p.z, 0.8);
  }
  sweep(b) { b.mesh.removeFromParent(); b.mesh.geometry.dispose(); for (const m of b.mats) m.dispose(); }
  tickPieces(b, dt) {
    const ts = dt * 50, P = b.mesh.geometry.attributes.position, A = P.array;
    let last = 0, moved = false;
    b.age += dt / FRAME;
    for (const q of b.parts) {
      q.life -= dt / FRAME; last = Math.max(last, q.life);
      if (q.still) continue;
      moved = true;
      q.v.z -= FALL * ts;
      q.p.addScaledVector(q.v, ts);
      if (b.age >= 5) {
        const f = V.copy(q.face).applyQuaternion(q.q), a = f.angleTo(b.up);
        if (a > 0.01) { W.crossVectors(f, b.up); if (W.lengthSq() > 1e-8) q.q.premultiply(Q.setFromAxisAngle(W.normalize(), Math.min(a, a * ts / 20))); }
      } else q.q.multiply(Q.setFromAxisAngle(q.axis, q.spin * ts));
      if (q.p.z - q.size < b.ground) this.lands(b, q, ts);
      for (let i = 0, k = q.from * 3; i < q.own.length; i += 3, k += 3) { V.set(q.own[i], q.own[i + 1], q.own[i + 2]).applyQuaternion(q.q).add(q.p); A[k] = V.x; A[k + 1] = V.y; A[k + 2] = V.z; }
    }
    if (moved) P.needsUpdate = true;
    const seen = Math.max(0, Math.min(1, last * (b.small ? 8 : 2) / 255));
    for (const m of b.mats) m.opacity = m.userData.opacity * seen;
    return last > 0;
  }
  lands(b, q, ts) {
    const v = q.v.addScaledVector(b.up, -2 * 0.85 * q.v.dot(b.up)), l = v.length();
    v.add(W.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(ts * 0.05)).normalize().multiplyScalar(l * 0.8);
    q.spin = 0; q.p.z = b.ground + q.size;
    if (l < 0.05) q.still = true;
    if (b.small) { if (q.still) q.life = rnd(32, 64); return; }
    for (let i = 0; i < 4; i++) this.fx.emit('prt_smokeii_3_expand', q.p.x + rnd(-0.5, 0.5), q.p.y + rnd(-0.5, 0.5), q.p.z, rnd(-0.15, 0.15), rnd(-0.15, 0.15), 0, { r: 1, g: 1, b: 1, a: 0.1, size: 0.3, life: 0.15 });
    if (b.sparks) for (let i = 0; i < Math.min(12, l * 100); i++) this.fx.emit('prt_spark', q.p.x, q.p.y, q.p.z, rnd(-2, 2), rnd(-2, 2), rnd(0.5, 2.5), { life: rnd(0.3, 0.8) });
    if (l > 0.06) this.sound.play('part', q.p.x, q.p.y, q.p.z, Math.min(1, l * 4));
  }

  // ------------------------------------------------------------- what else strikes them
  // A bullet (few: one of the many of a shotgun). h: where it went in, { x, y, z, nx, ny, nz, c }
  shot(h, dx, dy, dz, few = false) {
    const c = h.c, row = c && this.of(c);
    if (!row || c.loose) return;
    if (row.glass) { if (c.cracked) { if (Math.random() < 0.25) this.shatter(c, row, h); } else this.crack(c, h); return; }
    if (row.effect >= 200) { this.harm(c, row, row.gun === 1 ? 151 : row.gun === 2 ? 151 * row.smash : 50, h); return; }
    let hit = c;
    if (row.times < 99.9 && (row.limit <= 0 || this.bodies.has(c.uid))) {
      const b = this.free(c, row);
      if (b) { this.knock(b, h, dx, dy, dz, few ? 0.4 : 2); hit = this.col.byUid.get(b.uid) || c; }
    }
    // (every bullet hurts it too, so an explosive barrel blows up with the first one)
    if (row.effect) this.harm(hit, row, 50, h);
  }
  // A blow of a person: hard (0 to 1)
  hitBy(h, dx, dy, hard = 0.5) {
    const c = h.c, row = c && this.of(c);
    if (!row || c.loose) return;
    if (row.glass) { this.shatter(c, row, h); return; }
    if (row.effect) this.harm(c, row, row.gun === 1 && hard > 0.4 ? 151 : 50 * hard, h);
    if (c.loose || (row.limit > 0 && !this.bodies.has(c.uid))) return;
    const b = this.free(c, row);
    if (b) this.knock(b, h, dx, dy, 0.2, 5 * hard);
  }
  knock({ body: d }, h, dx, dy, dz, force) {
    const px = h.x - d.x, py = h.y - d.y, pz = h.z - d.z;
    d.push(dx * force, dy * force, dz * force); d.twist(dx * force, dy * force, dz * force, px, py, pz); d.awake = 1;
  }
  // An explosion: what it pulls out, breaks or makes explode too
  blown(x, y, z, wide, push) {
    if (!this.rows) return;
    this.col.near(x, y, z, wide);
    for (const c of [...this.col.list]) {
      const row = this.of(c);
      if (!row || c.loose) continue;
      const p = this.placeOf(c), l = Math.hypot(p.x - x, p.y - y, p.z - z);
      if (l >= wide) continue;
      if (row.blows && !c.fuse) { c.fuse = true; const q = { ...p }; this.later.push({ t: this.t + rnd(0.1, 0.4), go: () => { if (c.loose) return; this.hide(c); this.blast(q.x, q.y, q.z + 0.5, 'car'); } }); continue; }
      const k = Math.min(1, 2 * (wide - l) / wide), out = push > row.limit;
      if (out && row.glass) { this.shatter(c, row, null, 2); continue; }
      if (row.effect) this.harm(c, row, 300 * k, null);
      if (c.loose || !(out || this.bodies.has(c.uid))) continue;
      const b = this.free(c, row), d = b?.body;
      if (!d) continue;
      const s = d.mass / 1400 * k * push, dx = (p.x - x) / (l || 1), dy = (p.y - y) / (l || 1), dz = Math.max(0.3, (p.z - z) / (l || 1));
      d.push(dx * s, dy * s, dz * s); d.twist(dx * s * 0.3, dy * s * 0.3, dz * s * 0.3, rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(0, 0.6)); d.awake = 1;
    }
  }
  // Who walks into something light pushes it
  walked(me, dt) {
    // (what is ahead of him stops him before it gives in: how fast he came counts)
    const v = this.pace = Math.max(me.speed || 0, (this.pace || 0) - 12 * dt);
    if (me.mode !== 'ground' || v < 0.8) return;
    const dx = -Math.sin(me.heading), dy = Math.cos(me.heading), out = [];
    this.col.near(me.x, me.y, me.z + 1, 2);
    for (const c of [...this.col.list]) {
      const row = c.kind === 'vehicles' ? null : this.of(c);
      if (!row || c.loose || row.glass || Math.abs(c.cx - me.x) > c.rad + 1 || Math.abs(c.cy - me.y) > c.rad + 1) continue;
      const loose = this.bodies.has(c.uid), force = PERSON * v / 50 * 1.05;
      if (!loose && force <= row.limit) continue;
      for (const h of [0.35, 0.9]) {
        out.length = 0;
        const hit = this.col.contacts(me.x + dx * 0.18, me.y + dy * 0.18, me.z + h, 0.36, out, [c]).find(k => k.nx * dx + k.ny * dy < -0.3);
        if (!hit) continue;
        const b = this.free(c, row);
        if (b) { const d = b.body, vn = v / 50 - (d.mx * dx + d.my * dy); if (vn > 0) this.knock(b, { x: me.x + dx * 0.4, y: me.y + dy * 0.4, z: me.z + h }, dx, dy, 0.05, vn / (1 / PERSON + 1 / d.mass)); }
        break;
      }
    }
  }

  // ------------------------------------------------------------- every frame
  tick(dt, onFoot) {
    this.t += dt;
    if (!this.rows) return;
    const me = this.at(), { col } = this;
    if (onFoot) this.walked(me, dt);
    for (const b of [...this.bodies.values()]) {
      const q = col.byUid.get(b.uid);
      if (q) { q.body = b.body; q.hp ??= b.hp; b.hp = q.hp; }
      if (b.body.update(dt)) {
        this.show(b);
        if (q) col.placeOf(q);
        if (b.body.blow && b.body.hit * 50 > 1.2 && this.t > (b.heard || 0)) { b.heard = this.t + 0.15; this.sound.play('part', b.body.x, b.body.y, b.body.z, Math.min(1, b.body.hit * 5)); }
        if (b.body.z < -120) this.drop(b);
      } else if (Math.hypot(b.body.x - me.x, b.body.y - me.y) > AWAY) this.drop(b);
    }
    this.broken = this.broken.filter((b) => { if (this.tickPieces(b, dt)) return true; this.sweep(b); return false; });
    if (this.later.length) { const now = this.later.filter(l => this.t >= l.t); this.later = this.later.filter(l => this.t < l.t); for (const l of now) l.go(); }
    // (a while after he is far, each one is in its place again)
    if (this.gone.length) this.gone = this.gone.filter((g) => {
      g.t = Math.hypot(g.x - me.x, g.y - me.y) > AWAY ? g.t + dt : 0;
      if (g.t < BACK) return true;
      this.put(g);
      return false;
    });
    if (this.bodies.size || this.broken.length) app.vp.requestRender();
  }
  put({ inst, node, c }) {
    c.loose = c.cracked = c.bent = c.fuse = false; c.hp = undefined;
    if (inst) { this.st.gone.delete(inst.index); this.st.dirty = true; } else if (node) { node.visible = node.userData.walkGone?.show ?? true; node.userData.walkSkip = false; delete node.userData.walkGone; }
  }
  dispose() {
    this.over = true;
    for (const b of [...this.bodies.values()]) this.drop(b);
    for (const b of this.broken) this.sweep(b);
    for (const g of this.gone) this.put(g);
    this.gone = []; this.broken = []; this.later = [];
    if (this.st) { this.st.gone = null; this.st.dirty = true; }
    if (this.col.street === this) this.col.street = null;
  }
}
