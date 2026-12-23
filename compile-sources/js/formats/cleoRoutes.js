// SPDX-License-Identifier: MPL-2.0
// Singleplayer objects that move by stages (see editor/moveRoute.js): a CLEO script made with the editor's assembler.
// The object goes from point to point of its route (its stops and the steps of a big turn), its position and rotation interpolated every
// frame; at a stop it waits and goes on, or stays. It follows the same rules as the Pawn of the Multiplayer (routePawn) and the editor's
// test (RouteRunner): the actions ask through ROUTE_REQ (routeRequest) to start it, stop it, send it to the next stop or to one stop.
import { int, flt, lv, ref, nearScript, loadModel, loadKids, attachKids, dropKids, objectSpeed, ROUTE_REQ, routeRequest } from './cleo.js';

const PLAYER = 31, T0 = 30, T1 = 29, T2 = 28, T3 = 27, T6 = 24; // the shared variables of nearScript's scripts
// created, object, the point it is at, the point it goes to (-1 still, -2 waiting), when the way began (or when the wait ends), the way
// along the points (1 or -1), what it does (-1 nothing, -2 goes on by itself, a point: goes there and stays)
export const ROUTE_VARS = 7;
// The most objects one of these takes along (its group, see moveRoute.js groupMembers, or the ones attached to it): their handles stay in the
// script (label 'kh' + i), not in its variables. The game keeps 350 objects at once, the ones of the map near the player among them
export const ROUTE_KIDS_MAX = 100;
const REPEAT_CODE = { cycle: 0, pingpong: 1, once: 2 };

// items: { rid (its place among the routes of the mod: what the actions ask for), model, pts (the points of moveRoute.js routeTrack:
// { pose: { x, y, z, rx, ry, rz }, stop, wait (ms), time (s of the way to it) }), repeat, auto (starts by itself), kids }
export function routesScript(items) {
  const list = items.map(e => {
    const xs = e.pts.map(p => p.pose.x), ys = e.pts.map(p => p.pose.y), zs = e.pts.map(p => p.pose.z);
    const mid = (v) => (Math.min(...v) + Math.max(...v)) / 2;
    const reach = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)) / 2;
    const kids = (e.kids || []).slice(0, ROUTE_KIDS_MAX);
    // (the near test is made at the middle of the route: a long route keeps its object while the player is near any part of it)
    return { ...e, kids, vars: ROUTE_VARS, x: mid(xs), y: mid(ys), z: mid(zs), reach, rep: REPEAT_CODE[e.repeat] ?? 1 };
  });
  const radius = 150 + Math.max(0, ...list.map(e => e.reach));
  const V = (base) => ({ made: lv(base), obj: lv(base + 1), at: lv(base + 2), to: lv(base + 3), t0: lv(base + 4), dir: lv(base + 5), state: lv(base + 6) });
  // Puts the object at the fraction T1 of the way from the pose `from` to `to`
  const place = (a, from, to, obj) => {
    const axes = (f, t, op) => {
      [T2, T3, T6].forEach((v, k) => {
        a.op(0x0087, lv(v), lv(T1));
        a.op(0x0013, lv(v), flt(t[k] - f[k]));
        a.op(0x000B, lv(v), flt(f[k]));
      });
      a.op(op, obj, lv(T2), lv(T3), lv(T6));
    };
    axes([from.x, from.y, from.z], [to.x, to.y, to.z], 0x01BC);
    axes([from.rx, from.ry, from.rz], [to.rx, to.ry, to.rz], 0x0453);
  };
  // The ways between two points next to each other: [from, to]; a cycle goes only forward (its last point is the first one again)
  const ways = (e) => {
    const M = e.pts.length - 1, out = [];
    for (let k = 1; k <= M; k++) {
      out.push([k - 1, k]);
      if (e.rep !== 0) out.push([k, k - 1]);
    }
    return out;
  };
  // A stop's point (the first one with that stop)
  const stopPoint = (e, s) => e.pts.findIndex(p => p.stop === s);
  // The next stop from the stop point `p` going the way `d` (turning at the ends), as the Pawn's Route_Op does
  const nextStop = (e, p, d) => {
    const M = e.pts.length - 1;
    let g = p;
    if (e.rep === 0) {
      do g++; while (g < M && e.pts[g].stop < 0);
      return g >= M ? 0 : g;
    }
    for (let n = 0; n < 4 * (M + 1); n++) {
      g += d;
      if (g < 0 || g > M) { d = -d; g = p + d; }
      if (e.pts[g].stop >= 0) return g;
    }
    return p;
  };
  return nearScript(list, {
    radius, wait: 0,
    save: (a, e, i, base) => {
      const v = V(base);
      a.op(0x00D6, int(0)).op(0x0039, v.made, int(1)).op(0x004D, ref('sk' + i));
      a.op(0x00D6, int(0)).op(0x03CA, v.obj).op(0x004D, ref('sj' + i));
      a.op(0x0108, v.obj);
      a.label('sj' + i);
      dropKids(a, e.kids, 'kh' + i, 'kc' + i);
      a.op(0x0006, v.made, int(0));                                                                // made again (at its first stop) after the save
      a.label('sk' + i);
    },
    spawn: (a, e, i, base) => {
      const v = V(base), p0 = e.pts[0].pose;
      loadKids(a, e.kids, 'ka' + i);
      loadModel(a, e.model, 'r' + i);
      a.op(0x029B, int(e.model), flt(p0.x), flt(p0.y), flt(p0.z), v.obj);
      a.op(0x0453, v.obj, flt(p0.rx), flt(p0.ry), flt(p0.rz));
      a.op(0x0249, int(e.model));
      attachKids(a, e.kids, base + 1, false, 'kh' + i, 'ka' + i);
      a.op(0x0006, v.at, int(0)).op(0x0006, v.to, int(-1)).op(0x0006, v.dir, int(1)).op(0x0006, v.state, int(e.auto ? -2 : -1));
      if (e.auto && e.pts.length > 1) a.op(0x01BD, v.t0).op(0x0050, ref('nx' + i));
    },
    manage: (a, e, i, base) => {
      const v = V(base), n = 'n' + i, M = e.pts.length - 1;
      a.op(0x00D6, int(0)).op(0x03CA, v.obj).op(0x004D, ref('rz' + i));
      a.jump('ro' + i);
      a.label('rz' + i);
      dropKids(a, e.kids, 'kh' + i, 'kd' + i);
      a.op(0x0006, v.made, int(0));                                                                // gone: made again when the player is near
      a.jump(n);
      a.label('ro' + i);
      // What an action asks (ROUTE_REQ): 0 start, 32 stop, 64 the next stop, 96 + a stop: go there
      const key = routeRequest(e.rid, 0, 0);
      a.op(0x0AB4, int(ROUTE_REQ), lv(T0));
      a.op(0x00D6, int(1)).op(0x0029, lv(T0), int(key)).op(0x001B, int(key + 128), lv(T0)).op(0x004D, ref('rm' + i));
      a.op(0x0AB3, int(ROUTE_REQ), int(0));
      a.op(0x0A8F, lv(T0), int(key), lv(T0));                                                      // the result is the last parameter
      // stop: at the next stop (a wait ends there)
      a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(32)).op(0x004D, ref('q1' + i));
      a.op(0x0006, v.state, int(-1));
      a.op(0x00D6, int(0)).op(0x0039, v.to, int(-2)).op(0x004D, ref('rm' + i));
      a.op(0x0006, v.to, int(-1));
      a.jump('rm' + i);
      a.label('q1' + i);
      // the others only when it is not on its way
      a.op(0x00D6, int(0)).op(0x0029, v.to, int(0)).op(0x004D, ref('q2' + i));
      a.jump('rm' + i);
      a.label('q2' + i);
      if (M > 0) {
        // start: it goes on by itself (once: back the other way from an end)
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(0)).op(0x004D, ref('q3' + i));
        a.op(0x0006, v.state, int(-2));
        if (e.rep === 2) {
          a.op(0x00D6, int(0)).op(0x0039, v.at, int(M)).op(0x004D, ref('s1' + i)).op(0x0006, v.dir, int(-1));
          a.label('s1' + i);
          a.op(0x00D6, int(0)).op(0x0039, v.at, int(0)).op(0x004D, ref('s2' + i)).op(0x0006, v.dir, int(1));
          a.label('s2' + i);
        }
        a.op(0x01BD, v.t0).op(0x0050, ref('nx' + i));
        a.jump('rm' + i);
        a.label('q3' + i);
        // the next stop: T1 = its point, from the stop it is at (and the way it goes)
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(64)).op(0x004D, ref('q4' + i));
        e.pts.forEach((p, k) => {
          if (p.stop < 0 || (e.rep === 0 && k === M)) return;
          for (const d of e.rep === 0 ? [1] : [1, -1]) {
            const skip = `nq${i}_${k}_${d > 0 ? 'f' : 'b'}`;
            if (e.rep === 0) a.op(0x00D6, int(0)).op(0x0039, v.at, int(k)).op(0x004D, ref(skip));
            else a.op(0x00D6, int(1)).op(0x0039, v.at, int(k)).op(0x0039, v.dir, int(d)).op(0x004D, ref(skip));
            a.op(0x0006, lv(T1), int(nextStop(e, k, d)));
            a.jump('gt' + i);
            a.label(skip);
          }
        });
        a.jump('rm' + i);
        a.label('q4' + i);
        // go to one stop: T1 = its point
        const stops = [...new Set(e.pts.map(p => p.stop).filter(s => s >= 0))];
        for (const s of stops) {
          a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(96 + s)).op(0x004D, ref(`gq${i}_${s}`));
          a.op(0x0006, lv(T1), int(stopPoint(e, s)));
          a.jump('gt' + i);
          a.label(`gq${i}_${s}`);
        }
        a.jump('rm' + i);
        // There (the point T1) and stays: the way towards it (a cycle only goes forward)
        a.label('gt' + i);
        a.op(0x00D6, int(0)).op(0x003B, lv(T1), v.at).op(0x004D, ref('g1' + i));
        a.op(0x0006, v.state, int(-1)).op(0x0006, v.to, int(-1));                                  // (it is there: a wait ends and it stays)
        a.jump('rm' + i);
        a.label('g1' + i);
        a.op(0x0085, v.state, lv(T1));
        if (e.rep !== 0) {
          a.op(0x0006, v.dir, int(1));
          a.op(0x00D6, int(0)).op(0x001D, v.at, lv(T1)).op(0x004D, ref('g2' + i)).op(0x0006, v.dir, int(-1));
          a.label('g2' + i);
        }
        a.op(0x01BD, v.t0).op(0x0050, ref('nx' + i));
      }
      a.label('rm' + i);
      // Waiting at a stop: it goes on when the wait ends
      a.op(0x00D6, int(0)).op(0x0039, v.to, int(-2)).op(0x004D, ref('w1' + i));
      a.op(0x01BD, lv(T0));
      a.op(0x00D6, int(0)).op(0x001D, lv(T0), v.t0).op(0x004D, ref(n));
      a.op(0x0006, v.to, int(-1));
      a.op(0x00D6, int(0)).op(0x0039, v.state, int(-2)).op(0x004D, ref(n));
      a.op(0x0050, ref('nx' + i));
      a.jump(n);
      a.label('w1' + i);
      // On its way: the fraction of the way's time that went by, from the point it is at to the one it goes to
      for (const [f, t] of ways(e)) {
        const skip = `wy${i}_${f}_${t}`, ms = Math.max(1, Math.round(e.pts[Math.max(f, t)].time * 1000));
        a.op(0x00D6, int(1)).op(0x0039, v.at, int(f)).op(0x0039, v.to, int(t)).op(0x004D, ref(skip));
        a.op(0x01BD, lv(T1)).op(0x0062, lv(T1), v.t0).op(0x0093, lv(T1), lv(T1)).op(0x0017, lv(T1), flt(ms));
        a.op(0x0006, lv(T0), int(0));
        a.op(0x00D6, int(0)).op(0x0021, lv(T1), flt(1)).op(0x004D, ref(`wc${i}_${f}_${t}`));
        a.op(0x0007, lv(T1), flt(1)).op(0x0006, lv(T0), int(1));                                   // arrived
        a.label(`wc${i}_${f}_${t}`);
        place(a, e.pts[f].pose, e.pts[t].pose, v.obj);
        objectSpeed(a, v.obj, lv(T6), e.pts[f].pose, e.pts[t].pose, ms);                              // (who stands on it goes along)
        a.op(0x00D6, int(0)).op(0x0039, lv(T0), int(1)).op(0x004D, ref(n));
        objectSpeed(a, v.obj, lv(T6));
        a.op(0x000A, v.t0, int(ms));                                                               // (the next way starts when this one ended)
        a.jump(`ar${i}_${t}`);
        a.label(skip);
      }
      a.jump(n);
      // Arrived at the point p: a step goes on; it stops at the stop it was sent to; else it waits there and goes on, or stays
      e.pts.forEach((pt, k) => {
        if (!k && e.rep === 0) return;                                                              // (a cycle reaches its first point as the last)
        const p = e.rep === 0 && k === M ? 0 : k, at = e.pts[p];
        a.label(`ar${i}_${k}`);
        a.op(0x0006, v.at, int(p)).op(0x0006, v.to, int(-1));
        if (p !== k) a.op(0x0453, v.obj, flt(at.pose.rx), flt(at.pose.ry), flt(at.pose.rz));     // its turn written as at the start
        if (at.stop < 0) { a.op(0x0050, ref('nx' + i)); a.jump(n); return; }
        const u = `${i}_${k}`;
        a.op(0x00D6, int(0)).op(0x0029, v.state, int(0)).op(0x004D, ref('a1' + u));
        a.op(0x00D6, int(0)).op(0x0039, v.state, int(p)).op(0x004D, ref('a0' + u));
        a.op(0x0006, v.state, int(-1));
        a.jump(n);
        a.label('a0' + u);
        a.op(0x0050, ref('nx' + i));
        a.jump(n);
        a.label('a1' + u);
        a.op(0x00D6, int(0)).op(0x0039, v.state, int(-2)).op(0x004D, ref(n));
        if (e.rep === 2 && (p === M || p === 0)) {
          // once: it stops at the end it went to, turned to go back
          const d = p === M ? 1 : -1;
          a.op(0x00D6, int(0)).op(0x0039, v.dir, int(d)).op(0x004D, ref('a2' + u));
          a.op(0x0006, v.state, int(-1)).op(0x0006, v.dir, int(-d));
          a.jump(n);
          a.label('a2' + u);
        }
        if (at.wait > 0) {
          a.op(0x0006, v.to, int(-2)).op(0x000A, v.t0, int(at.wait));
          a.jump(n);
        } else {
          a.op(0x0050, ref('nx' + i));
          a.jump(n);
        }
      });
    },
    subs: (a) => {
      // The next point the way it goes (it turns at the ends): its way starts at t0 (now, or when the way before or the wait ended)
      list.forEach((e, i) => {
        const v = V(e.base), M = e.pts.length - 1;
        a.label('nx' + i);
        a.op(0x0A8E, v.at, v.dir, lv(T0));                                                         // T0 = at + dir
        a.op(0x00D6, int(21)).op(0x001B, int(0), lv(T0)).op(0x0019, lv(T0), int(M)).op(0x004D, ref('nk' + i));
        a.op(0x0006, lv(T0), int(0)).op(0x0062, lv(T0), v.dir).op(0x0085, v.dir, lv(T0));
        a.op(0x0A8E, v.at, v.dir, lv(T0));                                                         // T0 = at + dir
        a.op(0x00D6, int(21)).op(0x001B, int(0), lv(T0)).op(0x0019, lv(T0), int(M)).op(0x004D, ref('nk' + i));
        a.op(0x0051);
        a.label('nk' + i);
        a.op(0x0085, v.to, lv(T0));
        a.op(0x0051);
        if (e.kids.length) a.label('kh' + i).raw(new Uint8Array(4 * e.kids.length));
      });
    },
  });
}
