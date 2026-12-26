// SPDX-License-Identifier: MPL-2.0
// What the user has before them, in words, for the AI: the room or the building they are in, what they look at, what they selected, what they did by hand since
// the AI last heard of it, and how its proposal looks on their map. It goes with each message of the chat and with editor_status, so that "this room",
// "change these" and "it is still there" mean something without the user having to explain the editor.
import * as THREE from 'three';
import { app } from '../ui/common.js';
import * as RP from '../editor/roomPlan.js';
import { interiorSide, INTERIOR_PLACES } from '../editor/places.js';
import { opSeq } from '../editor/project.js';
import { isShown } from '../editor/viewport.js';
import { draftNow, isSetting, howToChange, liveOf, ofProject, otherOf, others, shownProjects } from './draft.js';
import { lookedAt, mark, markPlace } from './mark.js';
import { kindName } from './build.js';
import { comes, goes, looksSame } from '../ui/aiPreview.js';
import { itemLine, num, placeName, quoted } from './query.js';

const SEES = 300, STEPS = 8, NAMES = 4;           // m the user looks at; what they did, and names in a list, told at once

// ---------------------------------------------------------------------------  the constructions (rooms and houses with a plan)
const planned = (p) => p.objects.filter(o => o.group?.gen?.type === 'rooms' && o.group.gen.params?.plan).map(an => ({ an, plan: RP.normalizePlan(an.group.gen.params.plan) })).filter(c => c.plan);
const areaOf = (r) => Math.round(Math.abs(RP.area(r.pts)));
// The construction and the room at a place of the map: { an, plan, room, level }, or null
function builtAt(p, at) {
  for (const c of planned(p)) {
    const f = RP.frameOf(c.an, c.plan), q = RP.toPlan(f, [at.x, at.y]), up = at.z - f.z;
    for (let level = 0; level < c.plan.stories.length; level++) {
      if (up < RP.storyZ(c.plan, level) - 0.5 || up > RP.storyZ(c.plan, level + 1) + 0.1) continue;
      const room = c.plan.stories[level].rooms.find(r => RP.inPoly(q, r.pts));
      if (room) return { ...c, room, level, frame: f };
    }
  }
  return null;
}
function furnitureOf(p, c) {
  if (!c.plan.furn) return 0;
  const lo = RP.storyZ(c.plan, c.level), hi = RP.storyZ(c.plan, c.level + 1);
  return p.objects.filter(o => o.group?.id === c.plan.furn && (o.group.part ? o.group.part === c.room.id : o.z - c.frame.z >= lo - 0.2 && o.z - c.frame.z < hi && RP.inPoly(RP.toPlan(c.frame, [o.x, o.y]), c.room.pts))).length;
}
// (with a draft, the user sees the room as it will be: what it still is in the project goes along)
function roomText(p, c) {
  const n = furnitureOf(p, c), many = c.plan.stories.reduce((s, k) => s + k.rooms.length, 0), live = p !== liveOf(p) && planned(liveOf(p)).find(k => k.an.group.id === c.an.group.id), was = live && live.plan.stories.flatMap(s => s.rooms).find(r => r.id === c.room.id);
  const now = p === liveOf(p) ? '' : !live ? '; it is of your draft' : was && (was.type !== c.room.type || areaOf(was) !== areaOf(c.room)) ? `; in the project, without your draft, it is still ${kindName(was.type)}, ${areaOf(was)} m2` : '';
  return `its ${many > 1 ? '' : 'only '}room ${c.room.id} (${kindName(c.room.type)}, ${areaOf(c.room)} m2${c.level ? `, level ${c.level}` : ''}, ${n ? `${n} pieces of furniture` : 'no furniture'}${now})`;
}
const builtText = (p, c) => `the construction ${quoted(c.an.group.name, 40)} (${c.an.uid}), in ${roomText(p, c)}`;

// ---------------------------------------------------------------------------  where the user is, and what they look at
function lookedThing() {
  const cam = app.vp.camera, ed = app.editor, rc = new THREE.Raycaster(cam.position.clone(), cam.getWorldDirection(new THREE.Vector3()), 0.1, SEES);
  rc.camera = cam;
  return rc.intersectObjects(ed.pickTargets(), true).find(h => !h.object.userData.noPick && isShown(h.object)) || null;
}
export function whereText() {
  const d = draftNow(), p = d && !d.busy ? d.p : app.project, cam = app.vp.camera.position, out = [], inIt = builtAt(p, cam), hit = lookedThing(), there = hit && hit.point.clone().addScaledVector(hit.point.clone().sub(cam).normalize(), 0.05);
  if (inIt) out.push(`The user is inside ${builtText(p, inIt)}.`);
  else {
    const far = others(app.project).map(e => [e, builtAt(e.project, cam), there && builtAt(e.project, there)]).find(x => x[1] || x[2]);
    if (far) out.push(`${far[1] ? 'The user is inside' : 'The user looks from outside at'} ${builtText(far[0].project, far[1] || far[2])}, ${ofProject(far[0])}. ${howToChange(far[0])}`);
    const it = !far && there && (builtAt(p, there) || (p.find(hit.object.userData.uid)?.group && planned(p).find(c => c.an.group.id === p.find(hit.object.userData.uid).group.id)));
    if (it) out.push(it.room ? `The user looks from outside at ${builtText(p, it)}.` : `The user looks from outside at the construction ${quoted(it.an.group.name, 40)} (${it.an.uid}).`);
    else if (cam.z > 900) {
      const near = INTERIOR_PLACES.map(i => [i, interiorSide(i)]).map(([i, s]) => [i, Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z)]).sort((a, b) => a[1] - b[1])[0];
      if (near?.[1] < 60) out.push(`The user is in or near the interior of the game ${quoted(near[0].name)} (interior ${near[0].interior}).`);
    }
  }
  const u = hit?.object.userData, o = u?.uid && p.find(u.uid);
  if (o) out.push(`In the middle of their screen: ${u.uid}${o.model !== undefined ? ` (${placeName(o.model)})` : ''}${o.group ? ` of the group ${quoted(o.group.name || o.group.id, 40)}` : ''}, ${num(hit.distance, 0)} m away.`);
  else if (u?.uid && otherOf(p, u.uid)) out.push(`In the middle of their screen: ${itemLine(p, u.uid)}, ${num(hit.distance, 0)} m away.`);
  else if (u?.instance) out.push(`In the middle of their screen: ${placeName(u.instance.id)} of the map of the game, ${num(hit.distance, 0)} m away.`);
  return out;
}

// What the project already has around a place, so that the AI does not put a second gate in front of the one that is there ('': nothing)
const CLOSE = 40, THINGS = { vehicles: 'vehicle', actors: 'person', pickups: 'pickup', labels: '3D text', checkpoints: 'checkpoint', mapIcons: 'map icon', areas: 'area' };
export function nearText(at, session = '') {
  const p = app.project, told = nearTold.get(session);
  if (!at || (told && told.project.deref() === p && told.seq === opSeq() && Math.hypot(at.x - told.x, at.y - told.y) < 1)) return '';
  const near = (o) => Number.isFinite(o?.x) && Math.hypot(o.x - at.x, o.y - at.y) <= CLOSE && Math.abs((o.z ?? at.z) - at.z) <= CLOSE, groups = new Map(), said = [], loose = [];
  for (const o of p.objects) {
    if (!near(o)) continue;
    if (o.gate || o.move) said.push(`${o.gate ? 'a gate or door that opens' : 'an object that moves'} ${o.uid} (${placeName(o.model)})${o.comment ? ' ' + quoted(o.comment, 30) : ''}`);
    else if (o.group) { const k = o.group.id, g = groups.get(k) || [o.group.name || k, 0]; g[1]++; groups.set(k, g); } else loose.push(o.model);
  }
  for (const [, [name, n]] of groups) said.push(`the group ${quoted(name, 40)} (${n} objects)`);
  for (const d of p.doors) if (near(d.out) || near(d)) said.push(`the entrance ${quoted(d.name, 40)}`);
  for (const [k, word] of Object.entries(THINGS)) { const n = p[k].filter(near).length; if (n) said.push(`${word}: ${n}`); }
  if (loose.length) said.push(`single objects: ${loose.length} (${[...new Set(loose)].slice(0, NAMES).map(placeName).join(', ')})`);
  for (const e of others(p)) { const n = e.project.objects.filter(o => near(o) && !p.find(o.uid)).length; if (n) said.push(`${n} objects ${ofProject(e)}`); }
  nearTold.delete(session); trim(nearTold, TALKS - 1);
  nearTold.set(session, { project: new WeakRef(p), seq: opSeq(), x: at.x, y: at.y });
  return said.length ? `Of the project within ${CLOSE} m of there: ${said.slice(0, STEPS).join('; ')}${said.length > STEPS ? `; and ${said.length - STEPS} more (query_map items)` : ''}.` : '';
}
const nearTold = new Map();                       // session -> where, of which project and after which step this was last told: the same is not told twice

// ---------------------------------------------------------------------------  what they did by hand since
const TALKS = 8;                                  // sessions kept, the last ones
const known = new Map();                          // session -> { project: (a weak link: one that was left is let go), seq: the last step of the project it knows of, built: uid of a construction -> how it was }
const ours = new WeakMap();                       // step of the project -> its title: what came in from the AI
const shapeOf = (c) => ({ name: c.an.group.name, rooms: new Map(c.plan.stories.flatMap(s => s.rooms).map(r => [r.id, { type: r.type, area: areaOf(r) }])), sig: JSON.stringify({ ...c.plan, furn: 0, at: 0 }) });
const shapes = (p) => new Map(planned(p).map(c => [c.an.group.id, shapeOf(c)]));
const trim = (map, most) => { while (map.size > most) map.delete(map.keys().next().value); };
const learn = (session) => { known.delete(session); trim(known, TALKS - 1); known.set(session, { project: new WeakRef(app.project), seq: opSeq(), built: shapes(app.project), back: new WeakSet() }); };
export const forgetMoment = (session) => { known.delete(session); nearTold.delete(session); };
// The step of the project that has just come in (or these ones) was made by the AI: what it changed is no news for it
export function ownStep(title, ops) {
  const p = app.project, now = shapes(p);
  for (const op of ops) ours.set(op, title);
  for (const k of known.values()) if (k.project.deref() === p) k.built = now;
}
// What changed in the constructions: [text]
function builtNews(was, now) {
  const out = [];
  for (const [id, b] of now) {
    const a = was.get(id), name = quoted(b.name, 40);
    if (!a) { out.push(`the construction ${name} is new: ${[...b.rooms].slice(0, STEPS).map(([r, k]) => `${r} ${kindName(k.type)} ${k.area} m2`).join(', ')}`); continue; }
    if (a.sig === b.sig) continue;
    const list = [...b.rooms].flatMap(([r, k]) => { const o = a.rooms.get(r); return !o ? [`${r} is new (${kindName(k.type)}, ${k.area} m2)`] : [o.type !== k.type && `${r} was ${kindName(o.type)} and is ${kindName(k.type)} now`, o.area !== k.area && `${r} went from ${o.area} to ${k.area} m2`].filter(Boolean); });
    for (const r of a.rooms.keys()) if (!b.rooms.has(r)) list.push(`${r} is gone`);
    out.push(`the construction ${name}: ${list.slice(0, STEPS).join(', ') || 'its walls, doors, windows or looks changed'}`);
  }
  for (const [id, a] of was) if (!now.has(id)) out.push(`the construction ${quoted(a.name, 40)} is gone`);
  return out;
}
// What the user did since this session last heard of it ([]: nothing)
export function sinceText(session) {
  const p = app.project, k = known.get(session);
  if (k?.project.deref() !== p) { learn(session); return []; }
  const out = [], steps = [];
  for (const e of shownProjects()) {
    const from = e.open ? 'the project' : `the project ${quoted(e.project.name)}`;
    for (const op of e.project.redoStack) if (ours.has(op) && !k.back.has(op)) { k.back.add(op); out.push(`The user took back what they had accepted from you (${quoted(ours.get(op))}): it is out of ${from}.`); }
    for (const op of e.project.undoStack) if (k.back.has(op)) { k.back.delete(op); out.push(`The user put back what they had taken back (${quoted(ours.get(op))}): it is in ${from} again.`); }
  }
  for (const e of shownProjects()) for (const op of e.project.undoStack) {
    if (!(op._seq > k.seq) || ours.has(op)) continue;
    const n = op.after?.length || 0, last = steps[steps.length - 1], of = e.open ? '' : ` in ${quoted(e.project.name)}`;
    if (last?.label === op.label && last.of === of) { last.times++; last.n = Math.max(last.n, n); } else steps.push({ label: op.label, n, times: 1, of });
  }
  if (steps.length) out.push(`The user did by hand since you last looked (the names are the ones of the editor): ${steps.slice(-STEPS).map(s => `${quoted(s.label, 60)}${s.times > 1 ? ` ${s.times} times` : ''}${s.n ? ` (${s.n} items)` : ''}${s.of}`).join(', ')}${steps.length > STEPS ? `, and ${steps.length - STEPS} more before` : ''}.`);
  const built = shapes(p), news = builtNews(k.built, built);
  if (news.length) out.push(`So now: ${news.slice(0, STEPS).join('; ')}.`);
  k.seq = opSeq(); k.built = built;
  return out;
}

// ---------------------------------------------------------------------------  how the proposal looks to them
export function proposalText() {
  const d = draftNow();
  if (!d || d.busy || !d.rows().size) return '';
  const n = { come: 0, go: 0, change: 0 }, unseen = [];
  for (const r of d.rows().values()) {
    if (isSetting(r.uid)) { unseen.push(r.uid.slice(1)); continue; }
    if (looksSame(r)) continue;                                                       // (the plan of a construction, kept in one of its walls)
    if (r.kind === 'textDraws') { if (!unseen.includes('the TextDraws')) unseen.push('the TextDraws'); }
    n[goes(r) ? 'go' : comes(r) ? 'come' : 'change']++;
  }
  const parts = [n.come && `${n.come} that come`, n.change && `${n.change} that change`, n.go && `${n.go} that go (already out of their sight)`].filter(Boolean);
  return `${d.shown ? 'Your proposal is' : 'What you are making is'} on their map as it will be: ${parts.join(', ') || 'nothing that is seen on the map'}. Nothing of it is in the project until they accept it.` +
    (unseen.length ? ` Not seen on the map before that: ${unseen.slice(0, 6).join(', ')}${unseen.includes('the TextDraws') ? ' (the panel shows the screen of the player)' : ''}.` : '');
}

function selectedText() {
  const p = app.project, sel = app.editor.selection.filter(u => p.find(u)), world = app.editor.worldSelection || [], far = others(p).map(e => [e, app.editor.selection.filter(u => !p.find(u) && e.project.find(u))]).filter(x => x[1].length);
  if (far.length) return `Selected: ${far.map(([e, l]) => `${l.slice(0, NAMES).map(u => itemLine(e.project, u)).join('; ')}${l.length > NAMES ? `; and ${l.length - NAMES} more` : ''} (${ofProject(e)}. ${howToChange(e)})`).join(' ')}${sel.length ? ` And ${sel.length} items of the open project.` : ''}`;
  if (world.length) return `Selected: ${world.length} of the map of the game (${[...new Set(world.map(i => placeName(i.id)))].slice(0, NAMES).join(', ')}).`;
  if (!sel.length) return '';
  const groups = [...new Set(sel.map(u => p.find(u).group?.name).filter(Boolean))], models = [...new Set(sel.map(u => p.find(u).model).filter(m => m !== undefined))];
  return `Selected: ${sel.length === 1 ? sel[0] : `${sel.length} items`}${groups.length ? `, of ${groups.slice(0, NAMES).map(g => quoted(g, 40)).join(', ')}` : models.length ? ` (${models.slice(0, NAMES).map(placeName).join(', ')})` : ''}.`;
}

// What goes with a message of the chat
export function momentText(session) {
  if (!app.project || !app.editor) return '';
  const at = mark.area || mark.at ? null : lookedAt();
  const lines = [...sinceText(session), ...whereText(), selectedText(), mark.area || mark.at ? 'A place is marked: "here" is it.' : at ? `They look at the ground at ${num(at.x)}, ${num(at.y)}, ${num(at.z)}: "here", and a command without a place, is there.` : '', nearText(at || markPlace(), session), proposalText()].filter(Boolean);
  return lines.length ? `Around the message (told by the editor): ${lines.join(' ')}` : '';
}
