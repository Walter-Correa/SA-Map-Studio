// SPDX-License-Identifier: MPL-2.0
// Auto Criar and the room builder: the interiors and houses of Auto Criar (autoInterior.js, autoHouse.js) are rooms on a grid; here they become
// a plan of the room builder (roomPlan.js), kept by the construction, so "Editar a planta" opens them in Montar > Cômodos.
import { normalizePlan, KIT } from './roomPlan.js';
import { wallModel, WALL_STYLES } from './autoInterior.js';

const r3 = (v) => Math.round(v * 1e3) / 1e3;
const fin = (s) => ({ model: wallModel(s), txd: 'all_walls', texture: WALL_STYLES[s][0], color: '0' });

// layout: { unit, ceil, stories: [{ rooms: [{ x0, y0, x1, y1 (units of the grid), type, wallStyle, floorStyle, ceilStyle }], doors: [{ alongX, line, from,
// len }] (the doorways, see doorCutter), stairs: [{ x, y (the foot, meters), a (the way up, degrees), w, run }] }] }
export function planFromGrid(layout) {
  const U = layout.unit;
  let n = 0;
  const stories = layout.stories.map((st) => {
    const rooms = st.rooms.map(r => {
      const s = (v) => (Number.isInteger(v) && WALL_STYLES[v] ? fin(v) : undefined);
      return { id: 'r' + ++n, type: r.type, pts: [[r.x0 * U, r.y0 * U], [r.x1 * U, r.y0 * U], [r.x1 * U, r.y1 * U], [r.x0 * U, r.y1 * U]].map(p => p.map(r3)),
        fin: { in: s(r.wallStyle), out: s(r.wallStyle), floor: s(r.floorStyle), ceil: s(r.ceilStyle) } };
    });
    // each doorway on the edge of a room that has all of it (the rectangles go counterclockwise: bottom, right, top, left)
    const open = [];
    for (const d of st.doors) {
      const mid = d.from + d.len / 2;
      st.rooms.some((r, i) => {
        let edge = -1, at = 0;
        if (d.alongX && r.x0 <= d.from && d.from + d.len <= r.x1) {
          if (r.y0 === d.line) { edge = 0; at = mid - r.x0; } else if (r.y1 === d.line) { edge = 2; at = r.x1 - mid; }
        } else if (!d.alongX && r.y0 <= d.from && d.from + d.len <= r.y1) {
          if (r.x1 === d.line) { edge = 1; at = mid - r.y0; } else if (r.x0 === d.line) { edge = 3; at = r.y1 - mid; }
        }
        if (edge < 0) return false;
        open.push({ room: rooms[i].id, edge, d: r3(at * U), kind: 'door', w: 1, h: 2.2, sill: 0 });
        return true;
      });
    }
    return { rooms, open, stairs: (st.stairs || []).map(q => ({ x: r3(q.x), y: r3(q.y), a: q.a, w: q.w || KIT.STAIR.w, run: q.run || KIT.STAIR.run })) };
  });
  return normalizePlan({ mode: 'kit', ceil: !!layout.ceil, stories });
}
