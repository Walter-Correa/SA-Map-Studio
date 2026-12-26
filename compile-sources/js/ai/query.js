// SPDX-License-Identifier: MPL-2.0
// What the AI may ask: the state of the editor, the catalog of models and the measures of the map. Nothing here changes anything. The answers are short
// lines of text; the names and comments that come from the project go between quotes, as data.
import * as THREE from 'three';
import { app, store } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { issuesOf } from '../ui/diagnosis.js';
import { sceneOf } from './scene.js';
import { categoryOf } from '../world/gamedata.js';
import { OBJECT_CATEGORIES } from '../world/categories.js';
import { modelName, mpLimits } from '../editor/diagnosis.js';
import { getTextDrawBounds, tdName, tdType } from '../editor/tdSets.js';
import { interiorSide, INTERIOR_PLACES } from '../editor/places.js';
import { AiError, rest } from './link.js';
import { Land, floorOf, matrixOf, readBoxes, turnOf, workIn } from './land.js';
import { draftNow, howToChange, ofProject, otherOf, others, seen } from './draft.js';
import { lookedAt, mark, markPlace } from './mark.js';
import { streetNear } from './street.js';
import { streetPieces } from '../editor/npcRoute.js';
import { modelSheet } from './picture.js';
import { meantBy } from './words.js';
import { lookText } from './looks.js';
import { boxOf, loadModels } from './commands.js';

const R2D = 180 / Math.PI;
export const num = (v, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d);
const at3 = (o) => `${num(o.x)}, ${num(o.y)}, ${num(o.z)}`;
// A text of the project, as data: one line, in quotes, not too long
export const quoted = (s, most = 80) => JSON.stringify(String(s ?? '').replace(/\s+/g, ' ').slice(0, most));
export const sizeText = (b) => (b ? `[${num(b[3] - b[0], 1)}, ${num(b[4] - b[1], 1)}, ${num(b[5] - b[2], 1)}]` : '[size unknown]');
export const placeName = (id) => `${id} ${modelName(app.gd, id)}`;
const isSp = () => app.project?.mode === 'sp';

export function inside(area, x, y) {
  let is = false;
  for (let i = 0, j = area.length - 1; i < area.length; j = i++) {
    const [ax, ay] = area[i], [bx, by] = area[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) is = !is;
  }
  return is;
}
export function boundsOf(area) {
  const xs = area.map(p => p[0]), ys = area.map(p => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// The place a question is about: { x, y, z (or null), r } or { area, x, y, z, r }. Without one: the marked place
export function placeAsked(a, radius = 30) {
  if (a.area) {
    const b = boundsOf(a.area), x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2;
    return { area: a.area, x, y, z: a.area[0][2] ?? floorOf(x, y), r: Math.hypot(b.x1 - x, b.y1 - y) };
  }
  if (a.at) return { x: a.at[0], y: a.at[1], z: a.at[2] ?? floorOf(a.at[0], a.at[1]), r: a.radius ?? radius };
  const m = markPlace();
  if (!m) throw new AiError('Say where: at [x, y] or area. The user marked no place.');
  return { x: m.x, y: m.y, z: m.z, r: a.radius ?? (m.r || radius), ...(mark.area && a.radius === undefined ? { area: mark.area } : {}) };
}

// ---------------------------------------------------------------------------------------------- state
let more = () => [];                              // what the panel adds: the level the user chose, the answer to the proposal
export const setStatusMore = (fn) => { more = fn; };

// Everything the project has, by kind: "objects 12, areas 2, cameras 1"
const countsOf = (p) => Object.entries(p.everythingCount()).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ');

export async function editorStatus() {
  const p = app.project;
  if (!p) return 'The editor is open with no project. Ask the user to open or create one.';
  const out = [`Project ${quoted(p.name)}, ${isSp() ? 'Singleplayer' : 'Multiplayer, server ' + (p.server === 'samp' ? 'SA-MP 0.3.7' : 'open.mp')}.`];
  out.push(`Items: ${countsOf(p) || 'none yet'}.` + (isSp() ? '' : ` Limits of the server: ${mpLimits(p.server).objects} objects of the server (with the streamer there is no total limit, and a player sees up to 500 at a time), 1000 removed buildings for a player.`));
  for (const e of others(p)) {
    const n = countsOf(e.project);
    out.push(`On the map beside it: the project ${quoted(e.project.name)} (${n || 'empty'}). ${howToChange(e)}`);
  }
  const c = app.vp.camera, dir = c.getWorldDirection(new THREE.Vector3());
  out.push(`Camera of the user at ${at3(c.position)}, looking to heading ${Math.round((Math.atan2(-dir.x, dir.y) * R2D + 360) % 360)} (0 north, 90 west), ${Math.round(Math.asin(dir.z) * R2D)} degrees up or down.`);
  const sel = app.editor.selection.filter(u => p.find(u) || otherOf(p, u)), world = app.editor.worldSelection || [];
  if (sel.length) out.push(`Selected by the user: ${sel.length} items (query_map items with selected lists them): ` + sel.slice(0, 5).map(u => itemLine(p, u)).join('; ') + (sel.length > 5 ? '; ...' : ''));
  if (world.length) out.push(`Selected by the user, of the map of the game: ` + world.slice(0, 10).map(i => `${placeName(i.id)} at ${at3(i)}`).join('; ') + (world.length > 10 ? '; ...' : ''));
  if (!sel.length && !world.length) out.push('The user selected nothing.');
  if (mark.area) { const m = markPlace(); out.push(`Marked by the user: the area ${JSON.stringify(mark.area.map(q => q.map(k => +num(k))))}, around ${at3(m)}.`); }
  else if (mark.at) out.push(`Marked by the user: the place ${at3(mark.at)}.`);
  else out.push('The user marked no place.');
  const seenAt = lookedAt();
  if (seenAt) out.push(`The middle of the screen of the user is on the ground at ${at3(seenAt)}: "here", "where I am looking" and a command without a place mean it${mark.at || mark.area ? ' only when nothing is marked' : ''}.`);
  const d = draftNow()?.follow();
  if (d) {
    const n = { new: 0, changed: 0, deleted: 0 };
    for (const r of d.rows().values()) n[!r.after.data ? 'deleted' : r.before.data ? 'changed' : 'new']++;
    out.push(`Your draft${d.live === p ? '' : ` (it is of the project ${quoted(d.live.name)}, beside the open one)`}: ${n.new} new, ${n.changed} changed, ${n.deleted} deleted, in ${d.steps.length} runs of commands.${d.shown ? ' It is before the user.' : ''}`);
    if (d.lost.size) out.push(`The user changed ${d.lost.size} of the items of your draft meanwhile: theirs stay as they left them.`);
    if (d.over.size) out.push(`The user changed ${d.over.size} of the items of your draft meanwhile, and chose that yours stay as you made them.`);
  } else out.push('There is no draft.');
  return [...out, ...more()].join('\n');
}

export function itemLine(p, uid) {
  const e = p.find(uid) || uid[0] === '@' ? null : otherOf(p, uid);
  if (e) return `${itemLine(e.project, uid)} (${ofProject(e)})`;
  const o = p.find(uid), k = p.kindOf(uid);
  if (uid[0] === '@') return `${uid} (${uid.slice(1)}: not an item, a setting of the project)`;
  if (!o) return uid + ' (gone)';
  if (k === 'textDraws') { const r = getTextDrawBounds(o); return `${uid} ${tdType(o)} ${quoted(tdName(o), 40)} on the screen at ${[r.x, r.y, r.w, r.h].map(num).join(', ')} (x, y, width, height)${o.group ? ` group ${quoted(o.group)}` : ''}${o.fx ? ` effect ${o.fx.type}` : ''}${o.locked ? ' locked' : ''}`; }
  const id = k === 'actors' ? o.skin : o.model, what = k === 'removed' ? `removes ${placeName(o.model)} within ${num(o.radius)} m` : `${k.replace(/s$/, '')}${id !== undefined ? ' ' + placeName(id) : ''}`;
  const place = Number.isFinite(o.x) ? ` at ${at3(o)}` : '', turn = Number.isFinite(o.rz) ? ` rot ${num(o.rx || 0)}, ${num(o.ry || 0)}, ${num(o.rz)}` : Number.isFinite(o.angle) ? ` angle ${num(o.angle)}` : '';
  return `${uid} ${what}${o.name && o.name !== o.comment ? ' ' + quoted(o.name, 40) : ''}${place}${turn}${o.interior > 0 ? ' interior ' + o.interior : ''}${o.attach?.to ? ' attached to ' + o.attach.to : ''}${o.group ? ' group ' + quoted(o.group.name || o.group.id, 40) : ''}${o.comment ? ' comment ' + quoted(o.comment, 40) : ''}`;
}

// ---------------------------------------------------------------------------------------------- catalog
let list = null, listOf = null, ownAt = 0;
function objects() {
  const gd = app.gd;
  if (listOf !== gd.models || !list || ownAt !== gd.ownAt) {                      // (own models come and go in the same list; the ones of the draft are in no catalog)
    list = gd.catalog().filter(c => !c.isLod && c.def.type !== 'cars' && c.def.type !== 'peds' && c.def.type !== 'weap');
    for (const d of gd.models.values()) if (d.held) list.push({ id: d.id, name: d.label, category: 'Modelos próprios', region: '', isLod: false, def: d });
    listOf = gd.models; ownAt = gd.ownAt;
  }
  return list;
}
export const isObjectModel = (id) => objects().some(c => c.id === id);

export async function findModels(a, job) {
  const boxes = await readBoxes();
  if (!a.query && !a.category && !a.ids && !a.used_near && !a.min_size && !a.max_size) {
    const n = new Map();
    for (const c of objects()) n.set(c.category, (n.get(c.category) || 0) + 1);
    const names = [...OBJECT_CATEGORIES.filter(k => n.has(k)), ...[...n.keys()].filter(k => !OBJECT_CATEGORIES.includes(k))];
    return `${objects().length} models. Categories (use them as they are written here):\n` + names.map(k => `${k}: ${n.get(k)}${t(k) !== k ? ' (' + t(k) + ')' : ''}`).join('\n');
  }
  let found = objects(), uses = null, whole = null, note = '';
  if (a.ids) { const by = new Map(found.map(c => [c.id, c])); found = a.ids.map(i => by.get(i)).filter(Boolean); }
  if (a.category) {
    const want = a.category.toLowerCase();
    if (!found.some(c => c.category.toLowerCase() === want || t(c.category).toLowerCase() === want)) throw new AiError('There is no such category. Call find_models with nothing to see the names.');
    found = found.filter(c => c.category.toLowerCase() === want || t(c.category).toLowerCase() === want);
  }
  if (a.used_near) {
    uses = new Map();
    app.streamer.eachNear(a.used_near[0], a.used_near[1], 300, i => { if (!i.isLod) uses.set(i.id, (uses.get(i.id) || 0) + 1); });
    whole = found; found = found.filter(c => uses.has(c.id));
  }
  // (how good each one is for the words asked; what is no name of the game, as "tent" or "sandbag", is found by what the thing is: ai/words.js)
  let score = () => 1;
  if (a.query) {
    const any = a.query.toLowerCase().split('|').map(s => s.trim().split(/\s+/).filter(Boolean)).filter(w => w.length);
    const nick = store.get('favAliases', {});                                     // (the names the user gave to models)
    const meant = meantBy(any.map(w => w.join(' ')));
    score = (c) => {
      const name = `${c.name} ${nick[c.id] || ''}`.toLowerCase(), txd = String(c.def.txd || '').toLowerCase();
      let best = meant.has(c.id) ? 5 - meant.get(c.id) / 100 : 0;
      for (const words of any) {
        if (words.length === 1 && /^\d+$/.test(words[0]) && +words[0] === c.id) return 9;
        if (words.every(w => name.includes(w))) best = Math.max(best, words.some(w => name.startsWith(w)) ? 4 : 3);
        else if (words.every(w => name.includes(w) || txd.includes(w) || c.category.toLowerCase().includes(w))) best = Math.max(best, 1);
      }
      return best;
    };
  }
  // (the sizes on disk are of the models of the game: the own ones are measured)
  const mine = (whole || found).filter(c => c.def.source === 'samsp-custom' && !boxes.get(c.id)).slice(0, 60).map(c => c.id), sized = new Map();
  if (mine.length) { await loadModels(mine, job, true).catch(() => {}); for (const i of mine) if (app.models.ready.get(i)) { const b = boxOf(i); sized.set(i, [...b.min.toArray(), ...b.max.toArray()]); } }
  const sizeOf = (id) => boxes.get(id) || sized.get(id), fits = (c) => { const b = sizeOf(c.id); return b && [0, 1, 2].every(k => (!a.min_size || b[k + 3] - b[k] >= a.min_size[k]) && (!a.max_size || b[k + 3] - b[k] <= a.max_size[k])); };
  const narrow = (all) => all.map(c => [score(c), c]).filter(e => e[0] && (!(a.min_size || a.max_size) || fits(e[1]))).sort((x, y) => y[0] - x[0]).map(e => e[1]);
  found = narrow(found);
  if (uses && !found.length) { found = narrow(whole); uses = null; if (found.length) note = 'The map of the game uses none of these within 300 m of there. In the whole catalog, '; }
  if (uses) found = [...found].sort((x, y) => uses.get(y.id) - uses.get(x.id));
  if (!found.length) return 'No model found. Try other words (they are the names of the game files: short, in English), fewer limits of size, or a category.';
  const most = Math.min(a.limit || (a.pictures ? 20 : 30), 100), shown = found.slice(0, most);
  const nicks = store.get('favAliases', {}), lines = shown.map(c => { const b = sizeOf(c.id); return `${c.id} ${c.name}${nicks[c.id] ? ` (the user calls it ${JSON.stringify(nicks[c.id])})` : ''}, ${c.category}, ${sizeText(b)}${b && b[2] < -0.05 ? ` origin ${num(-b[2])} above its base` : ''}${lookText(c.id)}${uses ? `, ${uses.get(c.id)} here` : ''}${c.region && c.region !== 'Genéricos' ? `, ${c.region}` : ''}`; });
  const missing = (a.ids || []).filter(i => !found.some(c => c.id === i));
  const text = `${note}${found.length} found${found.length > most ? `, the first ${most}` : ''}:\n${lines.join('\n')}${missing.length ? `\nNot objects of this catalog: ${missing.join(', ')}` : ''}`;
  if (!a.pictures) return text;
  job.say('models');
  const ids = shown.slice(0, 20).map(c => c.id);
  return { text: text + (shown.length > 20 ? '\nIn the picture: the first 20.' : ''), images: [await modelSheet(ids, job)] };
}

// ---------------------------------------------------------------------------------------------- the map
export async function queryMap(a, job) {
  const fn = ASK[a.what];
  if (!fn) throw new AiError('what must be one of: ' + Object.keys(ASK).join(', '));
  const p = seen();
  workIn(a);
  return fn(a, p, Land.of(p), job);
}

const groundText = (land, g, not) => {
  const slope = g.kind === 'water' ? 0 : Math.acos(Math.min(1, land.normal(g.x, g.y, g.z, not).z)) * R2D;
  return `z ${num(g.z)}, ${g.kind}${slope >= 1 ? `, slope ${Math.round(slope)}°` : ', flat'}${g.water !== undefined && g.kind !== 'water' ? `, under water (level ${num(g.water)})` : ''}` +
    `${g.item ? `, on the object ${g.item.uid} (${placeName(g.item.model)})` : g.inst && !g.land ? `, on ${placeName(g.inst.id)}` : ''}${g.roof ? `, something ${num(g.roof, 1)} m above` : ''}`;
};

// The size of a rectangle on the ground, which is measured all over
function sizeAsked(a) { if (a.size.some(v => !(v > 0 && v <= 1000))) throw new AiError('size is [x, y] in meters, up to 1000 each.'); return a.size; }

const ASK = {
  async ground(a, p, land, job) {
    if (a.points || !a.area) {
      const pts = a.points || [(({ x, y, z }) => (z === null ? [x, y] : [x, y, z]))(placeAsked(a))];
      await land.load(pts, 2, job);
      return pts.map(([x, y, z]) => { const g = land.at(x, y, z ?? null); return `${num(x)}, ${num(y)}: ${g ? groundText(land, g) : 'nothing there'}`; }).join('\n');
    }
    const b = boundsOf(a.area);
    let step = a.step || Math.max(1, Math.ceil(Math.max(b.x1 - b.x0, b.y1 - b.y0) / 20));
    while (((b.x1 - b.x0) / step + 1) * ((b.y1 - b.y0) / step + 1) > 900) step *= 2;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    await land.load([[cx, cy]], Math.max(b.x1 - cx, b.y1 - cy) + 1, job);
    const xs = [], rows = [], all = [], kinds = new Map();
    for (let x = b.x0; x <= b.x1 + 1e-6; x += step) xs.push(x);
    for (let y = b.y1; y >= b.y0 - 1e-6; y -= step) {
      rows.push(`${num(y)}: ` + xs.map(x => {
        if (!inside(a.area, x, y) && !inside(a.area, x + 0.01, y + 0.01) && !inside(a.area, x - 0.01, y - 0.01)) return '-';
        const g = land.at(x, y, a.area[0][2] ?? null);
        if (!g) return '?';
        all.push(g.z); kinds.set(g.kind, (kinds.get(g.kind) || 0) + 1);
        return num(g.z, 1) + (g.water !== undefined ? 'w' : '');
      }).join(' '));
      await rest(job);
    }
    if (!all.length) return 'Nothing measured: the area is smaller than the step.';
    return `Heights each ${num(step)} m, the lowest ${num(Math.min(...all))}, the highest ${num(Math.max(...all))} (w: under water; -: outside the area). Made of: ${[...kinds].sort((x, y) => y[1] - x[1]).map(k => `${k[0]} ${Math.round(k[1] / all.length * 100)}%`).join(', ')}.\ny \\ x: ${xs.map(x => num(x)).join(' ')}\n${rows.join('\n')}`;
  },

  async buildings(a, p, land, job) {
    const s = placeAsked(a), most = a.limit || 60, want = a.category?.toLowerCase();
    await land.load([[s.x, s.y]], s.r, job);
    const boxes = await readBoxes();
    const got = land.buildings(s.x, s.y, s.r, s.z !== null && s.z > 900 ? s.z : null, i => (a.model === undefined || i.id === a.model) && (!want || categoryOf(i.def).toLowerCase() === want || t(categoryOf(i.def)).toLowerCase() === want))
      .filter(e => (!s.area || inside(s.area, e.inst.x, e.inst.y)) && (s.z !== null && s.z > 900 ? true : e.inst.z < 900));
    if (!got.length) return 'No object of the map of the game there.';
    return `${got.length} objects of the map of the game${got.length > most ? `, the nearest ${most}` : ''} (land: the ground itself):\n` +
      got.slice(0, most).map(({ inst, d }) => `${placeName(inst.id)}, ${land.isLandInst(inst) ? 'land' : categoryOf(inst.def)}, ${sizeText(boxes.get(inst.id))}, at ${at3(inst)}, rz ${num(turnOf(inst), 1)}, ${num(d, 1)} m away`).join('\n');
  },

  async items(a, p) {
    const most = a.limit || 60, d = draftNow(), rows = d?.rows();
    let uids = a.selected ? app.editor.selection.filter(u => p.find(u) || otherOf(p, u)) : null;
    if (!uids) {
      const s = a.at || a.area || a.model === undefined ? placeAsked(a) : null;
      uids = [];
      for (const k of ['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints', 'mapIcons', 'removed']) for (const o of [p, ...others(p).map(e => e.project)].flatMap((q, i) => (i ? q[k].filter(r => !p.find(r.uid)) : q[k]))) {
        if (a.model !== undefined && o.model !== a.model) continue;
        if (s && (!Number.isFinite(o.x) || (s.area ? !inside(s.area, o.x, o.y) : Math.hypot(o.x - s.x, o.y - s.y) > s.r) || (s.z !== null && Math.abs(o.z - s.z) > Math.max(60, s.r)))) continue;
        uids.push(o.uid);
      }
    }
    if (!uids.length) return a.selected ? 'The user selected no item of the project.' : 'No item of the project there.';
    return `${uids.length} items${uids.length > most ? `, the first ${most}` : ''}:\n` + uids.slice(0, most).map(u => itemLine(p, u) + (rows?.has(u) ? ' (your draft)' : '')).join('\n') + others(p).filter(e => uids.some(u => !p.find(u) && e.project.find(u))).map(e => `\nWhat is ${ofProject(e)}: ${howToChange(e)}`).join('');
  },

  async street(a, p, land, job) {
    const s = placeAsked(a, 60), st = await streetNear(land, s.x, s.y, s.z, s.r, 2, job);
    if (!st) return 'The game has no street near this place.';
    const every = Math.max(1, Math.ceil(st.points.length / (a.limit || 25)));
    const half = st.points.filter(q => !q.cross), mid = (k) => { const l = (half.length ? half : st.points).map(q => q[k]).sort((x, y) => x - y); return l[l.length >> 1]; };
    return `The nearest street is ${num(st.d, 1)} m from there. ${num(st.length, 0)} m of it inside the radius; the kerbs are about ${num(mid('left'), 1)} m to the left and ${num(mid('right'), 1)} m to the right of its middle, going along the points below.\n` +
      'Middle of the street: x, y, z, direction (degrees, the way a model with rz of this value has its x axis along it), left, right:\n' +
      st.points.filter((q, i) => i % every === 0 || i === st.points.length - 1).map(q => `${num(q.x)}, ${num(q.y)}, ${num(q.z)}, ${num((q.dir * R2D + 360) % 360, 0)}°, ${num(q.left, 1)}, ${num(q.right, 1)}${q.cross ? ', crossing' : ''}`).join('\n');
  },

  async free(a, p, land, job) {
    const s = placeAsked(a);
    if (!a.size) throw new AiError('Say the size [x, y] of the rectangle.');
    const [sx, sy, sz = 4] = sizeAsked(a), r = Math.hypot(sx, sy) / 2;
    await land.load([[s.x, s.y]], r + 2, job);
    const f = footprint(land, s.x, s.y, s.z, sx, sy, a.rz || 0);
    if (!f) return 'There is no ground there.';
    const hit = land.touching([-sx / 2, -sy / 2, f.high - f.z + 0.25, sx / 2, sy / 2, f.high - f.z + Math.max(0.3, sz)], matrixOf({ x: s.x, y: s.y, z: f.z, rz: a.rz || 0 }));
    return `${hit.length ? `Not free: ${hit.length} things in the way.` : 'Free.'} The ground under it goes from ${num(f.low)} to ${num(f.high)}${f.water ? ', and part of it is under water' : ''}.` +
      (hit.length ? '\n' + hit.slice(0, a.limit || 40).map(h => (h.item ? itemLine(p, h.item.uid) : `of the map: ${placeName(h.inst.id)} at ${at3(h.inst)}`)).join('\n') : '');
  },

  async flat(a, p, land, job) {
    const s = placeAsked(a, 60);
    if (!a.size) throw new AiError('Say the size [x, y] of what goes there.');
    // (even: how much the ground may go up and down there, in meters: for the commands that look for a place)
    const most = a.even || 0.6, [sx, sy, sz = 4] = sizeAsked(a), r = Math.min(s.r, 200), floor = s.z !== null && s.z > 900 ? s.z : null, step = Math.max(r / 40, Math.min(4, Math.max(1, Math.min(sx, sy) / 3)));
    await land.load([[s.x, s.y]], r + Math.hypot(sx, sy) / 2, job);
    // (a place on another level, as the bottom of a canal beside a street, comes after the ones on the level of the one that was asked)
    const home = land.at(s.x, s.y, floor)?.z, off = (z) => (home !== undefined && Math.abs(z - home) > 4 ? 6 : 0);
    // the ground on a grid, each place measured once; the places that look good are measured again in full
    const lane = await lanes(land, s, r, job), n = Math.ceil(r / step), wide = Math.ceil(Math.max(sx, sy) / 2 / step), grid = new Map(), out = [];
    for (let i = -n - wide; i <= n + wide; i++) for (let j = -n - wide; j <= n + wide; j++) {
      await rest(job);
      const g = land.at(s.x + i * step, s.y + j * step, floor);
      if (g && g.water === undefined && g.kind !== 'water') grid.set(i * 1000 + j, g);
    }
    const turns = sx === sy ? [[0, sx, sy]] : [[0, sx, sy], [90, sy, sx]];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const x = s.x + i * step, y = s.y + j * step, far = Math.hypot(i, j) * step, mid = grid.get(i * 1000 + j);
      if (!mid || far > r || (s.area && !inside(s.area, x, y))) continue;
      for (const [rz, w, h] of turns) {
        const wi = Math.floor(w / 2 / step), hj = Math.floor(h / 2 / step);
        let low = mid.z, high = mid.z, good = true;
        for (let u = -wi; u <= wi && good; u++) for (let v = -hj; v <= hj; v++) { const g = grid.get((i + u) * 1000 + j + v); if (!g) { good = false; break; } low = Math.min(low, g.z); high = Math.max(high, g.z); }
        if (good && high - low <= most) out.push({ x, y, z: mid.z, from: low - mid.z + 0.9, to: high - mid.z + sz, rz, bad: (high - low) * 20 + far / r * 4 + (mid.kind === 'road' || lane(x, y, Math.min(sx, sy) / 2) ? 12 : 0) + (mid.roof ? 8 : 0) + off(mid.z) });
      }
      await rest(job);
    }
    out.sort((x, y) => x.bad - y.bad);
    const best = [];
    for (const c of out) {
      if (best.length >= (a.limit || 8)) break;
      if (best.some(b => Math.hypot(b.x - c.x, b.y - c.y) < Math.max(4, Math.min(sx, sy) * 0.8))) continue;
      await rest(job);
      // (first what is plainly in the way, which is known at once: to measure the ground of a place takes 30 times as long)
      if (c.to > c.from && land.touching([-sx / 2, -sy / 2, c.from, sx / 2, sy / 2, c.to], matrixOf(c)).length) continue;
      const f = footprint(land, c.x, c.y, floor, sx, sy, c.rz);
      if (!f || f.water || f.kind === 'water' || f.high - f.low > most) continue;
      // (high over what is around it on most sides: a roof, or the top of a wall of rock)
      const rim = [];
      for (let k = 0; k < 8; k++) { const e = k * Math.PI / 4, q = land.at(c.x + Math.cos(e) * (sx / 2 + 12), c.y + Math.sin(e) * (sy / 2 + 12), floor); if (q) rim.push(q.z < f.low - 4); }
      Object.assign(c, f, { street: lane(c.x, c.y, Math.min(sx, sy) / 2), top: rim.length > 3 && rim.filter(Boolean).length > (land.at(c.x, c.y, floor)?.land === false ? 1 : rim.length / 2) });
      if (land.touching([-sx / 2, -sy / 2, c.high - c.z + 0.25, sx / 2, sy / 2, c.high - c.z + Math.max(0.3, sz)], matrixOf(c)).length) continue;
      best.push(c);
    }
    if (!best.length) return `No flat and free place of ${num(sx)} x ${num(sy)} m within ${num(r)} m of there. Try a smaller size, remove buildings, or build in the air (a track, a platform). If the user said where, ask them before going far from it.`;
    return 'Middle of each place, the best first:\n' + best.map(c => `${num(c.x)}, ${num(c.y)}, ground ${num(c.low)} to ${num(c.high)}, rz ${c.rz}, ${c.street ? 'in a street, with the traffic' : c.kind === 'road' ? 'asphalt (a car park or a yard)' : c.kind}${c.roof ? ', covered' : ''}${c.top ? ', on a roof or a high place' : ''}`).join('\n');
  },

  async interiors(a) {
    const words = (a.query || '').toLowerCase().split(/\s+/).filter(Boolean), s = a.at ? { x: a.at[0], y: a.at[1] } : null;
    let l = INTERIOR_PLACES.filter(i => words.every(w => `${i.name} ${t(i.name)} ${i.category} ${t(i.category)}`.toLowerCase().includes(w)));
    if (s) l = [...l].sort((i, j) => Math.hypot(i.x - s.x, i.y - s.y) - Math.hypot(j.x - s.x, j.y - s.y));
    return l.length ? `${l.length} rooms of the game, with their furniture and nobody in them (add_people puts who works there): the name (say it in the command entrance), interior, floor of its door\n` + l.slice(0, a.limit || 60).map(i => `${t(i.name)} (${t(i.category)}), interior ${i.interior}, ${at3(interiorSide(i))}`).join('\n') : 'No room with this name.';
  },

  async plan(a, p) {
    const all = [p, ...others(p).map(e => e.project)], near = (o) => o.group?.gen?.params?.plan && (!a.at || Math.hypot(o.x - a.at[0], o.y - a.at[1]) < (a.radius || 60));
    const got = all.map(q => [q, a.selected ? app.editor.selection.filter(u => q.find(u)) : q.objects.filter(near).map(o => o.uid)]).filter(x => x[1].length);
    if (!got.length) return 'There is no construction with a plan there. Say at and radius, or selected.';
    const { planText } = await import('./build.js');                     // (asked for here: build.js needs the commands, which need this file)
    const whose = (q) => (q === p ? '' : `This one is ${ofProject(others(p).find(e => e.project === q))}.\n`);
    return got.flatMap(([q, uids]) => (a.selected ? [whose(q) + planText(q, uids)] : uids.slice(0, 5).map(u => whose(q) + planText(q, [u])))).join('\n\n');
  },

  async problems(a, p) {
    const issues = issuesOf(p, sceneOf(p)), rows = draftNow()?.rows();
    if (!issues.length) return 'The diagnosis found nothing wrong.';
    const mine = (i) => (rows && i.uids.some(u => rows.has(u)) ? 1 : 0);
    return `${issues.length} found by the diagnosis (error, warn, hint):\n` + issues.map(i => [mine(i), i]).sort((x, y) => y[0] - x[0]).slice(0, a.limit || 60)
      .map(([m, i]) => `${i.level}${m ? ' (your draft)' : ''} [${i.kind}]${i.fix ? ' (the command diagnosis corrects it)' : ''}: ${quoted(i.text, 260)}${i.uids.length ? ` items: ${i.uids.slice(0, 12).join(' ')}${i.uids.length > 12 ? ` and ${i.uids.length - 12} more` : ''}` : ''}`).join('\n');
  },
};

// fn(x, y, more): is the place on the asphalt of a street of the game? (some streets have no surface of their own). Of the one nearest to s the kerbs are
// measured; the others around have the width of their lanes, and one that goes over the place or under it does not count
export async function lanes(land, s, r, job) {
  const st = s.z !== null && s.z > 900 ? null : await streetNear(land, s.x, s.y, s.z, r + 30, 3, job).catch(() => null);
  const others = s.z !== null && s.z > 900 ? [] : await streetPieces(s.x, s.y, r + 15).catch(() => []);
  const inOther = (x, y, more) => others.some(q => {
    const f = Math.max(0, Math.min(1, ((x - q.x) * q.dx + (y - q.y) * q.dy) / (q.len * q.len || 1)));
    return Math.hypot(q.x + q.dx * f - x, q.y + q.dy * f - y) < q.half - 0.4 + more && Math.abs((land.at(x, y)?.z ?? q.z) - q.z - q.dz * f) < 3;
  });
  return (x, y, more = 0) => (!!st && st.points.some(q => { const dx = x - q.x, dy = y - q.y, on = dx * Math.cos(q.dir) + dy * Math.sin(q.dir), off = dy * Math.cos(q.dir) - dx * Math.sin(q.dir); return Math.abs(on) <= 2 && off < q.left + more && -off < q.right + more; })) || inOther(x, y, more);
}

// The ground under a rectangle: { z (its middle), low, high, kind, water, roof }, or null when a part of it has none
// (a point every 1.25 m or so: a step or a low wall between two points farther apart was not seen)
export function footprint(land, x, y, z, sx, sy, rz, parts = Math.min(24, Math.max(6, Math.ceil(Math.max(sx, sy) / 1.25)))) {
  const c = Math.cos(rz / R2D), s = Math.sin(rz / R2D), mid = land.at(x, y, z);
  if (!mid) return null;
  let low = mid.z, high = mid.z, water = false, roof = !!mid.roof;
  for (let i = 0; i <= parts; i++) for (let j = 0; j <= parts; j++) {
    const u = (i / parts - 0.5) * sx, w = (j / parts - 0.5) * sy, g = land.at(x + u * c - w * s, y + u * s + w * c, z ?? null);
    if (!g) return null;
    low = Math.min(low, g.z); high = Math.max(high, g.z);
    if (g.water !== undefined) water = true;
    if (g.roof) roof = true;
  }
  return { z: mid.z, low, high, kind: mid.kind, water, roof };
}
