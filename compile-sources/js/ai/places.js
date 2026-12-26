// SPDX-License-Identifier: MPL-2.0
// Whole places in one command, for the AI: a square, a military base, a police roadblock, a street closed by a gate, a camp, a market. What people ask for in one sentence takes an AI
// many searches and pictures when it goes piece by piece; here the pieces are known (each one was seen in the editor), each looks to the right way, and the
// place has the size it needs. A plan has its middle at 0, 0, the entrance down (-y) and the back up (+y); siteOf turns it on the map.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import * as P from '../editor/project.js';
import { dice, newSeed } from '../editor/scatter.js';
import { AiError, rest } from './link.js';
import { boxOf, COMMANDS, footOf, frontOf, loadModels, stand, whereOf } from './commands.js';
import { clearSite, fitSite, freeName, inTheWay, siteOf } from './build.js';
import { matrixOf } from './land.js';
import { markPlace } from './mark.js';
import { num } from './query.js';
import { streetNear } from './street.js';

const ACROSS = ['roadblock', 'street_gate', 'jump'];         // (their place is a street, and they are turned with it)
const D2R = Math.PI / 180, R2D = 180 / Math.PI, SIZES = ['small', 'medium', 'large'];
const DISCS = [[6964, 8.45], [4206, 12.35], [4206, 12.35]];          // the disc of water of each size of pond, and how far from its middle the rocks stand (it goes 0.2 m farther)
const BACK = 90, FRONT = -90, LEFT = 180, RIGHT = 0;
// A thing of a plan: one model, or the ones it may be (the first that this game has); look: the way its front looks, null when it has none; more: { rz, up, near }
const it = (models, x, y, look = null, more = {}) => ({ models: [].concat(models), x, y, look, ...more });
const ring = (n, r, from, f) => Array.from({ length: n }, (_, i) => { const a = (from + i * 360 / n) * D2R; return f(Math.cos(a) * r, Math.sin(a) * r, a * R2D, i); });

// Each one gives { half: [x, y], things, vehicles, people, fence, gate }, for a size (0 to 2)
const PLANS = {
  square(s) {
    const big = s === 2, r = [5, 6.5, 13][s], half = [8, 11.5, 18][s], n = [4, 6, 8][s], c = half - 1.5;
    return {
      half: [half, half],
      things: [
        ...(big ? [it(6965, 0, 0, null, { rz: 0, sunk: 0.02 }), it(6964, 0, 0, null, { with: 0, up: -3.99 })] : [it(3515, 0, 0)]),
        ...ring(n, r, 90, (x, y, a) => it(1280, x, y, a + 180)),
        ...ring(n, r, 90 + 180 / n, (x, y, a) => it([1361, 949], x, y, null, { rz: a })),
        ...[[-c, -c], [c, -c], [c, c], [-c, c]].map(([x, y]) => it(1232, x, y)),
        it([1300, 1359], -2.5, -c, FRONT), it([1300, 1359], 2.5, c, BACK),
        ...(s ? [[-1, 0], [1, 0]].map(([x]) => it(1281, x * (c - 0.5), 0, null, { rz: 90 })) : []),
        ...(s ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => it(792, x * c * 0.62, y * c)) : []),
      ],
    };
  },
  military_base(s) {
    const [w, d] = [[36.3, 36.3], [48.4, 48.4], [72.6, 72.6]][s], x = w / 2, y = d / 2, big = s === 2;
    const nest = (cx, cy) => [...[0, 1].flatMap(up => [-60, -20, 20, 60].map((a, i) => { const q = (FRONT + a + up * 12) * D2R; return it(2060, cx + Math.cos(q) * 1.7, cy + Math.sin(q) * 1.7, null, { rz: q * R2D + 90, up: up * 0.28 + i * 0.006, near: true }); })), it(2985, cx, cy, FRONT)];
    return {
      half: [x, y], fence: { model: 987, at: [[-x, -y], [x, -y], [x, y], [-x, y]], opening: 12 }, gate: { model: 980, xs: [0], y: -y + 0.4, slide: 11.6 },
      things: [
        it(3881, 10.5, -y + 6, LEFT), ...nest(-9, -y + 5),
        it(16327, x - 4.5, y - 4.5, FRONT), ...(s ? [it(16327, -x + 4.5, y - 4.5, FRONT)] : []), ...(big ? [it(16327, -x + 4.5, -y + 4.5, BACK), it(16327, x - 4.5, -y + 4.5, BACK)] : []),
        ...Array.from({ length: s + 1 }, (_, i) => it(1684, (s ? -6 : -8) + i * 12, y - 4, FRONT)),
        it(3066, x - 3, 2, null, { rz: 0 }), it(2991, x - 7.5, 5.5, null, { rz: 90 }), it(964, x - 7.2, 2, null, { rz: 12 }), it(964, x - 7.4, 0, null, { rz: -5 }), it(3577, x - 7.8, -3, null, { rz: 90 }),
        ...[[0, 0], [1.4, 0.2], [0.5, 1.4]].map(([a, b], i) => it([1217, 1217, 1225][i], -x + 2 + a, (big ? y - 13.5 : -y + 3.5) + b, null, { rz: i * 40, near: true })),
        it(3864, -x + 3.2, s ? 0 : y - 3.2),
        ...(big ? [it(3268, -x + 13, 4, RIGHT), it(3934, 8, 6, null, { rz: 0 }), it(3267, x - 12, -14, FRONT)] : []),
      ],
      vehicles: [{ model: 470, x: -3, y: 4, look: FRONT }, ...(s ? [{ model: 433, x: 3, y: 5, look: FRONT }] : []), ...(big ? [{ model: 470, x: -9, y: -14, look: RIGHT }] : [])],
      people: [{ skin: 287, x: 7, y: -y + 2, look: FRONT }, { skin: 287, x: -6.8, y: -y + 2.2, look: FRONT }, ...(s ? [{ skin: 287, x: 0, y: y - 9, look: FRONT }] : [])],
    };
  },
  // A pond over the ground, which cannot be dug: discs of water one beside the other, with rocks around that hide their edge
  pond(s) {
    const [disc, R] = DISCS[s], water = s === 2 ? [[-11.8, 0], [11.8, 0]] : [[0, 0]], half = [[13, 13], [17, 17], [28.5, 17]][s];
    const shore = (a, more = 0) => { const u = [Math.cos(a), Math.sin(a)], r = Math.max(...water.map(([x, y]) => { const k = x * u[0] + y * u[1]; return k + Math.sqrt(R ** 2 - x * x - y * y + k * k); })) + more; return [u[0] * r, u[1] * r]; };
    const n = [30, 45, 90][s], dots = [];
    // (the same step from one rock to the next, whatever the shape)
    for (let i = 0, a = -Math.PI, last = null, step = Infinity; i < n * 40; i++, a += Math.PI / (n * 20)) { const p = shore(a); if (last) step = Math.hypot(p[0] - last[0], p[1] - last[1]); if (step >= [1.75, 1.75, 2.1][s]) { dots.push(a); last = p; } }
    return {
      half, water, disc, fit: [Math.abs(water[0][0]) + R + 1, R + 1],          // (what the map has around the water may stay)
      things: [
        ...dots.map((a, i) => it([1303, 1304, 1303, 905][i % 4], ...shore(a), null, { rz: i * 73, near: true, shore: true })),
        ...(s === 2 ? [-2.6, -0.9, 0.9, 2.6].map((y, i) => it(1303, (i % 2) * 0.3, y, null, { rz: i * 100, near: true, shore: true })) : []),       // (stones to cross it, where the two discs meet)
        ...dots.filter((_, i) => i % 3 === 1).map((a, i) => it([804, 870, 801, 802, 812][i % 5], ...shore(a, 1.5), null, { rz: i * 50, near: true })),
        ...ring(s + 1, 1, FRONT, (x, y, a) => it(1280, ...shore(a * D2R, 2.6), a + 180)),
        ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y], i) => it([703, 700, 672, 669][i], x * (half[0] - 1.6), y * (half[1] - 1.6), null, { rz: i * 80 })),
        ...(s ? [it(700, 0.35 * half[0], half[1] - 1.2, null, { rz: 30 }), it(672, -half[0] + 1.2, 0.3 * half[1], null, { rz: 130 })] : []),
      ],
    };
  },
  camp(s) {
    const n = s + 2, r = [7, 8.5, 11][s], arc = (i) => (-10 + i * 200 / (n - 1)) * D2R;          // (the tents behind the fire, open to it; what is used, in front)
    return {
      half: [r + 3, r + 3],
      things: [
        it(841, 0, 0), it([18688, 3461], 0, 0, null, { near: true, stick: 3461 }),       // (without the effects of the SA-MP: a torch of the game in the ground up to its flame)
        ...ring(n + 2, 3, FRONT, (x, y, a) => it([19996, 1368], x, y, a + 180)),
        ...Array.from({ length: n }, (_, i) => it(3243, Math.cos(arc(i)) * r, Math.sin(arc(i)) * r, arc(i) * R2D + 180)),
        it(1463, -3.4, -r + 1, null, { rz: 20 }), it(1218, -1, -r + 0.6), it(1481, 3.2, -r + 1, BACK), ...(s ? [it(1281, r * 0.68, -r * 0.68, null, { rz: 45 })] : []), ...(s === 2 ? [it(3174, -r * 0.75, -r * 0.75, null, { rz: 45 })] : []),
      ],
    };
  },
  market(s) {
    const n = [3, 4, 6][s], x = n * 4.2 / 2 + 2.5, kinds = [3861, 3863, 3862, 3860], row = (side) => Array.from({ length: n }, (_, i) => it(kinds[(i + (side < 0 ? 2 : 0)) % 4], (i - (n - 1) / 2) * 4.2, side * 4.2, side > 0 ? FRONT : BACK));
    return {
      half: [x + 1, 7.5],
      things: [
        ...row(1), ...row(-1), it(1340, -x, 1.2, LEFT), it(1341, -x, -1.6, LEFT), ...(s ? [it(1342, x, 0, RIGHT)] : []),
        ...Array.from({ length: n }, (_, i) => it([1431, 1271, 3798][i % 3], (i - (n - 1) / 2) * 4.2 + 1.1, 6.6, null, { rz: i % 3 === 0 ? 0 : 17 * i })),
        it([1300, 1359], x - 1.2, 2.2, LEFT), it([1300, 1359], -x + 1.4, -2.6, RIGHT), it(1232, -x + 1.6, 3), it(1232, x - 1.6, -3),
      ],
      people: [{ skin: 142, x: (1 - (n - 1) / 2) * 4.2, y: 5, look: FRONT }, { skin: 141, x: (n - 1) / 2 * 4.2, y: -5, look: BACK }, { skin: 133, x: (1 - (n - 1) / 2) * 4.2 + 0.3, y: 1.6, look: BACK }],
    };
  },
  // Across a street, x along its width: the traffic goes in a slalom between two closed lanes
  roadblock(s, wide) {
    const h = wide / 2, gap = [7, 10, 14][s], n = Math.max(1, Math.floor((h - 0.3) / 2.8));
    const lane = (side, y) => [...Array.from({ length: n }, (_, i) => it(i % 2 && s ? 1422 : 1423, side * (0.5 + 2.8 * (i + 0.5)), y, side > 0 ? FRONT : BACK)), ...(h - 0.5 - n * 2.8 > 0.9 ? [it(1238, side * (h + 0.5 + n * 2.8) / 2, y)] : [])];
    return {
      half: [h, gap / 2 + 5],
      things: [
        ...lane(1, -gap / 2), ...lane(-1, gap / 2), ...Array.from({ length: Math.floor(gap / 2) }, (_, i) => it(1238, 0, -gap / 2 + 1 + i * 2)),
        ...(s ? [it(1282, h - 1, -gap / 2 - 4, FRONT), it(1282, -h + 1, gap / 2 + 4, BACK)] : []), ...(s === 2 ? [it(1425, h - 1.4, -gap / 2 - 8, FRONT)] : []),
      ],
      vehicles: [{ police: true, x: h * 0.55, y: -gap / 2 + 3, look: 160 }, ...(s ? [{ police: true, x: -h * 0.55, y: gap / 2 - 3, look: -20 }] : [])],
      people: [{ police: true, x: h * 0.3, y: -gap / 2 + 0.9, look: FRONT }, { police: true, x: -h * 0.35, y: gap / 2 - 0.9, look: BACK }, ...(s === 2 ? [{ police: true, x: h * 0.75, y: 0.5, look: LEFT }] : [])],
    };
  },
  // A gate from one kerb to the other, which goes down into the ground (in a street there is no place beside it), and what closes the sidewalks
  street_gate(s, wide) {
    const n = Math.max(1, Math.ceil((wide - 0.8) / 11.5)), h = n * 5.77;
    return {
      half: [h + 5.6, 2], gate: { model: 980, xs: Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * 11.54), y: 0, slide: [0, 0, -5.45] },
      things: [1, -1].map(side => it(988, side * (h + 2.6), 0.025, null, { rz: 0, near: true })),       // (they may end inside a wall beside the street: it is closed all the same)
    };
  },
  // A ramp to jump with a vehicle, in the lane in the middle, with its low side to the front
  jump: (s, wide) => ({ half: [3.75, 4.65], things: [it([1633, 1634, wide > 13 ? 1655 : 1634][s], 0, 0, null, { rz: 0, near: true })], clear: [-3.4, -14, 1, 3.4, 26, 14] }),
};
const NAMES = {
  square: (k) => t('Praça {0}', k),
  military_base: (k) => t('Base militar {0}', k),
  pond: (k) => t('Lago {0}', k),
  camp: (k) => t('Acampamento {0}', k),
  market: (k) => t('Feira {0}', k),
  roadblock: (k) => t('Barreira policial {0}', k),
  street_gate: (k) => t('Portão da rua {0}', k),
  jump: (k) => t('Rampa {0}', k),
};
// The police of the city a place is in: [car, skin]
const police = (x, y) => (x < -1200 && y > -1200 && y < 1700 ? [597, 281] : x > 850 && y > 550 ? [598, 282] : x > 40 && y < -750 ? [596, 280] : [599, 283]);

Object.assign(COMMANDS, {
  ready_place: {
    about: 'a whole place at once, with everything in it, in a group: a square with a fountain and benches (square), a military base with a fence or a wall, a gate that opens, guard hut, tower and barracks (military_base), a police roadblock across a street (roadblock), a street closed from side to side by a gate that opens with a key (street_gate), a ramp to jump with a car or a motorcycle in a street, with free way before and after it (jump), a pond with rocks, plants, trees and a bench, to look at (pond), a camp with tents and a fire (camp), a market with stalls (market). Then change what they want different',
    get args() {
      return {
        kind: [Object.keys(PLANS).join('|') + '!', ''], size: [SIZES.join('|'), `(medium). In meters: ${Object.keys(PLANS).filter(k => !ACROSS.includes(k)).map(k => `${k} ${SIZES.map((_, s) => PLANS[k](s).half.map(v => Math.round(v * 2)).join(' x ')).join(', ')}`).join('; ')}; roadblock and street_gate: the width of the street; jump: how high`],
        at: ['xy', 'its middle; without it, the marked place, or a free place in what the user looks at. When it does not fit there, it goes to the nearest place where it does. roadblock, street_gate, jump: a place of the street'], exact: ['yes', 'true: exactly there, also if it does not fit'], rz: ['number', 'the way its entrance faces: 0 south, 90 east, 180 north, 270 west. Without it: to the camera of the user; roadblock, street_gate, jump: the way of the street'],
        people: ['yes', 'false: with nobody (soldiers, police, sellers)'], vehicles: ['yes', 'false: without vehicles'], wall: ['yes', 'military_base: true: a closed wall around it, no wire fence'], key: ['text', 'military_base, street_gate: the key that opens the gate, as in the command gate'], name: ['text', 'of the group, in the language of the user'], seed: ['whole', 'another look of the same'],
      };
    },
    async run(c, a) {
      let s = SIZES.indexOf(a.size || 'medium');
      const road = ACROSS.includes(a.kind), site = road ? await streetSite(c, a, a.kind === 'jump' ? PLANS.jump(s, 0).clear : null) : siteOf(a, 'ready_place'), sizeOf = () => { const q = PLANS[a.kind](s, site.wide); return (q.fit || q.half).map(v => v * 2); };
      if (!road) {
        const fit = () => (a.at || markPlace() ? fitSite : clearSite)(c, a, site, ...sizeOf(), !!PLANS[a.kind](s, site.wide).water);
        // (nobody said the size: the small one, where the medium does not fit)
        try { await fit(); } catch (err) { c.job.check(); if (a.size || !(err instanceof AiError)) throw err; s = 0; try { await fit(); } catch { c.job.check(); throw err; } c.note('The medium one did not fit there: this is the small one.'); }
      }
      const plan = PLANS[a.kind](s, site.wide), [hx, hy] = plan.half;
      const cos = Math.cos(site.yaw * D2R), sin = Math.sin(site.yaw * D2R), at = (x, y) => [site.x + x * cos - y * sin, site.y + x * sin + y * cos], turn = dice(a.seed ?? newSeed());
      // (in the Singleplayer each object of the SA-MP is a new model of the mod, and the game takes few)
      const has = (i) => app.gd.models.has(i) && !(app.project.mode === 'sp' && i > 18630), chosen = plan.things.map(o => ({ ...o, model: o.models.find(has) })).filter(o => o.model !== undefined);
      await loadModels([...new Set(chosen.map(o => o.model))], c.job);
      const cars = a.vehicles === false ? [] : (plan.vehicles || []).map(v => ({ ...v, model: v.police ? police(site.x, site.y)[0] : v.model })), people = a.people === false ? [] : (plan.people || []).map(v => ({ ...v, skin: v.police ? police(site.x, site.y)[1] : v.skin }));
      if (cars.length) await loadModels([...new Set(cars.map(v => v.model))], c.job, true);
      await c.land.load([at(0, 0), ...chosen.map(o => at(o.x, o.y)), at(-hx, -hy), at(hx, -hy), at(hx, hy), at(-hx, hy)], 12, c.job);
      // (the wall is thicker than the fence: the gate slides along its inner side)
      if (a.wall && plan.fence) { plan.fence.model = [18766, 974].find(has); plan.gate.y += 0.4; }
      const floor = site.z === null ? null : site.z + 1.5, zs = [], out = [], done = [];
      let taken = 0, level = -Infinity;
      if (plan.water) {
        await loadModels([plan.disc], c.job);
        for (const q of [[0, 0], ...plan.water, ...plan.things.filter(o => o.shore).map(o => [o.x * 0.95, o.y * 0.95])]) { const g = c.land.at(...at(...q), floor); if (g) level = Math.max(level, g.z + 0.12); }
      }
      for (const o of chosen) {
        await rest(c.job);
        const [x, y] = at(o.x, o.y), rz = site.yaw + (o.look === null ? o.rz ?? Math.floor(turn() * 4) * 90 : o.look - frontOf(o.model));
        const one = o.with !== undefined ? { ...done[o.with], model: o.model } : stand(c.land, o.model, x, y, { rz, floor, sink: o.stick === o.model ? 3.1 : o.sunk });
        if (o.up) one.z += o.up;
        // (where the ground goes down, another rock over it, up to the water)
        const low = o.shore ? level + 0.3 - one.z - boxOf(o.model).max.z : 0;
        if (low > 0) { if (low > 0.5) out.push({ ...one, rz: one.rz + 70 }); one.z += low; }
        done.push(one);
        const f = footOf(o.model);
        if (!o.near && o.with === undefined && c.land.touching([f.min.x, f.min.y, f.min.z + 0.4, f.max.x, f.max.y, Math.max(f.max.z, f.min.z + 0.6)], matrixOf(one)).length) { taken++; continue; }
        const g = c.land.at(x, y, floor); if (g) zs.push(g.z);
        out.push(one);
      }
      if (!out.length && !plan.gate) throw new AiError('ready_place: nothing of it fits there. query_map flat finds free and flat places.');
      if (plan.water) out.push(...plan.water.map((q, i) => { const [x, y] = at(...q); return { kind: 'objects', model: plan.disc, x, y, z: level - boxOf(plan.disc).max.z + i * 0.01, rx: 0, ry: 0, rz: site.yaw }; }));
      if (a.kind === 'jump') c.note(`One goes over it with heading ${Math.round(site.yaw + 360) % 360} (0 north, 90 west)${site.taken ? '. Something is in the way before or after it: look' : ', and the way is free'}.`);
      const uids = c.add(out);
      if (plan.fence) uids.push(...await COMMANDS.fence.run(c, { model: plan.fence.model, area: plan.fence.at.map(q => at(...q)), openings: [{ at: at(0, plan.gate.y), width: plan.fence.opening }], ...(floor !== null && { floor }) }));
      if (plan.gate) {
        await loadModels([plan.gate.model], c.job);
        const made = c.add(plan.gate.xs.map(x => stand(c.land, plan.gate.model, ...at(x, plan.gate.y), { rz: site.yaw, floor })));
        await COMMANDS.gate.run(c, { items: made, slide: plan.gate.slide, range: 12, ...(a.key && { key: a.key }) });
        uids.push(...made);
      }
      const name = a.name?.trim().slice(0, 60) || freeName(c.p, NAMES[a.kind]), group = { id: P.newGroupId(), name };
      c.p.updateItems('group', uids, (o) => { o.group = group; });
      const rzOf = (look) => (((look + site.yaw - 90) % 360) + 360) % 360, ground = (x, y) => c.land.at(x, y, floor);
      for (const v of cars) { const [x, y] = at(v.x, v.y), g = ground(x, y); if (g) uids.push(...c.add([{ ...P.makeVehicle({ model: v.model, x, y, z: g.z - boxOf(v.model).min.z, rz: rzOf(v.look) }), kind: 'vehicles', uid: undefined }])); }
      for (const v of people) { const [x, y] = at(v.x, v.y), g = ground(x, y); if (g) uids.push(...c.add([{ ...P.makeActor({ skin: v.skin, x, y, z: g.z + 1, rz: rzOf(v.look) }), kind: 'actors', uid: undefined }])); }
      c.trust(uids);
      if (taken) c.note(`${taken} things left out because something of the map is in their place`);
      if (zs.length && Math.max(...zs) - Math.min(...zs) > 1.2) c.note(`The ground there goes from z ${num(Math.min(...zs))} to ${num(Math.max(...zs))}: each thing stands on its own height. query_map flat finds flat places.`);
      const [fx, fy] = plan.fit || plan.half;
      if (!road) await inTheWay(c, [-fx, -fy, 0.8, fx, fy, 4], new THREE.Matrix4().makeRotationZ(site.yaw * D2R).setPosition(site.x, site.y, Math.max(...zs)), new Set(uids), a, site);
      if (plan.water) c.note(`Its water is only to be seen, and people walk through it.${app.project.mode === 'sp' ? ' For one to swim in: terrain with land raised around a hole, then add_water with fill.' : ''}`);
      c.note(`${JSON.stringify(name)}: ${num(hx * 2, 0)} x ${num(hy * 2, 0)} m, middle ${num(site.x)}, ${num(site.y)}. Its things are known to be right: one look is enough.${plan.gate ? ` The gate opens with ${a.key || 'the key Y'}${Array.isArray(plan.gate.slide) ? ', going down into the ground' : ''}.` : ''}`);
      return uids;
    },
  },
});

// The place of a roadblock: the middle of the street, turned with it, away from the crossings. free: a box that has to be free there, the nearest place where it is
async function streetSite(c, a, free = null) {
  const w = whereOf(a, 'ready_place'), st = await streetNear(c.land, w.x, w.y, w.z ?? null, free ? 90 : 60, 2, c.job), cam = app.vp.camera.position;
  if (!st) throw new AiError('ready_place: the game has no street near this place. It goes across one.');
  const far = (q) => Math.hypot(q.x - w.x, q.y - w.y), open = st.points.filter(q => !q.cross && q.left && q.right), all = (open.length ? open : st.points).slice().sort((p, q) => far(p) - far(q));
  const siteAt = (q, back = false) => {
    const l = q.left || q.half, r = q.right || q.half, mid = (l - r) / 2, yaw = q.dir * R2D - 90, x = q.x - Math.sin(q.dir) * mid, y = q.y + Math.cos(q.dir) * mid;
    // (its front looks where they said; a ramp, without that, to the camera of the user)
    const to = a.rz !== undefined ? a.rz : free ? Math.atan2(cam.x - x, y - cam.y) * R2D : null, flip = to !== null && Math.cos((to - yaw) * D2R) < 0 !== back ? 180 : 0;
    return { x, y, z: q.z, yaw: yaw + flip, wide: Math.max(5, Math.min(40, l + r)) };
  };
  if (!free) return siteAt(all[0]);
  for (const q of all.slice(0, 80)) for (const back of a.rz === undefined ? [false, true] : [false]) {
    await rest(c.job);
    const site = siteAt(q, back);
    const m = new THREE.Matrix4().makeRotationZ(site.yaw * D2R).setPosition(site.x, site.y, site.z);
    // (nor a bridge over it, which is ground)
    if (!c.land.touching(free, m).length && !c.land.touching([free[0], free[1], free[2] + 4, free[3], free[4], free[5]], m, null, true).length) return site;
  }
  return { ...siteAt(all[0]), taken: true };
}
