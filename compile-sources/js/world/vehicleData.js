// SPDX-License-Identifier: MPL-2.0
// What the files of the game say about how a vehicle goes, ready for world/driver.js: the handling of each one (data/handling.cfg: the cars, and
// the extra lines of the bikes `!`, the boats `%` and the aircraft `$`) and the grip of each surface (data/surface.dat, data/surfinfo.dat).

// The columns of a line of the cars, after the name
const CAR = ['mass', 'turn', 'drag', 'cx', 'cy', 'cz', 'sub', 'grip', 'loss', 'gripBias', 'gears', 'max', 'acc', 'inertia', 'drive', 'engine', 'brake', 'brakeBias', 'abs', 'lock',
  'force', 'damp', 'comp', 'upper', 'lower', 'bias', 'dive', 'seat', 'damage', 'value', 'model', 'flags', 'lightF', 'lightR', 'anim'];
const BIKE = ['leanF', 'leanFForce', 'leanB', 'leanBForce', 'maxLean', 'fullLean', 'desLean', 'speedSteer', 'slipSteer', 'comZ', 'wheelie', 'stoppie', 'wheelieSteer', 'wheelieStab', 'stoppieStab'];
const BOAT = ['thrustY', 'thrustZ', 'thrustApp', 'plane', 'planeMax', 'planeAt', 'wave', 'moveX', 'moveY', 'moveZ', 'turnX', 'turnY', 'turnZ', 'cam'];
const FLY = ['thrust', 'fallOff', 'yaw', 'yawStab', 'slip', 'roll', 'rollStab', 'pitch', 'pitchStab', 'form', 'attack', 'gearUp', 'gearDown', 'wind', 'moveRes', 'turnX', 'turnY', 'turnZ', 'speedX', 'speedY', 'speedZ'];
const HEX = new Set(['model', 'flags']), WORD = new Set(['drive', 'engine']);
const read = (names, v) => { const o = {}; names.forEach((n, i) => { o[n] = WORD.has(n) ? String(v[i] || '') : HEX.has(n) ? parseInt(v[i], 16) || 0 : parseFloat(v[i]) || 0; }); return o; };

// { cars, bikes, boats, fly }: name -> the values as they are written
export function parseHandling(text) {
  const out = { cars: new Map(), bikes: new Map(), boats: new Map(), fly: new Map() };
  for (const line of String(text || '').split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length === 36 && /^[A-Za-z0-9_]+$/.test(p[0])) out.cars.set(p[0].toUpperCase(), p.slice(1));
    else if (p[0] === '!' && p.length > 15) out.bikes.set(p[1].toUpperCase(), p.slice(2));
    else if (p[0] === '%' && p.length > 15) out.boats.set(p[1].toUpperCase(), p.slice(2));
    else if (p[0] === '$' && p.length > 22) out.fly.set(p[1].toUpperCase(), p.slice(2));
  }
  return out;
}

let files = null;
const text = (url) => fetch(url).then(r => (r.ok ? r.text() : ''));
export const readHandling = () => files ||= text('/gta/data/handling.cfg').then(parseHandling).catch(() => { files = null; return parseHandling(''); });

// The handling of a vehicle: { ...the cars' values, bike, boat, fly (each one or null) }, or null. own: the values a project gives it
// (Singleplayer: app.project.handling[name], in the order of the file)
export async function handlingFor(name, own = null) {
  const key = String(name || '').toUpperCase(), all = await readHandling(), v = own?.[key] || all.cars.get(key);
  if (!v) return null;
  const extra = (map, names) => (map.has(key) ? read(names, map.get(key)) : null);
  return { ...read(CAR, v), bike: extra(all.bikes, BIKE), boat: extra(all.boats, BOAT), fly: extra(all.fly, FLY) };
}
// What stands in for a vehicle whose line cannot be read
export const PLAIN = read(CAR, '1500 4000 2 0 0 -0.1 75 0.7 0.85 0.5 5 180 24 10 R P 9 0.5 0 32 1.2 0.12 0 0.28 -0.18 0.5 0.2 0.2 0.5 20000 0 0'.split(' '));

// ---------------------------------------------------------------------------  the surfaces
const GROUPS = ['RUBBER', 'HARD', 'ROAD', 'LOOSE', 'SAND', 'WET'];
const FIRM = { tyre: 4.5, body: 3, wet: -0.25, group: 2, dust: '', mark: 'DEFAULT', name: 'DEFAULT' };
let surfaces = null;
// By number of surface: { tyre and body: how much rubber and metal hold on it, wet: how much of it the rain takes, group (0 to 5, as GROUPS),
// dust: what the wheels throw ('grass' | 'gravel' | 'mud' | 'dust' | 'sand' | 'spray' | ''), mark: the kind of tyre mark, name }
// (step: what the steps on it sound like, of surfaud.dat)
const STEPS = ['hard', 'grass', 'sand', 'gravel', 'wood', 'water', 'metal', 'grass', 'tile'];
// (shot: what a bullet throws up on it)
const LANDS = ['NONE', 'SPARKS', 'SAND', 'WOOD', 'DUST'];
export const readGrip = () => surfaces ||= Promise.all([text('/gta/data/surface.dat'), text('/gta/data/surfinfo.dat'), text('/gta/data/surfaud.dat').catch(() => '')]).then(([grip, info, steps]) => {
  const heard = new Map(steps.split(/\r?\n/).filter(l => /^\w/.test(l)).map((l) => { const c = l.trim().split(/\s+/); return [c[0], STEPS[c.slice(1).indexOf('1')] || 'hard']; }));
  const table = GROUPS.map(() => GROUPS.map(() => 1));
  let row = 0;
  for (const line of grip.split(/\r?\n/)) {
    if (!/^[A-Za-z]/.test(line) || row >= GROUPS.length) continue;
    line.trim().split(/\s+/).slice(1).forEach((v, c) => { if (c < GROUPS.length) table[row][c] = table[c][row] = parseFloat(v) || 0; });
    row++;
  }
  return info.split(/\r?\n/).filter(l => /^\w/.test(l)).map((l) => {
    const c = l.trim().split(/\s+/), g = Math.max(0, GROUPS.indexOf(c[1])), thrown = ['grass', 'gravel', 'mud', 'dust', 'sand', 'spray'].find((n, i) => c[26 + i] === '1') || '';
    return { tyre: table[g][0], body: table[g][1], wet: parseFloat(c[3]) || 0, group: g, dust: thrown, mark: c[4] || 'DEFAULT', name: c[0], step: heard.get(c[0]) || 'hard', shot: LANDS.includes(c.at(-2)) ? c.at(-2) : 'SPARKS' };
  });
}).catch(() => { surfaces = null; return []; });
export const gripOf = (list, surf) => list?.[surf] || FIRM;
