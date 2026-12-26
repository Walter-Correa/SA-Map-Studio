// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: checks that look at a project and say what will go wrong in the game, in three levels (error: it does not
// work or does not appear; warn: it works badly; hint: worth knowing). Each check is registered once and runs in the mode it
// serves; the panel (ui/diagnosis.js) runs them while the map is edited, before exporting and before testing.
//
// registerCheck(id, modes, run, { slow }) adds one: modes is 'mp', 'sp' or 'both'; run(ctx) returns a list of issues (or
// nothing). slow checks (ray casts, faces, loaded models) run only when the panel is open, before exporting and testing.
// An issue: { level: 'error' | 'warn' | 'hint', text (already translated), uids: [items to select], at: { x, y, z } (where
// the camera goes when there are no items), fix: { label, run() } (only a safe change, made in ONE undo step;
// false: nothing could be changed) }.
// ctx: { project, mode ('mp' | 'sp'), server ('omp' | 'samp'), streamer, ansi, client (SA-MP version of the test or ''),
// purpose ('live' | 'export' | 'test'), slow or only ('fast' | 'slow' | 'all'), gd, editor, others (names of the other projects
// of the mode), sanitize (pwn.js sanitizeIdent), ground (world/groundCol.js: the ground of the whole map) }.
// An issue may also have `kind`: a short fixed name of its message, when the check gives more than one (what the user turns off or
// marks as ok is check + kind).
import * as THREE from 'three';
import { t } from '../ui/i18n.js';
import { npcLimit, npcRole, doorSideSet, doorReady, doorLanding, doorCpSize, DOOR_PICKUP_REACH, modelLibrary, itemActions } from './project.js';
import { isText } from './materials.js';
import { gateDistance } from './gates.js';
import { ascii, gameCodes, cutText, giveVehicleOk } from '../formats/cleo.js';
import { racePoints, raceGrid } from '../world/checkpoints.js';
import { racePointName } from '../ui/raceDialog.js';
import { gridGroundZ } from './raceAuto.js';
import { MAP_KINDS, categoryOf } from './mapList.js';
import { backToFirst } from './idChange.js';
import { facesMeet, facesOf, separateCoplanar } from './editTools.js';
import { getLocalBox } from './editor.js';
import { tdName } from './tdSets.js';
import { TDFX_BY_ID, tdfxInCode } from './tdfx.js';
import { COL_REACH } from '../world/groundCol.js';
import { particleKind } from '../world/particlePreview.js';

const checks = new Map();
export const LEVELS = ['error', 'warn', 'hint'];

export function registerCheck(id, modes, run, opts = {}) {
  const list = modes === 'both' ? ['mp', 'sp'] : [].concat(modes);
  checks.set(id, { id, modes: list, run, slow: !!opts.slow });
}
export const checkModes = (id) => checks.get(id)?.modes || [];

// Runs every check of the mode; a check that fails is skipped (logged), so one bug never hides the others
export function runChecks(ctx) {
  const out = [], want = ctx.only || (ctx.slow ? 'all' : 'fast');   // only: 'fast', 'slow' or 'all'
  for (const c of checks.values()) {
    if (!c.modes.includes(ctx.mode) || (want === 'fast' && c.slow) || (want === 'slow' && !c.slow)) continue;
    try {
      for (const is of c.run(ctx) || []) if (is && LEVELS.includes(is.level) && is.text) out.push({ ...is, check: c.id, kind: is.kind ? `${c.id}:${is.kind}` : c.id, uids: is.uids || [] });
    } catch (err) { console.warn('diagnosis', c.id, err); }
  }
  out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  return out;
}

export const countLevels = (issues) => {
  const n = { error: 0, warn: 0, hint: 0 };
  for (const is of issues) n[is.level]++;
  return n;
};

// ---------------------------------------------------------------------------------------------- limits
// SA-MP 0.3.7 and open.mp (open.mp limits page and the includes of the test server, omp_*.inc). Objects and vehicles start at
// id 1, so a pool of 1000 holds 999. The streamer has no total limit; per player it shows 500 objects (Streamer_SetVisibleItems).
export const SERVER_NAMES = { samp: 'SA-MP 0.3.7', omp: 'open.mp' };
export function mpLimits(server) {
  return {
    objects: server === 'samp' ? 999 : 1999, vehicles: 1999, actors: 1000, actorsShown: 51, labels: 1024, pickups: 4096,
    gangZones: 1024, textDraws: 2048, playerTextDraws: 256, progressBars: 85, mapIcons: 100,
    materialText: 2048, textDrawText: 1024, textDrawCodes: 255,
  };
}
export const STREAMER = { objectsVisible: 500, objectStream: 300, objectDraw: 300 };

// ---------------------------------------------------------------------------------------------- helpers
const KIND_NAMES = { objects: 'Objeto', vehicles: 'Veículo', actors: 'Actor', pickups: 'Pickup', labels: 'Texto 3D', checkpoints: 'Checkpoint', mapIcons: 'MapIcon', textDraws: 'TextDraw', gangZones: 'GangZone', areas: 'Área', sequences: 'Sequência', removed: 'Objeto removido' };
const posKinds = ['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints', 'mapIcons', 'areas'];
const near = (a, b, e) => Math.abs(a - b) <= e;
// the items a fix takes: all of them, or only those still on the list (the others were marked as ok)
const pick = (uids, keep) => (keep ? uids.filter(u => keep.has(u)) : uids);
const angle = (a, b) => near((((a - b) % 360) + 540) % 360 - 180, 0, 0.01);

export function modelName(gd, id) {
  const d = gd?.models.get(id);
  return d ? (d.type === 'cars' && d.gameName ? d.gameName : d.name || d.model || String(id)) : String(id);
}

// Short name of an item for the list: its comment, or what it is and its model
export function itemLabel(project, uid, gd) {
  const kind = project.kindOf(uid), o = project.find(uid);
  if (!o) return uid;
  const name = t(KIND_NAMES[kind] || kind);
  const id = kind === 'actors' ? o.skin : o.model;
  const what = o.comment ? o.comment : kind === 'labels' ? String(o.text || '').slice(0, 30) : kind === 'textDraws' ? tdName(o).slice(0, 30) : kind === 'checkpoints' ? (racePointName(o) || '') : (id !== undefined ? `${modelName(gd, id)} (${id})` : '');
  return what ? `${name}: ${what}` : name;
}

// The NPC actors of open.mp and the objects they stand on (those are server objects even with the streamer)
const ompNpcs = (ctx) => (ctx.server === 'omp' ? (ctx.project.actors || []).filter(a => a.npc) : []);

// Characters the Windows ANSI code page (cp1252) has: the others become '?' in the saved .pwn and in the test server's map
const CP1252_HIGH = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');
export const lostInAnsi = (s) => [...new Set([...String(s || '')].filter(ch => { const c = ch.codePointAt(0); return c > 0xFF && !CP1252_HIGH.has(ch) || (c >= 0x80 && c < 0xA0); }))];

// {RRGGBB} codes of SA-MP: a brace that opens a code but is not exactly six hex digits shows as text (or eats letters)
export const brokenColorCodes = (s) => {
  const out = [];
  for (const m of String(s || '').matchAll(/\{[^{}\s]{0,8}\}|\{[0-9A-Fa-f]{1,6}(?![0-9A-Fa-f}])/g)) if (!/^\{[0-9A-Fa-f]{6}\}$/.test(m[0])) out.push(m[0]);
  return out;
};

const exportId = (name, sanitize) => sanitize(name).slice(0, 17).replace(/_+$/, '');

// ---------------------------------------------------------------------------------------------- Multiplayer limits
registerCheck('mp-limits', 'mp', (ctx) => {
  const p = ctx.project, L = mpLimits(ctx.server), srv = SERVER_NAMES[ctx.server], out = [];
  const over = (list, limit) => list.slice(limit).map(o => o.uid);
  const npcObj = new Set(ompNpcs(ctx).map(a => a.npc.surf?.type === 'object' ? a.npc.surf.uid : null).filter(Boolean));
  const serverObjs = ctx.streamer ? p.objects.filter(o => npcObj.has(o.uid)) : p.objects;
  if (serverObjs.length > L.objects) out.push({ kind: 'objects', level: 'error', uids: over(serverObjs, L.objects),
    text: ctx.streamer ? t('Objetos que ficam no servidor (um NPC anda neles): {0}, e o {1} aceita até {2}. Os que passarem não aparecem.', serverObjs.length, srv, L.objects)
      : t('Objetos criados com CreateObject: {0}, e o {1} aceita até {2}. Os que passarem não aparecem; use CreateDynamicObject (streamer).', serverObjs.length, srv, L.objects) });
  const cap = (list, limit, fn) => { if (list.length > limit) out.push({ kind: fn, level: 'error', uids: over(list, limit), text: t('Itens com {0}: {1}, mais que o limite de {2}. Os que passarem não aparecem no jogo.', fn, list.length, limit) }); };
  cap(p.vehicles, L.vehicles, 'CreateVehicle');
  const actors = (p.actors || []).filter(a => !(a.npc && ctx.server === 'omp'));
  cap(actors, L.actors, 'CreateActor');
  if (actors.length > L.actorsShown && actors.length <= L.actors) out.push({ kind: 'actors-shown', level: 'hint', uids: [], text: t('Actors no projeto: {0}. O cliente mostra no máximo {1} ao mesmo tempo.', actors.length, L.actorsShown) });
  if (!ctx.streamer) { cap(p.labels, L.labels, 'Create3DTextLabel'); cap(p.pickups, L.pickups, 'CreatePickup'); }
  cap(p.gangZones, L.gangZones, 'GangZoneCreate');
  cap(p.textDraws.filter(x => x.type !== 'progress' && !x.isPlayer), L.textDraws, 'TextDrawCreate');
  cap(p.textDraws.filter(x => x.type !== 'progress' && x.isPlayer), L.playerTextDraws, 'CreatePlayerTextDraw');
  cap(p.textDraws.filter(x => x.type === 'progress'), L.progressBars, 'CreatePlayerProgressBar');
  if (!ctx.streamer && p.mapIcons.length > L.mapIcons) out.push({ kind: 'map-icons', level: 'warn', uids: over(p.mapIcons, L.mapIcons),
    text: t('Ícones do mapa: {0}, mais que os {1} lugares de SetPlayerMapIcon. Os que passarem ficam fora do código; com o streamer, saem todos.', p.mapIcons.length, L.mapIcons) });
  const raceUids = new Set((p.races || []).map(r => r.uid));
  if (!ctx.streamer) for (const race of [false, true]) {
    const cps = p.checkpoints.filter(c => (c.cpKind === 'race') === race && !raceUids.has(c.route)); // (the race script shows the points of a race one at a time)
    if (cps.length > 1) out.push({ kind: race ? 'race-cps' : 'cps', level: 'warn', uids: cps.map(c => c.uid), text: race
      ? t('Checkpoints de corrida sem o streamer: cada jogador vê só um por vez.')
      : t('Checkpoints sem o streamer: cada jogador vê só um por vez.') });
  }
  if (ctx.client === '0.3.7-R1' && p.textDraws.length) out.push({ kind: 'r1', level: 'hint', uids: [], text: t('O cliente 0.3.7-R1 pode deixar de mostrar parte das TextDraws e barras quando são muitas. As outras versões mostram todas.') });
  return out;
});

// ---------------------------------------------------------------------------------------------- Singleplayer limits
registerCheck('sp-limits', 'sp', (ctx) => {
  const p = ctx.project, out = [];
  const roles = (p.actors || []).map(npcRole), limit = npcLimit(roles);
  if (roles.length > limit) out.push({ kind: 'npcs', level: 'error', uids: p.actors.slice(limit).map(a => a.uid), text: t('Com esse comportamento o projeto aceita até {0} NPCs, e ele já tem {1}. Remova NPCs antes.', limit, roles.length) });
  // Messages of the actions: the game has only the plain letters (the others become ?) and a box takes up to MSG_MAX of them
  const lost = [], cut = [];
  const said = (it) => [...itemActions(it).map(a => a.text), ...(it.steps || []).map(s => s.text), it.endText, it.failText].filter(Boolean);
  for (const it of [...p.checkpoints, ...p.pickups, ...(p.areas || []), ...(p.sequences || [])]) for (const text of said(it)) {
    const plain = gameCodes(ascii(text));
    if (/\?/.test(ascii(text).replace(/\?/g, (m, i) => (text[i] === '?' ? '' : m))) && !lost.includes(it.uid)) lost.push(it.uid);
    if (cutText(plain).length < plain.length && !cut.includes(it.uid)) cut.push(it.uid);
  }
  if (lost.length) out.push({ kind: 'letters', level: 'warn', uids: lost, text: t('Mensagens com letras que o jogo não tem: no jogo elas viram "?".') });
  if (cut.length) out.push({ kind: 'long', level: 'warn', uids: cut, text: t('Mensagens longas demais para a caixa do jogo: o fim delas é cortado.') });
  return out;
});

// ---------------------------------------------------------------------------------------------- models
registerCheck('model-missing', 'both', (ctx) => {
  const p = ctx.project, gd = ctx.gd, out = [];
  if (!gd) return out;
  const lost = new Set((p.lostModels || []).map(m => m.id));
  const missing = (id) => !gd.models.has(id) && !lost.has(id) && !(p.mode === 'sp' && p.modModels[id] && p.modModels[id].mod !== 'SA-MP');   // (a model of a mod: modChecks.js)
  const objs = p.objects.filter(o => missing(o.model));
  const vehs = p.vehicles.filter(v => v.model < 400 || v.model > 611 || missing(v.model));
  const acts = (p.actors || []).filter(a => missing(a.skin));
  const picks = p.pickups.filter(o => missing(o.model));
  const all = [...objs, ...vehs, ...acts, ...picks];
  if (!all.length) return out;
  const ids = [...new Set(all.map(o => o.skin ?? o.model))].slice(0, 6).join(', ');
  // Safe fix: the items that came from another id go back to it, when that one exists
  const back = all.filter(o => Number.isInteger(o.firstModel) && gd.models.has(o.firstModel));
  out.push({ level: 'error', uids: all.map(o => o.uid),
    text: t('Itens com um modelo que não existe no jogo nem nos modelos próprios ({0}): eles não aparecem.', ids),
    fix: back.length ? { label: t('Voltar ao modelo anterior'), run: (keep) => p.updateItems(t('Voltar ao modelo anterior'), pick(back.map(o => o.uid), keep), (o) => backToFirst(p.kindOf(o.uid), o)) } : null });
  return out;
});

registerCheck('own-model-file', 'both', (ctx) => {
  const p = ctx.project, out = [];
  for (const m of p.lostModels || []) {
    const users = [...p.objects, ...p.pickups].filter(o => o.model === m.id || (o.materials || []).some(x => x.model === m.id));
    if (!users.length) continue;
    out.push({ level: 'warn', uids: users.map(o => o.uid), text: ctx.mode === 'mp'
      ? t('Os arquivos do modelo próprio "{0}" sumiram: no jogo aparece o modelo base nos itens que usam ele.', m.label)
      : t('Os arquivos do modelo próprio "{0}" sumiram: o mod sai sem ele.', m.label) });
  }
  return out;
});

// The models the game makes explode when hit (column "Causes Explosion" of data/object.dat), read once
let explosive = null;
export async function loadObjectDat(gd) {
  if (explosive || !gd?.fs) return explosive;
  try {
    const text = (await gd.fs.tryText('data/object.dat')) || '';
    const set = new Set();
    for (const line of text.split(/\r?\n/)) {
      if (/^\s*(;|$)/.test(line)) continue;
      const a = line.trim().split(/[\s,]+/);
      if (a.length >= 12 && Number(a[11]) !== 0 && Number.isFinite(Number(a[11]))) set.add(a[0].toLowerCase());
    }
    explosive = set;
  } catch { explosive = new Set(); }
  return explosive;
}
registerCheck('explodes', 'both', (ctx) => {
  if (!explosive?.size || !ctx.gd) return [];
  const hit = ctx.project.objects.filter(o => explosive.has(String(ctx.gd.models.get(o.model)?.model || '').toLowerCase()));
  if (!hit.length) return [];
  const names = [...new Set(hit.map(o => modelName(ctx.gd, o.model)))].slice(0, 4).join(', ');
  return [{ level: 'hint', uids: hit.map(o => o.uid), text: t('Objetos de um modelo que o jogo faz explodir quando é atingido ({0}).', names) }];
});

// ---------------------------------------------------------------------------------------------- places
registerCheck('outside-map', 'both', (ctx) => {
  const uids = [];
  for (const k of posKinds) for (const o of ctx.project[k] || []) if (Math.abs(o.x) > 3000 || Math.abs(o.y) > 3000) uids.push(o.uid);
  return uids.length ? [{ level: 'hint', uids, text: t('Itens fora do mapa do jogo (de -3000 a 3000): o radar não mostra esse lugar.') }] : [];
});

// Exact copies: same kind, same model and look, same place and rotation. The fix deletes the copies nothing points to
// (an attached object, a NPC on it), keeping the first one of each place.
registerCheck('exact-copy', 'both', (ctx) => {
  const p = ctx.project, refs = new Set();
  for (const o of [...p.objects, ...p.vehicles]) if (o.attach?.to) refs.add(o.attach.to);
  for (const a of p.actors || []) { if (a.npc?.surf?.uid) refs.add(a.npc.surf.uid); if (a.npc?.vehicle?.uid) refs.add(a.npc.vehicle.uid); }
  const SKIP = new Set(['uid', 'comment', 'preComment', 'blankLinesBefore', 'projectId', 'raw', 'group', 'origin', 'lod', 'firstModel', 'firstLook', 'spare', 'x', 'y', 'z', 'rx', 'ry', 'rz']);
  const sig = (o) => JSON.stringify(Object.keys(o).filter(k => !SKIP.has(k)).sort().map(k => [k, o[k]]));
  const copies = [];
  for (const k of ['objects', 'vehicles', 'pickups', 'labels', 'actors']) {
    const cells = new Map();
    for (const o of p[k] || []) {
      const key = `${Math.round(o.x * 10)},${Math.round(o.y * 10)},${Math.round(o.z * 10)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(o);
    }
    for (const list of cells.values()) {
      if (list.length < 2) continue;
      const kept = [];
      for (const o of list) {
        const twin = kept.find(q => near(q.x, o.x, 0.001) && near(q.y, o.y, 0.001) && near(q.z, o.z, 0.001)
          && angle(q.rx || 0, o.rx || 0) && angle(q.ry || 0, o.ry || 0) && angle(q.rz || 0, o.rz || 0) && sig(q) === sig(o));
        if (!twin) { kept.push(o); continue; }
        // the copy that something points to stays, and the other one goes
        if (refs.has(o.uid) && !refs.has(twin.uid)) { kept.splice(kept.indexOf(twin), 1, o); copies.push(twin.uid); }
        else if (!refs.has(o.uid)) copies.push(o.uid);
      }
    }
  }
  if (!copies.length) return [];
  return [{ level: 'warn', uids: copies, text: t('Cópias exatas de outro item, no mesmo lugar e com a mesma rotação: não mudam nada no jogo e ocupam vagas do limite.'),
    fix: { label: t('Apagar as cópias'), run: (keep) => p.deleteItems(t('Apagar as cópias'), pick(copies, keep)) } }];
});

// ---------------------------------------------------------------------------------------------- texts
registerCheck('mp-texts', 'mp', (ctx) => {
  const p = ctx.project, L = mpLimits(ctx.server), out = [];
  const longMat = [], longTd = [], lateCodes = [], tildes = [], colors = [], ansi = [], lostChars = new Set();
  const texts = [];
  for (const o of p.objects) for (const m of o.materials || []) if (isText(m)) { texts.push([o.uid, m.text, true]); if (String(m.text).length > L.materialText) longMat.push(o.uid); }
  for (const l of p.labels) texts.push([l.uid, l.text, true]);
  for (const a of ompNpcs(ctx)) if (a.npc.bubble) texts.push([a.uid, a.npc.bubble, true]);
  for (const td of p.textDraws) {
    if (td.type === 'progress') continue;
    const s = String(td.text ?? '');
    texts.push([td.uid, s, false]);
    if (s.length > L.textDrawText) longTd.push(td.uid);
    const late = /~[a-z]~/gi; late.lastIndex = L.textDrawCodes;
    if (s.length > L.textDrawCodes && late.exec(s)) lateCodes.push(td.uid);
    if ((s.match(/~/g) || []).length % 2) tildes.push(td.uid);
  }
  for (const [uid, s, embed] of texts) {
    if (embed && brokenColorCodes(s).length) colors.push(uid);
    const lost = lostInAnsi(s);
    if (lost.length) { ansi.push(uid); lost.forEach(ch => lostChars.add(ch)); }
  }
  const uniq = (a) => [...new Set(a)];
  if (longMat.length) out.push({ kind: 'material-long', level: 'error', uids: uniq(longMat), text: t('Textos em objetos com mais de {0} letras: SetObjectMaterialText não aceita.', L.materialText) });
  if (longTd.length) out.push({ kind: 'td-long', level: 'error', uids: longTd, text: t('TextDraws com mais de {0} letras: o texto não aparece inteiro.', L.textDrawText) });
  if (lateCodes.length) out.push({ kind: 'td-codes', level: 'warn', uids: lateCodes, text: t('TextDraws com códigos de cor depois da letra {0}: isso pode fechar o jogo do jogador.', L.textDrawCodes) });
  if (tildes.length) out.push({ kind: 'td-tildes', level: 'warn', uids: tildes, text: t('TextDraws com um número ímpar de "~": isso pode fechar o jogo do jogador.') });
  if (colors.length) out.push({ kind: 'color-codes', level: 'warn', uids: uniq(colors), text: t('Textos com um código de cor quebrado (o certo é {RRGGBB}, com seis dígitos): ele aparece escrito no jogo.') });
  if (ansi.length && (ctx.ansi || ctx.purpose === 'test')) out.push({ kind: 'ansi', level: 'warn', uids: uniq(ansi), text: ctx.purpose === 'test'
    ? t('Textos com letras que o ANSI não tem ({0}): no servidor de teste elas viram "?".', [...lostChars].slice(0, 8).join(' '))
    : t('Textos com letras que o ANSI não tem ({0}): salvos em ANSI, elas viram "?".', [...lostChars].slice(0, 8).join(' ')) });
  return out;
});

// ---------------------------------------------------------------------------------------------- items with a job
registerCheck('race-end', 'mp', (ctx) => {
  // only the loose race checkpoints: the points of a race (Races) get their kind from the route, and a race with one point has a check of its own
  const routes = new Set((ctx.project.races || []).map(r => r.uid));
  const race = ctx.project.checkpoints.filter(c => c.cpKind === 'race' && !routes.has(c.route));
  const last = race[race.length - 1];
  if (!last || ![0, 3].includes(last.type | 0)) return [];
  return [{ level: 'hint', uids: [last.uid], text: t('O último checkpoint de corrida não tem um próximo ponto e não é de chegada: a seta dele aponta para frente, para lugar nenhum.'),
    fix: { label: t('Tornar de chegada'), run: () => ctx.project.updateItems(t('Tornar de chegada'), [last.uid], (o) => { o.type = (o.type | 0) === 3 ? 4 : 1; }) } }];
});

registerCheck('gate-still', 'both', (ctx) => {
  const still = ctx.project.objects.filter(o => o.gate && gateDistance(o) < 0.01 && angle(o.rx || 0, o.gate.orx) && angle(o.ry || 0, o.gate.ory) && angle(o.rz || 0, o.gate.orz));
  return still.length ? [{ level: 'warn', uids: still.map(o => o.uid), text: t('Portões com a posição aberta igual à fechada: eles não se mexem.') }] : [];
});

registerCheck('omp-npcs', 'mp', (ctx) => {
  const out = [], noRec = [], recOut = [], onePoint = [];
  for (const a of ompNpcs(ctx)) {
    const n = a.npc;
    if (n.mode === 'playback' && !n.rec) noRec.push(a.uid);
    else if (n.mode === 'playback' && !ctx.project.recordings?.[n.rec]) recOut.push(a.uid);
    if (n.mode === 'path' && (n.points || []).length < 2) onePoint.push(a.uid);
  }
  if (noRec.length) out.push({ kind: 'no-rec', level: 'error', uids: noRec, text: t('NPCs no modo gravação sem uma gravação (.rec): eles ficam parados.') });
  if (recOut.length) out.push({ kind: 'rec-out', level: 'warn', uids: recOut, text: t('NPCs que usam uma gravação que não está no projeto: copie o .rec para npcmodes/recordings do servidor.') });
  if (onePoint.length) out.push({ kind: 'one-point', level: 'warn', uids: onePoint, text: t('NPCs com um caminho de menos de dois pontos: eles não andam.') });
  return out;
});

// Two projects of the mode with the same export name write the same functions (Map_<name>_Load...): together in one
// gamemode the code does not compile
registerCheck('export-names', 'mp', (ctx) => {
  if (!ctx.others?.length || !ctx.sanitize) return [];
  const mine = exportId(ctx.project.name, ctx.sanitize);
  const same = ctx.others.filter(n => n !== ctx.project.name && exportId(n, ctx.sanitize) === mine);
  return same.length ? [{ level: 'hint', uids: [], text: t('Os projetos "{0}" e "{1}" exportam as mesmas funções (Map_{2}_Load): juntos no mesmo gamemode, o código não compila.', ctx.project.name, same[0], mine) }] : [];
});

// ---------------------------------------------------------------------------------------------- slow: the loaded scene
const hasModel = (node) => {
  if (!node) return false;
  if (node.userData?.box || node.children?.[0]?.userData?.box) return true;
  let mesh = false;
  node.traverse(c => { if (c.isMesh && c.geometry) mesh = true; });
  return mesh;
};

// Objects with faces on the same plane as another object (the anti-flicker of the editing tools fixes them)
registerCheck('coplanar', 'both', (ctx) => {
  const ed = ctx.editor;
  if (!ed) return [];
  const objs = ctx.project.objects.filter(o => !o.attach?.to && ed.nodes.get(o.uid)?.visible);
  if (objs.length > 6000) return [];
  const info = [];
  for (const o of objs) {
    const node = ed.nodes.get(o.uid);
    if (!hasModel(node)) continue;                                  // still loading: its box would be a borrowed 1 m one
    node.updateMatrixWorld(true);
    const lb = getLocalBox(node);
    if (lb.isEmpty()) continue;
    const r = lb.getSize(new THREE.Vector3()).length() / 2;
    const c = lb.getCenter(new THREE.Vector3()).applyMatrix4(node.matrixWorld);
    info.push({ uid: o.uid, node, c, r, faces: null, room: o.group?.gen?.type === 'rooms' ? o.group.id : null });
  }
  const cell = 40, grid = new Map(), key = (x, y) => `${x},${y}`;
  for (const it of info) { const k = key(Math.floor(it.c.x / cell), Math.floor(it.c.y / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(it); }
  const flagged = new Set();
  for (const a of info) {
    const gx = Math.floor(a.c.x / cell), gy = Math.floor(a.c.y / cell), span = Math.ceil((a.r + 30) / cell);
    for (let dx = -span; dx <= span; dx++) for (let dy = -span; dy <= span; dy++) {
      for (const b of grid.get(key(gx + dx, gy + dy)) || []) {
        // (two boxes on the very same spot are an exact copy or the same model twice: that is the exact-copy check)
        if (b.uid <= a.uid || a.c.distanceTo(b.c) > a.r + b.r + 0.01 || a.c.distanceTo(b.c) < 0.001) continue;
        // (the pieces of one construction of the room builder: it lays them apart where their faces would show; where they touch, it is inside a wall)
        if (a.room && a.room === b.room) continue;
        a.faces ||= facesOf(a.node); b.faces ||= facesOf(b.node);
        let hit = false;
        for (const fa of a.faces) { for (const fb of b.faces) if (facesMeet(fa, fb)) { hit = true; break; } if (hit) break; }
        if (hit) { flagged.add(a.uid); flagged.add(b.uid); }
      }
    }
  }
  if (!flagged.size) return [];
  const uids = [...flagged];
  return [{ level: 'warn', uids, text: t('Objetos com faces no mesmo plano de outro objeto: no jogo essas faces piscam.'),
    fix: { label: t('Separar as faces (1 cm)'), run: (keep) => { ed.select(pick(uids, keep)); return separateCoplanar(ed, 0.01) > 0; } } }];
}, { slow: true });

// The material indices a loaded model has (its meshes keep them in userData.slots); null while the model is not loaded
function slotsOf(node) {
  let max = -1;
  node?.traverse(m => { if (m.isMesh && Array.isArray(m.userData.slots) && !m.userData.slotOverlay) for (const s of m.userData.slots) max = Math.max(max, s); });
  return max < 0 ? null : max;
}
registerCheck('material-index', 'both', (ctx) => {
  const ed = ctx.editor;
  if (!ed) return [];
  const bad = new Map();
  for (const o of ctx.project.objects) {
    if (!o.materials?.length) continue;
    const max = slotsOf(ed.nodes.get(o.uid));
    if (max === null) continue;
    const idx = o.materials.filter(m => m.index > max).map(m => m.index);
    if (idx.length) bad.set(o.uid, max);
  }
  if (!bad.size) return [];
  const p = ctx.project, uids = [...bad.keys()];
  return [{ level: 'warn', uids, text: t('Objetos com troca de material num índice que o modelo não tem: a troca não aparece.'),
    fix: { label: t('Tirar essas trocas'), run: (keep) => p.updateItems(t('Tirar trocas de material'), pick(uids, keep), (o) => { o.materials = o.materials.filter(m => m.index <= bad.get(o.uid)); }) } }];
}, { slow: true });

// Items under the ground: a surface right above them and none under their feet, or, however deep they are, a surface above them and
// nothing at all under them (the ground of the map is one layer: under it there is nothing). The whole map: the ground comes from the
// collision of the game's models (world/groundCol.js, ctx.ground), whether that part of the map is loaded or not, and from the
// project's objects (their collision, or the loaded model of an own model). An item whose place is still being read is left for the
// next run. (It looked only 8 m up, so an item deeper than that was not seen)
export const BURIED_UP = 8, BURIED_FEET = 1.6;
export const BURIED_TOP = 700, BURIED_BOTTOM = -300;   // the vertical line goes from above the highest ground (Mount Chiliad, about 530 m) to below the sea floor
// The objects of the project as ground: near(x, y) gives the ones around a place for surfacesAt of world/groundCol.js (null while one of them is being read)
// and rays(x, y, top, bottom) the heights of the own models there, which have no collision in the files of the game
export function projectCols(ctx) {
  const ed = ctx.editor, ground = ctx.ground, p = ctx.project;
  // by 200 m cell: their collision and where they are (the inverse of the placed model)
  const cells = new Map(), meshes = [], ck = (x, y) => Math.floor(x / 200) + ',' + Math.floor(y / 200);
  for (const o of p.objects) {
    const node = ed.nodes.get(o.uid);
    if (!node) continue;
    const col = ground.col(ctx.gd?.models.get(o.model)?.model);
    const k = ck(o.x, o.y);
    if (!cells.has(k)) cells.set(k, []);
    if (col === undefined) { cells.get(k).push({ o, col: null }); continue; }   // being read: the items near it wait for the next run
    node.updateMatrixWorld(true);
    // an own model: the meshes of its loaded model, when it is there (not the labels and effects drawn with it)
    if (!col) { if (ctx.gd?.models.get(o.model)?.source === 'samsp-custom') node.traverse(m => { if (m.isMesh && !m.isSprite && m.visible && !m.userData.noPick && !m.userData.isLabel) meshes.push(m); }); continue; }
    cells.get(k).push({ o, col, inverse: node.matrixWorld.clone().invert() });
  }
  const near = (x, y) => {
    const out = [], cx = Math.floor(x / 200), cy = Math.floor(y / 200);
    for (let gx = cx - 2; gx <= cx + 2; gx++) for (let gy = cy - 2; gy <= cy + 2; gy++) for (const e of cells.get(gx + ',' + gy) || []) {
      if (Math.hypot(e.o.x - x, e.o.y - y) > COL_REACH) continue;
      if (!e.col) return null;
      out.push(e);
    }
    return out;
  };
  const rc = new THREE.Raycaster();
  rc.camera = ed.vp?.camera || null;
  const rays = (x, y, top, bottom) => {
    if (!meshes.length) return [];
    rc.set(new THREE.Vector3(x, y, top), new THREE.Vector3(0, 0, -1));
    rc.far = top - bottom;
    return rc.intersectObjects(meshes, false).map(h => h.point.z);
  };
  return { near, rays };
}

registerCheck('buried', 'both', (ctx) => {
  const ed = ctx.editor, ground = ctx.ground, p = ctx.project;
  if (!ed || !ground) return [];
  const list = [...p.vehicles, ...(p.actors || []), ...p.pickups].filter(o => !o.attach?.to && Number.isFinite(o.z));
  if (!list.length) return [];
  const cols = projectCols(ctx), buried = [];
  for (const o of list) {
    const objs = cols.near(o.x, o.y), top = Math.max(o.z, 0) + BURIED_TOP, bottom = Math.min(o.z, 0) + BURIED_BOTTOM;
    const zs = objs && ground.surfacesAt(o.x, o.y, top, bottom, objs, ground.streamer.hiddenOwn);
    if (!zs) continue;
    zs.push(...cols.rays(o.x, o.y, top, bottom));
    const above = zs.filter(z => z > o.z + 0.3);
    const under = zs.some(z => z >= o.z - BURIED_FEET && z <= o.z + 0.3);
    const below = zs.some(z => z <= o.z + 0.3);
    if (!under && (above.some(z => z <= o.z + BURIED_UP) || (above.length && !below))) buried.push({ uid: o.uid, top: Math.min(...above) });
  }
  if (!buried.length) return [];
  const top = new Map(buried.map(b => [b.uid, b.top]));
  return [{ level: 'warn', uids: buried.map(b => b.uid), text: t('Itens embaixo da superfície: no jogo eles ficam escondidos ou caem.'),
    fix: { label: t('Subir até a superfície'), run: (keep) => p.updateItems(t('Subir até a superfície'), pick([...top.keys()], keep), (o) => {
      const node = ed.nodes.get(o.uid);
      const box = p.kindOf(o.uid) === 'vehicles' && hasModel(node) ? new THREE.Box3().setFromObject(node) : null;
      // (a person stands 1 m above the ground in the game, as the Surface button puts it)
      const lift = box && !box.isEmpty() ? o.z - box.min.z : ['vehicles', 'actors'].includes(p.kindOf(o.uid)) ? 1 : 0.98;
      o.z = Math.round((top.get(o.uid) + Math.max(0.3, lift)) * 10000) / 10000;
    }) } }];
}, { slow: true });

// Objects of a model that nothing touches: the player walks through them. The particles and what is glued to another item are not
// meant to be touched. A model whose collision is still being read waits for the next run.
registerCheck('no-collision', 'both', (ctx) => {
  const { gd, ground, project: p } = ctx, known = new Map(), uids = [], names = new Set();
  if (!ground || !gd) return [];
  const bare = (id) => {
    const def = gd.models.get(id);
    if (!def || particleKind(def.model)) return false;
    if (def.source === 'samsp-custom') return !(modelLibrary.models.find(m => m.id === id)?.col);
    return ground.col(def.model) === null;
  };
  for (const o of p.objects) {
    if (o.attach?.to) continue;
    if (!known.has(o.model)) known.set(o.model, bare(o.model));
    if (known.get(o.model)) { uids.push(o.uid); const d = gd.models.get(o.model); names.add(d.source === 'samsp-custom' ? d.name : d.model); }
  }
  if (!uids.length) return [];
  const list = [...names];
  return [{ level: 'hint', uids, text: list.length > 7 ? t('Objetos sem colisão no jogo, o jogador passa por dentro deles: {0} e mais {1} modelos.', list.slice(0, 6).join(', '), list.length - 6) : t('Objetos sem colisão no jogo, o jogador passa por dentro deles: {0}.', list.join(', ')) }];
}, { slow: true });

// ---------------------------------------------------------------------------  checks the other parts of 4.5.0 asked for

// The map list hides items only in the editor: the export and the test take every item (editor/mapList.js, "editor only")
registerCheck('hidden-items', 'both', (ctx) => {
  const p = ctx.project, L = p.list;
  if (!L?.anyHidden) return [];
  const uids = MAP_KINDS.flatMap(k => (p[k] || []).filter(o => L.isHidden(o.uid, categoryOf(k, o))).map(o => o.uid));
  return uids.length ? [{ level: 'hint', uids, text: t('Itens escondidos na lista do mapa: no jogo eles aparecem do mesmo jeito.') }] : [];
});

// Races (editor/gameScripts.js raceList and racePart, formats/cleoRace.js, ui/singleplayer.js)
const latin1 = (s) => /^[\x00-\xff]*$/.test(String(s));
const raceAt = (pts) => (pts[0] ? { x: pts[0].x, y: pts[0].y, z: pts[0].z } : undefined);
registerCheck('races', 'both', (ctx) => {
  const p = ctx.project, races = p.races || [], out = [];
  if (!races.length) return out;
  const list = races.map(race => ({ race, pts: racePoints(p.checkpoints || [], race) }));
  const few = list.filter(e => e.pts.length < 2), two = list.filter(e => e.race.mode === 'circuit' && e.pts.length === 2);
  const ptsOf = (l) => l.flatMap(e => e.pts.map(c => c.uid));
  // under two points the race is not written; a circuit needs three (with two it runs once, from the first point to the second)
  if (few.length) out.push({ kind: 'few', level: 'warn', uids: ptsOf(few), at: raceAt(few[0].pts), text: t('Corridas com menos de dois pontos: elas ficam fora do jogo.') });
  if (two.length) out.push({ kind: 'two', level: 'hint', uids: ptsOf(two), at: raceAt(two[0].pts), text: t('Circuitos com só dois pontos: no jogo eles correm como ida, sem voltas.') });
  const runs = list.filter(e => e.pts.length >= 2);
  if (ctx.mode === 'mp') {
    // the name goes into the chat only in Latin-1; another one becomes "Corrida" and a number
    const names = runs.filter(e => e.race.name.trim() && !latin1(e.race.name));
    if (names.length) out.push({ kind: 'names', level: 'hint', uids: ptsOf(names), at: raceAt(names[0].pts), text: t('Corridas com letras no nome que o jogo não mostra: no jogo elas aparecem como "Corrida" e um número.') });
  } else {
    // one CLEO script per race, each starting when the player is 3 m from its start (START_R): two starts that near begin together.
    // The start is where the mod puts it (ui/singleplayer.js): on the ground, which takes an air start down to it
    const groundZ = gridGroundZ(p);
    const starts = runs.map(e => ({ e, s: raceGrid({ ...e.race, gridCount: 1, gridCols: 1 }, e.pts, groundZ)[0] })).filter(x => x.s);
    const close = new Set();
    for (let i = 0; i < starts.length; i++) for (let j = i + 1; j < starts.length; j++) {
      const a = starts[i].s, b = starts[j].s;
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 3) { close.add(starts[i].e); close.add(starts[j].e); }
    }
    if (close.size) out.push({ kind: 'starts', level: 'warn', uids: ptsOf([...close]), at: raceAt([...close][0].pts), text: t('Corridas com a largada a menos de 3 m da largada de outra: no jogo as duas começam juntas.') });
    // the mod gives no train nor trailer (giveVehicleOk): the race goes on in the vehicle the player is in
    const car = runs.filter(e => e.race.gridModel && !giveVehicleOk(e.race.gridModel));
    if (car.length) out.push({ kind: 'vehicle', level: 'hint', uids: ptsOf(car), at: raceAt(car[0].pts), text: t('Corridas com um veículo que o mod não dá (trem ou reboque): o jogador corre no veículo em que estiver.') });
  }
  return out;
});

// Entrances and exits of Multiplayer (editor/gameScripts.js doorPart): the player lands in front of the other side, out of the reach of
// its marker (doorLanding), 1 m up; the marker of another door there (same interior and world, within its reach across: the pickup's
// or the checkpoint's size) takes the player again as soon as its callback comes (the Streamer's pickup or checkpoint, plus a
// sphere only for the drivers at the doors with a pickup that let vehicles in; without the Streamer the pickup or the checkpoint of
// the server, and a timer only for the checkpoints and the pickups that let vehicles in). Nothing waits.
registerCheck('doors', 'mp', (ctx) => {
  const doors = (ctx.project.doors || []).filter(doorReady), out = []; // (one with a side still to be set is not exported: door-unset)
  if (!doors.length) return out;
  const sides = doors.flatMap((d, k) => {
    const m = d.mp || {};
    return [{ k, d, at: d.out, inter: m.outInterior | 0, world: m.outWorld | 0 }, { k, d, at: d.in, inter: d.interior | 0, world: m.inWorld | 0 }];
  });
  const chain = new Set();
  sides.forEach((s, i) => {
    const gap = doorLanding(s.d).foot, a = (s.at.rot || 0) * Math.PI / 180, x = s.at.x - gap * Math.sin(a), y = s.at.y + gap * Math.cos(a);
    for (let j = 0; j < sides.length; j++) {
      const o = sides[j];
      if (j === i || o.inter !== s.inter || o.world !== s.world || Math.abs(s.at.z - o.at.z) > 2) continue;
      const cp = o.d.mp?.marker === 'checkpoint', r = cp ? doorCpSize(o.d.mp.cpSize) : DOOR_PICKUP_REACH;
      if (Math.hypot(x - o.at.x, y - o.at.y) < r) { chain.add(s.d); break; }
    }
  });
  if (chain.size) {
    const first = [...chain][0];
    out.push({ kind: 'inside', level: 'warn', uids: [], at: { x: first.out.x, y: first.out.y, z: first.out.z },
      text: t('Entradas em que o jogador chega dentro do marcador de outra, no mesmo interior e mundo ({0}): no jogo ele pode ser levado de novo.', [...chain].map(d => d.name).join(', ')) });
  }
  // a 3D text of a door that is not Latin-1 is written empty
  const empty = doors.filter(d => d.mp?.label && [d.mp.labelOut, d.mp.labelIn].some(s => String(s || '').trim() && !latin1(s)));
  if (empty.length) out.push({ kind: 'label', level: 'warn', uids: [], at: { x: empty[0].out.x, y: empty[0].out.y, z: empty[0].out.z },
    text: t('Entradas com um texto 3D com letras que o jogo não mostra ({0}): o texto sai vazio.', empty.map(d => d.name).join(', ')) });
  return out;
});

// Entrances with a side still to be set (ui/doorDialog.js): they stay in the project but are not exported nor loaded on the test server
registerCheck('door-unset', 'both', (ctx) => {
  const unset = (ctx.project.doors || []).filter(d => !doorReady(d));
  if (!unset.length) return [];
  const d = unset[0], at = doorSideSet(d, 'out') ? d.out : d.in;
  return [{ kind: 'unset', level: 'warn', uids: [], at: at ? { x: at.x, y: at.y, z: at.z } : undefined,
    text: ctx.mode === 'sp' ? t('Entradas com um lado por definir ({0}): elas ficam de fora do mod.', unset.map(x => x.name).join(', '))
      : t('Entradas com um lado por definir ({0}): elas não vão para a exportação nem para o servidor de teste.', unset.map(x => x.name).join(', ')) }];
});

// TextDraws out of the 640 x 448 screen of the game: only the ones no part of which can reach it (text: from x to the right with
// alignment 1, to the left with 3; always down from y. Sprites, model previews and bars: the box from x, y). One that an effect moves
// may come from outside (slide, the two bars of the cinema): it is left out where the effect runs
registerCheck('td-offscreen', 'mp', (ctx) => {
  const W = 640, H = 448, all = ctx.project.textDraws || [];
  const moved = new Set(all.filter(o => tdfxInCode(o, ctx.server) && TDFX_BY_ID[o.fx.type].motion).flatMap(o => [o.uid, o.fx.bottomBarTD]));
  const off = all.filter(o => {
    if (moved.has(o.uid)) return false;
    const x = +o.x, y = +o.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (y >= H) return true;
    const box = o.type === 'progress' ? [+(o.pbWidth ?? 60), +(o.pbHeight ?? 8)] : (o.font === 4 || o.font === 5) ? [+o.textSizeX, +o.textSizeY] : null;
    if (box) return box[0] > 0 && box[1] > 0 && (x >= W || x + box[0] <= 0 || y + box[1] <= 0);
    const align = o.align | 0;
    return (align === 1 && x >= W) || (align === 3 && x <= 0);
  }).map(o => o.uid);
  return off.length ? [{ level: 'warn', uids: off, text: t('TextDraws fora da tela (640 × 448): eles não aparecem.') }] : [];
});
