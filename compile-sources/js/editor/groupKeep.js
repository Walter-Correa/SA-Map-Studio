// SPDX-License-Identifier: MPL-2.0
// The pieces of a construction (Montar > Cômodos) can be changed one by one on the map: moved, turned, painted, deleted. One of them keeps the
// plan of the whole (group.gen.params, with its own place in the plan), so when only that one moves its place in the plan is written again, and
// when it is deleted another piece takes the plan: the construction stays where it is and can still be changed. The same for the grid of a terrain.
// A piece deleted by hand is written down (gone), so making the construction again does not bring it back.
const D2R = Math.PI / 180;
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const turn = (d) => ((d % 360) + 360) % 360;

// The place in the plan of the piece that keeps it, and a copy of its settings with another place
const atOf = (g) => (g?.gen?.type === 'rooms' ? g.gen.params?.plan?.at : g?.gen?.type === 'terrain' && g.gen.params?.terrain ? g.gen.params.at || [0, 0, 0] : null);
const withAt = (gen, at) => ({ ...gen, params: gen.type === 'rooms' ? { ...gen.params, plan: { ...gen.params.plan, at } } : { ...gen.params, at } });

function frameOf(o, at) {
  const yaw = turn((+o.rz || 0) - (at[3] || 0)), c = Math.cos(yaw * D2R), s = Math.sin(yaw * D2R);
  return { x: o.x - (at[0] * c - at[1] * s), y: o.y - (at[0] * s + at[1] * c), z: o.z - at[2], yaw };
}
function placeIn(f, o) {
  const c = Math.cos(f.yaw * D2R), s = Math.sin(f.yaw * D2R), x = o.x - f.x, y = o.y - f.y;
  return [r4(x * c + y * s), r4(y * c - x * s), r4(o.z - f.z), r4(turn((+o.rz || 0) - f.yaw))];
}
const moved = (a, b) => ['x', 'y', 'z'].some(k => Math.abs(a[k] - b[k]) > 1e-4) || Math.abs(Math.sin(((a.rz || 0) - (b.rz || 0)) * D2R / 2)) > 1e-5;

// A step of the builder itself (it makes the pieces again and says which one keeps the plan): fn makes it, and nothing is kept here
let making = false;
export function makePieces(fn) {
  making = true;
  try { return fn(); } finally { making = false; }
}

// op: a step just recorded in the project p; what is changed here goes into the same step
export function keepPlans(p, op) {
  if (making) return;
  const was = new Map(op.before.map(s => [s.uid, s])), now = new Map(op.after.map(s => [s.uid, s]));
  const plans = new Map(), gone = new Map();                    // the groups whose keeper changed; the pieces deleted by hand of each construction
  for (const s of op.before) {
    const g = s.kind === 'objects' && s.data?.group;
    if (!g?.gen) continue;
    if (atOf(g)) plans.set(g.id, s);
    if (g.gen.type === 'rooms' && g.k && now.get(s.uid)?.data?.group?.id !== g.id) { if (!gone.has(g.id)) gone.set(g.id, []); gone.get(g.id).push(g.k); }
  }
  if (!plans.size && !gone.size) return;
  const write = (o, group) => {                                 // a piece changed here: its state before goes into the step too
    if (!was.has(o.uid)) { const s = p.snapshot(o.uid); op.before.push(s); was.set(o.uid, s); op.after.push(s); }
    o.group = group;
    op.after = op.after.map(s => (s.uid === o.uid ? p.snapshot(o.uid) : s));
  };
  for (const id of new Set([...plans.keys(), ...gone.keys()])) {
    const all = p.objects.filter(o => o.group?.id === id);
    if (!all.length) continue;
    const s = plans.get(id), before = s?.data, after = s && now.get(s.uid)?.data, at = before && atOf(before.group);
    let keeper = all.find(o => atOf(o.group));
    if (at && !keeper) {
      // the piece with the plan is gone: the first of the others gets it
      keeper = all.reduce((a, b) => ((b.group.n || 0) < (a.group.n || 0) ? b : a));
      write(keeper, { ...keeper.group, gen: withAt(before.group.gen, placeIn(frameOf(before, at), keeper)) });
    } else if (at && after && keeper?.uid === s.uid && moved(before, after) && all.some(o => !was.has(o.uid)) && JSON.stringify(atOf(after.group)) === JSON.stringify(at)) {
      // it moved and the rest of the construction did not
      write(keeper, { ...keeper.group, gen: withAt(keeper.group.gen, placeIn(frameOf(before, at), keeper)) });
    }
    const lost = gone.get(id)?.filter(k => !all.some(o => o.group.k === k));      // (one that only went out and came back is not gone)
    if (lost?.length && keeper?.group.gen.type === 'rooms') write(keeper, { ...keeper.group, gen: { ...keeper.group.gen, params: { ...keeper.group.gen.params, gone: [...new Set([...(keeper.group.gen.params.gone || []), ...lost])] } } });
  }
}

// The group of the furniture of a construction (null when g is not one, or it has none)
export const furnitureOf = (p, g) => (g?.gen?.type === 'rooms' ? p.objects.find(o => o.group?.id === g.id && o.group.gen?.params?.plan)?.group.gen.params.plan.furn : null) || null;
// The construction a group belongs to: itself, or the one that has it as its furniture (null: none)
export function constructionFor(p, g) {
  if (!g?.id) return null;
  if (g.gen?.type === 'rooms') return g.id;
  return p.objects.find(o => o.group?.gen?.type === 'rooms' && o.group.gen.params?.plan?.furn === g.id)?.group.id || null;
}

// Is this the group of a construction, or of its furniture? A click on the map takes one piece of them (Alt + click: all of them)
export function looseGroup(p, g) {
  if (!g) return false;
  return !!constructionFor(p, g);
}

// Copies of only some pieces of a construction (or of its furniture) are not another construction: the copies in items lose their group, and what
// comes back ({ uid: group }) lets backParts put them in the same construction as pieces of the user's own, when they are left in the project that has it
export function takeParts(p, items) {
  const count = new Map(), parts = {};
  for (const it of items) if (it.group?.id) count.set(it.group.id, (count.get(it.group.id) || 0) + 1);
  for (const [id, n] of count) {
    const all = p.objects.filter(o => o.group?.id === id);
    if (all.length <= n || !looseGroup(p, all[0].group)) continue;
    for (const it of items) {
      const g = it.group;
      if (g?.id !== id) continue;
      parts[it.uid] = { id, name: g.name, ...(g.part ? { part: g.part } : {}), ...(g.gen ? { gen: { type: g.gen.type, params: {} }, src: 0, n: 1e6, own: true } : {}) };
      it.group = null;
    }
  }
  return parts;
}
// Called before the items get their new uids; the function it gives, after
export function backParts(p, items, parts) {
  const mine = items.map(it => { const g = parts?.[it.uid], there = g && p.objects.find(o => o.group?.id === g.id); return there ? { ...g, name: there.group.name } : null; });
  return () => items.forEach((it, i) => { if (mine[i]) it.group = mine[i]; });
}
