// SPDX-License-Identifier: MPL-2.0
// The RemoveBuildingForPlayer lines of a project. One line with a bigger radius takes away every building of its model inside it, so the buildings of
// the same model are put together (project.joinRemovals, the option of the Demolish tool), and only where no building of that model that stays would go
// too. The client of the game keeps at most REMOVE_MAX lines for each player.
export const REMOVE_MAX = 1000;
const LONE = 0.25;                                // m: the radius of the line of one building, and what every other one leaves around its buildings
const EVERY = -1;                                 // the model of a line that takes away every model
const FUSE_MAX = 400;                             // groups looked at in pairs (more than that takes too long, and hardly any of them fits another)

let streamer = null;                              // world/streamer.js, that knows where the map puts each model (nothing is put together without it)
export const setRemovalMap = (st) => { streamer = st; memo = null; };

let memo = null;                                  // { sig, grid, lines }: of the last list asked (the panel, the diagnosis and the code ask for the same)

// The lines of the project: [{ model, x, y, z, radius }], its own items where nothing was put together
export function removalLines(project) {
  const list = project.removed || [];
  if (list.length < 2 || !streamer || !project.joinRemovals) return list;
  const sig = signature(list);
  if (memo?.sig !== sig || memo.grid !== streamer.grid) memo = { sig, grid: streamer.grid, lines: joined(list) };
  return memo.lines ? memo.lines.map(l => (l.own === undefined ? l : list[l.own])) : list;
}

// The same for buildings that are not in a project: [{ model, x, y, z, radius }]
export const linesFor = (list) => (list.length > 1 && streamer && joined(list)?.map(l => (l.own === undefined ? l : list[l.own]))) || list;

const noted = (r) => !!(r.comment || r.preComment);

function signature(list) {
  let h = list.length;
  for (const r of list) h = (Math.imul(h, 31) + Math.round((r.x + r.y * 3 + r.z * 7) * 100) + r.model * 131 + Math.round(r.radius * 100) + (noted(r) ? 7 : 0)) | 0;
  return h;
}

// The lines in the order of the list: { model, x, y, z, radius }, or { own: which item of the list it is }. null: nothing can be put together
function joined(list) {
  // a line with a comment of the user stays by itself, unless there are too many of them
  let lines = together(list, true);
  if (lines.length > REMOVE_MAX && list.some(noted)) lines = together(list, false);
  if (lines.length >= list.length) return null;
  return lines.sort((a, b) => a.at - b.at).map(({ at, of, ...l }) => l);
}

function together(list, notes) {
  const first = new Map(), models = new Set(), wide = [], bare = new Set();         // first: building -> the item of the list that takes it
  list.forEach((r, at) => {
    const found = streamer.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.01), r.model), own = !found.length || r.radius > 1 || (notes && noted(r));
    if (own) wide.push({ own: at, at });                                             // (a line the user wrote with its own radius stays)
    for (const i of found) { if (!first.has(i)) first.set(i, at); if (own) bare.add(i); else models.add(i.id); }
  });
  const line = (model, s) => {
    let at = Infinity;
    for (const i of s.of) at = Math.min(at, first.get(i));
    return s.of.length === 1 ? { own: at, at, of: s.of } : { model, x: s.x, y: s.y, z: s.z, radius: s.radius, at, of: s.of };
  };
  const out = [];
  for (const id of models) for (const s of spheres(streamer.ofModel(id).filter(i => first.has(i) && !bare.has(i)), streamer.ofModel(id).filter(i => !first.has(i)))) out.push(line(id, s));
  const mine = [...first.keys()].filter(i => !bare.has(i));
  return [...wide, ...(wide.length + out.length <= REMOVE_MAX ? out : covered(mine, out, line))];
}

// Still too many models: around each building, the biggest sphere where nothing at all stays takes one line for every model. The line with the most
// buildings goes first, of one model or of all of them, until every building has its line
function covered(mine, lines, line) {
  const gone = new Set(mine), taken = grid(mine), left = grid(streamer.gd.instances.filter(i => !gone.has(i))), inside = new Set(), all = [], got = new Set(), out = [];
  const seeds = mine.map(i => [i, left.nearest(i) - 2 * LONE]).filter(s => s[1] > LONE).sort((a, b) => b[1] - a[1]);
  for (const [i, r] of seeds) {
    if (inside.has(i)) continue;
    const of = taken.within(i, r);
    for (const o of of) inside.add(o);
    if (of.length > 1) all.push({ of, line: () => line(EVERY, { x: i.x, y: i.y, z: i.z, radius: Math.floor(r * 100) / 100, of }) });
  }
  for (const l of lines) all.push({ of: l.of, line: () => l });
  for (const c of all) c.n = c.of.length;
  all.sort((a, b) => a.n - b.n);
  while (all.length) {
    const c = all.pop();
    c.n = c.of.reduce((n, i) => n + !got.has(i), 0);
    if (!c.n) continue;
    if (all.length && c.n < all[all.length - 1].n) {                                  // (others took some of them: it waits for its turn again)
      let lo = 0, hi = all.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (all[m].n <= c.n) lo = m + 1; else hi = m; }
      all.splice(lo, 0, c);
      continue;
    }
    for (const i of c.of) got.add(i);
    out.push(c.line());
  }
  return out.length < lines.length ? out : lines;
}

// Spheres that hold every place of `mine` and none of `stay`: [{ x, y, z, radius, of: its places }]. One for all of them when it can be, otherwise each
// half by itself; then the ones that fit together are put together, and the ones whose places others already take leave
function spheres(mine, stay) {
  const kept = grid(stay), free = (s) => s.of.length === 1 || !kept.any(s, s.radius + LONE), todo = mine.length ? [mine] : [];
  let out = [];
  while (todo.length) {
    const l = todo.pop(), s = around(l);
    if (free(s)) { out.push(s); continue; }
    const size = extent(l).map(([a, b]) => b - a), axis = 'xyz'[size.indexOf(Math.max(...size))];
    l.sort((a, b) => a[axis] - b[axis]);
    todo.push(l.slice(0, l.length >> 1), l.slice(l.length >> 1));
  }
  for (let again = out.length > 1 && out.length <= FUSE_MAX; again;) {
    again = false;
    out.sort((a, b) => a.of.length - b.of.length);
    for (let i = 0; i < out.length; i++) {
      const s = out[i], close = out.filter(o => o !== s).sort((a, b) => apart(a, s) - apart(b, s)).slice(0, 12);
      for (const o of close) {
        const both = around([...s.of, ...o.of]);
        if (!free(both)) continue;
        out[out.indexOf(o)] = both; out.splice(i--, 1); again = true;
        break;
      }
    }
  }
  if (out.length > 1 && out.length <= FUSE_MAX) {
    const taken = new Set();
    out = out.sort((a, b) => b.of.length - a.of.length).filter(s => {
      if (s.of.every(i => taken.has(i))) return false;
      if (s.of.length > 1) for (const i of mine) if (apart(i, s) <= (s.radius - LONE / 2) ** 2) taken.add(i);
      return true;
    });
  }
  return out;
}

const apart = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

// The smallest and the biggest x, y and z of these places
function extent(l) {
  const out = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
  for (const i of l) [i.x, i.y, i.z].forEach((v, k) => { if (v < out[k][0]) out[k][0] = v; if (v > out[k][1]) out[k][1] = v; });
  return out;
}

// About the smallest sphere with these places: from the middle of their box, each step goes towards the farthest one, less each time
function around(l) {
  if (l.length === 1) return { x: l[0].x, y: l[0].y, z: l[0].z, radius: LONE, of: l };
  const c = {}, at = (x, y, z) => { c.x = Math.round(x * 1e4) / 1e4; c.y = Math.round(y * 1e4) / 1e4; c.z = Math.round(z * 1e4) / 1e4; };
  at(...extent(l).map(([a, b]) => (a + b) / 2));
  let best = null, best2 = Infinity;
  for (let n = 1; n <= 60; n++) {
    let far = l[0], d = -1;
    for (const i of l) { const e = apart(i, c); if (e > d) { d = e; far = i; } }
    if (d < best2) { best2 = d; best = { ...c }; }
    at(c.x + (far.x - c.x) / (n + 1), c.y + (far.y - c.y) / (n + 1), c.z + (far.z - c.z) / (n + 1));
  }
  return { ...best, radius: Math.ceil((Math.sqrt(best2) + LONE) * 100) / 100, of: l };
}

// These places by squares of 100 m, to ask about the ones around a point: is any within r (any), which ones are (within), how far the nearest is, up to
// 800 m (nearest)
function grid(list) {
  const S = 100, cells = new Map();
  for (const i of list) { const k = Math.floor(i.x / S) * 100000 + Math.floor(i.y / S), c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]); }
  // the squares around it, until fn says true
  const visit = (p, r, fn) => {
    const x1 = Math.floor((p.x + r) / S), y1 = Math.floor((p.y + r) / S), x0 = Math.floor((p.x - r) / S), y0 = Math.floor((p.y - r) / S);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > cells.size) { for (const c of cells.values()) if (fn(c)) return true; return false; }
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const c = cells.get(i * 100000 + j); if (c && fn(c)) return true; }
    return false;
  };
  return {
    any: (p, r) => visit(p, r, c => c.some(i => apart(i, p) <= r * r)),
    within(p, r) { const out = []; visit(p, r, c => { for (const i of c) if (apart(i, p) <= r * r) out.push(i); }); return out; },
    nearest(p) {
      for (let r = 25; r <= 800; r *= 2) {
        let d = Infinity;
        visit(p, r, c => { for (const i of c) d = Math.min(d, apart(i, p)); });
        if (d <= r * r) return Math.sqrt(d);
      }
      return 800;
    },
  };
}
