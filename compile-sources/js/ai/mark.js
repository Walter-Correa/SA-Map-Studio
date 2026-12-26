// SPDX-License-Identifier: MPL-2.0
// The place the user marked for the AI: a point or an area ("here"). The panel of the control by AI sets it; it is not kept in the project.
import { app } from '../ui/common.js';
import { Land } from './land.js';

export const mark = { at: null, area: null };     // at: { x, y, z }; area: [[x, y, z], ...]

const told = new Set();
export function onMark(fn) { told.add(fn); return () => told.delete(fn); }
export function setMark(at, area = null) { mark.at = at; mark.area = area; for (const fn of told) fn(); }

// The middle of what is marked, and how far it goes from there
export function markPlace() {
  if (mark.area) {
    const xs = mark.area.map(p => p[0]), ys = mark.area.map(p => p[1]), zs = mark.area.map(p => p[2] ?? 0);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
    return { x, y, z: zs.reduce((a, b) => a + b, 0) / zs.length, r: Math.max(...mark.area.map(p => Math.hypot(p[0] - x, p[1] - y))) };
  }
  return mark.at && { ...mark.at, r: 0 };
}

// The place on the map the camera of the user looks at, up to 300 m away (null: no ground there)
export function lookedAt() {
  const got = app.editor?.surfaceAhead(15, 300);
  if (!got?.found) return null;
  // (on the leaves of a tree it is the ground under it that is meant)
  const { x, y, z } = got.point, land = Land.of(app.project), all = land.surfaces(x, y), wet = land.level(x, y, z + 1);
  const on = all.some(s => !s.tree && Math.abs(s.z - z) < 0.6) || (wet !== null && Math.abs(wet - z) < 0.6), low = on ? null : all.find(s => !s.tree && s.z < z);
  return { x, y, z: low ? low.z : z, r: 0 };
}
