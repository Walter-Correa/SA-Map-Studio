// SPDX-License-Identifier: MPL-2.0
// Ready-made routes for the panel of an object that moves (editor/moveRoute.js): the stops around the object as it is now and, for the
// elevator and the garage door, the areas that call it (a key pressed inside them). Everything can be changed afterwards.
import { normalizeRoute, poseOf } from './moveRoute.js';

const D2R = Math.PI / 180;
const r4 = (v) => Math.round(v * 10000) / 10000;
// The way the object faces on the ground (GTA: +Y turned by rz)
const ahead = (rz, d) => ({ x: -Math.sin(rz * D2R) * d, y: Math.cos(rz * D2R) * d });
const at = (h, dx, dy, dz, rot = {}) => ({ ...h, x: r4(h.x + dx), y: r4(h.y + dy), z: r4(h.z + dz), ...rot });

export const ROUTE_TEMPLATES = [
  ['elevator', 'Elevador de 3 andares'],
  ['wheel', 'Roda-gigante'],
  ['carousel', 'Carrossel'],
  ['boat', 'Barco ou plataforma numa rota'],
  ['garage', 'Portão de garagem em duas etapas'],
];
export const FLOOR_H = 4;

// The route of a template for the object o and the areas that go with it: { move, areas: [data for makeArea] }.
// text(key, ...args): the texts of the areas in the user's language; mode: 'mp' or 'sp' (the keys of each one)
export function routeTemplate(id, o, { mode, text = (s) => s }) {
  const h = poseOf(o), sp = mode === 'sp';
  const key = (mp, spKey) => (sp ? { spKey } : { key: mp });
  const say = (s) => (sp ? { type: 'message', text: s, msgStyle: 'box', time: 3000 } : { type: 'message', text: s, gtStyle: 3, time: 3000 });
  if (id === 'elevator') {
    const floors = [0, 1, 2];
    const move = normalizeRoute({ stops: floors.map(i => ({ ...at(h, 0, 0, i * FLOOR_H), speed: 2, turn: 45, wait: 0 })), repeat: 'once', start: 'trigger' });
    const areas = floors.map(i => ({
      name: text('Elevador: andar {0}', i + 1), shape: 'cuboid', x: h.x, y: h.y, z: r4(h.z + i * FLOOR_H - 0.5), sx: 5, sy: 5, h: 3.5, rz: h.rz,
      triggers: [
        { when: 'enter', actions: [say(text('Y chama o elevador; N vai ao próximo andar'))] },
        { when: 'key', ...key('KEY_YES', 89), actions: [{ type: 'route', target: o.uid, routeOp: 'goto', stop: i }] },
        { when: 'key', ...key('KEY_NO', 78), actions: [{ type: 'route', target: o.uid, routeOp: 'next' }] },
      ],
    }));
    return { move, areas };
  }
  if (id === 'wheel' || id === 'carousel') {
    const axis = id === 'wheel' ? 'ry' : 'rz';
    const move = normalizeRoute({ stops: [0, 1, 2, 3].map(k => ({ ...at(h, 0, 0, 0, { [axis]: r4(h[axis] + k * 90) }), speed: 3, turn: id === 'wheel' ? 10 : 30, wait: 0 })), repeat: 'cycle', start: 'load' });
    return { move, areas: [] };
  }
  if (id === 'boat') {
    // A rectangle ahead and to the left: at each corner it stops and turns, then goes on; it waits at the start (the quay)
    const L = 40, W = 20, stops = [{ ...h, speed: 4, turn: 20, wait: 5000 }];
    let p = { x: h.x, y: h.y }, heading = h.rz;
    for (let side = 0; side < 4; side++) {
      const d = ahead(heading, side % 2 ? W : L);
      p = { x: p.x + d.x, y: p.y + d.y };
      stops.push({ ...at(h, p.x - h.x, p.y - h.y, 0, { rz: r4(heading) }), speed: 4, turn: 20, wait: 0 });
      heading += 90;
      if (side < 3) stops.push({ ...at(h, p.x - h.x, p.y - h.y, 0, { rz: r4(heading) }), speed: 4, turn: 20, wait: 0 });
    }
    return { move: normalizeRoute({ stops, repeat: 'cycle', start: 'load' }), areas: [] };
  }
  if (id === 'garage') {
    // It goes up a little, then up and in while it lies down under the ceiling (the inside is behind the way it faces)
    const back = ahead(h.rz, -1.6), front = ahead(h.rz, 2);
    const move = normalizeRoute({ stops: [
      { ...h, speed: 0.6, turn: 45, wait: 0 },
      { ...at(h, 0, 0, 0.6), speed: 0.6, turn: 45, wait: 300 },
      { ...at(h, back.x, back.y, 2.2, { rx: r4(h.rx + 90) }), speed: 1, turn: 45, wait: 0 },
    ], repeat: 'once', start: 'trigger' });
    const areas = [{
      name: text('Portão de garagem'), shape: 'cuboid', x: r4(h.x + front.x), y: r4(h.y + front.y), z: r4(h.z - 2), sx: 7, sy: 6, h: 5, rz: h.rz,
      triggers: [
        { when: 'enter', actions: [say(text('Y abre ou fecha o portão'))] },
        { when: 'key', ...key('KEY_YES', 89), actions: [{ type: 'route', target: o.uid, routeOp: 'start' }] },
      ],
    }];
    return { move, areas };
  }
  return null;
}
