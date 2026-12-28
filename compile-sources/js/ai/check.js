// SPDX-License-Identifier: MPL-2.0
// The check that comes with each run of commands: what of the draft floats, is under the ground, is inside something else or in the same place as another,
// and the new problems the diagnosis of the editor sees. The AI reads it and corrects its work before the user sees anything.
import { rest } from './link.js';
import * as THREE from 'three';
import { app } from '../ui/common.js';
import { issuesOf } from '../ui/diagnosis.js';
import { newModels } from '../ui/singleplayer.js';
import { Land, matrixOf, solidOf } from './land.js';
import { boxOf, footOf, loadItems, upOf } from './commands.js';
import { isBoat, vehicleName } from '../world/vehicleNames.js';
import { num, placeName, quoted } from './query.js';
import { ofProject, otherOf } from './draft.js';
import { sceneOf } from './scene.js';

const MOST = 12, LOOKS_AT = 400;                  // lines of each kind; items of a run that are looked at one by one
const FLOATS = 0.12, SMALL = 0.12;                // m over the ground that already shows; how much of each side of a box does not count when it touches

// How an object stands, by the collision the editor knows (loaded before: land.load, loadItems): { pts: the middle and the corners of its foot, gaps: how far the
// ground is under them (over them: negative), low: the least of them or null, floats: with nothing under or beside it?, buried: m under the ground, or 0 }.
// null: the editor does not have its model
export function restOf(land, o) {
  if (!app.models.ready.get(o.model)) return null;
  const m = matrixOf(o), f = footOf(o.model), b = boxOf(o.model), high = b.max.z - b.min.z, corner = (x, y) => new THREE.Vector3(x, y, f.min.z).applyMatrix4(m);
  const pts = [corner((f.min.x + f.max.x) / 2, (f.min.y + f.max.y) / 2), corner(f.min.x, f.min.y), corner(f.max.x, f.min.y), corner(f.min.x, f.max.y), corner(f.max.x, f.max.y)];
  const gaps = pts.map(q => { let best = null; for (const s of land.surfaces(q.x, q.y, q.z + Math.max(0.5, high), q.z - 60)) if (!s.tree && s.item?.uid !== o.uid && (s.land || s.item || s.z <= q.z + 0.3) && (best === null || Math.abs(q.z - s.z) < Math.abs(best))) best = q.z - s.z; return best; }).filter(g => g !== null);
  // (a lamp of a ceiling: all of it is under a floor of the project, and there is free space under it)
  const hangs = () => { const z = pts[0].z, over = land.surfaces(pts[0].x, pts[0].y, z + 0.5 + high, z - 60); return over.some(s => s.item && !s.land && s.z > z + high - 0.05) && over.some(s => s.z < z - 0.5) && !over.some(s => Math.abs(s.z - z) < 0.1 && s.land); };
  const low = gaps.length ? Math.min(...gaps) : null, r = { m, f, b, high, pts, gaps, low, floats: false, buried: 0 };
  // (deeper than it is tall: the land is over all of it, and nothing is under it)
  const over = low === null ? pts.map(q => land.surfaces(q.x, q.y, q.z + 60, q.z).filter(s => s.land && s.item?.uid !== o.uid).at(-1)) : [];
  // (the floor of a room built under the ground has its ceiling between it and the land)
  const roofed = over.length && over.every(Boolean) && pts.some((q, i) => land.surfaces(q.x, q.y, over[i].z, q.z + 1.8).some(s => s.item && !s.land && s.item.uid !== o.uid));
  if (roofed) r.buried = 0;
  else if (over.length && over.every(Boolean)) r.buried = Math.min(...over.map((s, i) => s.z - pts[i].z));
  else if (low === null || low > FLOATS) r.floats = !land.touching([b.min.x - 0.1, b.min.y - 0.1, b.min.z - 0.1, b.max.x + 0.1, b.max.y + 0.1, b.max.z + 0.1], m, new Set([o.uid]), true).length;
  else if (Math.min(high * 0.6, 1.5) < -Math.max(...gaps) && !hangs()) r.buried = -Math.max(...gaps);
  return r;
}

// (a building of the game that became an object, still in its own place, is as the game has it)
export async function checkDraft(draft, uids, job) {
  const p = draft.p, land = Land.of(p), found = uids.map(u => p.find(u)).filter(o => o && p.kindOf(o.uid) === 'objects' && !o.attach?.to && !draft.built.has(o.uid) && !(o.origin && Math.hypot(o.x - o.origin.x, o.y - o.origin.y, o.z - o.origin.z) < 0.05) && o.group?.gen?.type !== 'rooms'), objs = found.slice(0, LOOKS_AT), out = [];
  if (objs.length) {
    await loadItems(objs.map(o => o.model), job);
    await land.load(objs.map(o => [o.x, o.y]), 15, job);
  }
  const bad = { floating: [], buried: [], inside: [], twice: [], roof: [] }, name = (o) => `${o.uid} (${placeName(o.model)})`;
  for (const o of objs) {
    await rest(job);
    const how = restOf(land, o), self = new Set([o.uid]);
    if (!how) continue;                                                  // (nothing is known of its size)
    const { m, f, b, high, pts, low } = how;
    if (low !== null && low <= FLOATS && o.z < 900) {
      const c = pts[0], on = land.surfaces(c.x, c.y, c.z + 0.5, c.z - 0.5).find(k => k.item?.uid !== o.uid && !k.tree), under = land.at(c.x, c.y, null, self);
      if (on?.inst && !on.land && (!under?.land || on.z - under.z > 2.5)) bad.roof.push(`${name(o)} on ${placeName(on.inst.id)}, z ${num(on.z)}`);
    }
    const s = [Math.min(SMALL, (b.max.x - b.min.x) / 4), Math.min(SMALL, (b.max.y - b.min.y) / 4), Math.min(SMALL, high / 4)];
    if (how.floats) bad.floating.push(`${name(o)} ${low === null ? 'has nothing under it' : num(low) + ' m over the ground'}`);
    else if (how.buried) bad.buried.push(`${name(o)} ${num(how.buried)} m under the ground`);
    if (solidOf(o.model)) {
      const hit = land.touching([f.min.x + Math.min(s[0], (f.max.x - f.min.x) / 4), f.min.y + Math.min(s[1], (f.max.y - f.min.y) / 4), f.min.z + 0.3, f.max.x - Math.min(s[0], (f.max.x - f.min.x) / 4), f.max.y - Math.min(s[1], (f.max.y - f.min.y) / 4), Math.max(f.max.z - s[2], f.min.z + 0.35)], m, self);
      for (const h of hit.slice(0, 2)) {
        if (h.item && h.item.model === o.model) continue;                 // (the pieces of a fence meet)
        bad.inside.push(`${name(o)} and ${h.item ? name(h.item) + (p.find(h.item.uid) ? '' : ` ${ofProject(otherOf(p, h.item.uid))}`) : `${placeName(h.inst.id)} of the map at ${num(h.inst.x)}, ${num(h.inst.y)}`}`);
      }
    }
    for (const k of p.objects) if (k.uid > o.uid && k.model === o.model && Math.hypot(k.x - o.x, k.y - o.y, k.z - o.z) < 0.05) bad.twice.push(`${name(o)} and ${k.uid}`);
  }
  // vehicles, people and pickups: on what they stand
  const others = uids.map(u => p.find(u)).filter(o => o && ['vehicles', 'actors', 'pickups'].includes(p.kindOf(o.uid)) && !o.attach?.to && Number.isFinite(o.z)), stands = others.slice(0, LOOKS_AT);
  if (stands.length) {
    await loadItems(stands.filter(o => p.kindOf(o.uid) === 'vehicles').map(o => o.model), job);
    await land.load(stands.map(o => [o.x, o.y]), 5, job);
  }
  for (const o of stands) {
    await rest(job);
    const k = p.kindOf(o.uid), foot = o.z - upOf(k, o), g = land.at(o.x, o.y, o.z + 0.3), low = g && foot - (g.water !== undefined && o.z > g.water - 2 ? g.water : g.z), what = k === 'objects' ? '' : `${o.uid} (${k === 'vehicles' ? vehicleName(o.model) : k === 'actors' ? 'person' : 'pickup'})`;
    if (!g) bad.floating.push(`${what} has nothing under it`);
    else if (low > 0.6) bad.floating.push(`${what} ${num(low)} m over the ground`);
    else if (low < -0.35 && !(g.water !== undefined && k === 'vehicles' && isBoat(o.model))) bad.buried.push(`${what} ${num(-low)} m under the ground`);
  }
  const say = { floating: 'Floating', buried: 'Under the ground', inside: 'One inside the other', twice: 'Two of the same in one place', roof: 'On top of a building of the map (its roof, if you meant the ground)' };
  for (const [k, l] of Object.entries(bad)) if (l.length) out.push(`${say[k]} (${l.length}): ${l.slice(0, MOST).join('; ')}${l.length > MOST ? '; ...' : ''}`);
  const mine = new Set(uids), key = (i) => i.kind + '|' + i.level, was = new Map();
  for (const i of issuesOf(draft.live)) was.set(key(i), (was.get(key(i)) || 0) + Math.max(1, i.uids.length));
  for (const i of issuesOf(p, sceneOf(p))) {
    if (i.level === 'hint' || (was.get(key(i)) || 0) >= Math.max(1, i.uids.length) || (i.uids.length && !i.uids.some(u => mine.has(u)))) continue;
    // (how much of it is of this draft: the project, and the other mods of the game, may have the rest)
    const n = i.check === 'model-room' ? [newModels(p), newModels(draft.live)].map(q => q.common + q.timed) : null, few = n && n[0] - n[1] < 4;
    out.push(`Diagnosis, ${i.level}: ${quoted(i.text, 220)}${i.uids.length ? ' ' + i.uids.filter(u => mine.has(u)).slice(0, 8).join(' ') : ''}${n ? ` New models of this draft: ${n[0] - n[1]}; there were ${n[1]} already.${few ? ' Do not make it smaller for this: only tell them.' : ''}` : ''}`);
  }
  app.streamer.trimAt ||= performance.now() + 5000;
  const all = found.length + others.length, seen = objs.length + stands.length;
  if (all > seen) out.push(`Only the first ${seen} of the ${all} items of this run were looked at one by one: take a picture of the others (look).`);
  return out.length ? ['Check: correct this, or tell the user why it is so.', ...out.map(l => '  ' + l)] : ['Check: nothing floating, under the ground or inside something else.'];
}
