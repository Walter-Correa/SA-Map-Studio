// SPDX-License-Identifier: MPL-2.0
// What the AI does at once in the editor, as the user does with its buttons: the camera, what is seen, the selection, undoing, photos and videos, versions, projects,
// exporting, testing, sounds, colors, shortcuts and windows. The options of the windows come from the windows themselves (controls.js).
import * as THREE from 'three';
import { $, app } from '../ui/common.js';
import { getLanguage, getLanguages, setLanguage, t } from '../ui/i18n.js';
import { besideEntry, deleteProject, listProjects, mergeWith, openBeside, openProjectFile, renameProject, sameName, saveNow, switchTo, uniqueName } from '../ui/projects.js';
import { showAxis } from '../ui/editTools.js';
import { versionsNow } from '../ui/versions.js';
import { mediaBusy, makePoster, openMedia, recordVideo, takePhoto } from '../ui/media.js';
import { walking, stopWalk, walkNow } from '../ui/walkTest.js';
import { walkFrom, walkHere } from '../ui/testCommon.js';
import { liveAgain, liveBegin, liveBring, liveNow, stopLive } from '../ui/spLive.js';
import { goToMode, modFolder } from '../ui/singleplayer.js';
import { gameTest, lentGame } from '../ui/gameTest.js';
import { following } from '../ui/aiLive.js';
import { playSoundPreview, stopSoundPreview } from '../ui/soundDialog.js';
import { SOUND_CATALOG } from '../world/sounds.js';
import { hslOf, nearColors, parseColorText } from '../ui/colorDialog.js';
import { AppLogger } from '../ui/logger.js';
import { importSet, setShortcut, shortcutList } from '../ui/keymap.js';
import { getOrder, resetOrder, setOrder, toolHere, toolName } from '../ui/topbar.js';
import { importWindow } from '../ui/dialogs.js';
import { exportRaces, racesCode } from '../ui/raceDialog.js';
import { normalizeMedia, Project } from '../editor/project.js';
import { INTERIOR_PLACES, regionOf, WORLD_PLACES } from '../editor/places.js';
import { Land } from './land.js';
import { AiError } from './link.js';
import { cleanPath, FILE_ABOUT, trustFile, userFiles } from './files.js';
import { ACTIONS } from './actions.js';
import { controlsText, hasOption, optionId, plainSet, keepControls, setControls, weathersText } from './controls.js';
import { closeOpened } from './ask.js';
import { ownTest, testOptions, testState } from './playTest.js';
import { endOwnGame, gameSeen, gameTestText, mapNews, openOutOfSight, ownGame, TAKEN } from './gameTest.js';
import { heard, labelIn, OPENERS } from './windows.js';
import { gameMap, leaveOut } from './gameMap.js';
import { draftNow, isSetting, others, seen, shownProjects } from './draft.js';
import { asJson } from './fields.js';
import { buildingsOf, COMMANDS, whereOf } from './commands.js';

const sp = () => app.project.mode === 'sp', D2R = Math.PI / 180;
const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// A window of the editor is not taken from the user while they are in one
function free(name) {
  closeOpened();
  const d = document.querySelector('dialog[open]');
  if (d) throw new AiError(`${name}: the user has a window open in the editor (${$('h2', d)?.textContent.trim() || d.id}). Ask them to close it.`);
  if (mediaBusy()) throw new AiError(`${name}: a photo or a video is being made.`);
}
// The texts of a part of a window, with a space between them
const words = (el) => { const out = []; if (el && !el.hidden) for (const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); w.nextNode();) if (w.currentNode.textContent.trim()) out.push(w.currentNode.textContent.trim()); return out.join(' '); };
// The changes of a proposal are not in the project yet, so that is not what would be saved, exported or tested
const waits = () => (draftNow()?.steps.length ? '\nThe draft is not in it: only what the user accepted.' : '');
const optionsOf = plainSet;

// ---------------------------------------------------------------------------  the camera and what is seen

ACTIONS.go_to = {
  about: 'takes the camera of the user to a place of the map or to items',
  look: true, screen: true,
  args: { at: ['xy', 'the place; without z it is on the ground'], place: ['text', 'or the name of a place, as "Grove Street" or "Los Santos Airport", or of an interior of the game'], items: ['items', 'or the ids of items, or "project" for all of them'], image: ['text', 'or a reference image that keeps a place of the camera'],
    distance: ['number', 'm from there; without it, what fits'], heading: ['number', 'where the camera looks: 0 north, 90 west (without it, as it is)'], pitch: ['number', 'degrees down: 0 level, 30 when it is not said, 89 from above'] },
  run(a) {
    let p, size = 12, name = '';
    if (a.image) {
      const list = seen().refImages, q = fold(a.image), img = list.find(r => r.id === a.image || fold(r.name) === q);
      if (!img?.cam) throw new AiError(`go_to: ${img ? 'this image keeps no place of the camera: the command reference_image, camera "save", keeps one' : `there is no reference image ${JSON.stringify(a.image)}. There are: ${list.map(r => JSON.stringify(r.name)).join(', ') || 'none'}`}.`);
      app.vp.fly.setPose(new THREE.Vector3(img.cam.x, img.cam.y, img.cam.z), img.cam.yaw, img.cam.pitch);
      app.streamer.invalidate();
      app.vp.requestRender();
      return `The camera is where the image ${JSON.stringify(img.name)} was fitted.`;
    }
    if (a.items) {
      const all = seen(), ids = uidsOf(a.items, all, 'go_to'), box = new THREE.Box3(), list = [all, ...others(all).map(e => e.project)].flatMap(everything).filter(o => ids.has(o.uid) || ids.has(o.route));
      for (const o of list) {
        const n = app.editor.nodes.get(o.uid), b = n ? new THREE.Box3().setFromObject(n) : null;
        if (b && !b.isEmpty()) box.union(b); else for (const q of o.points?.length ? o.points : [o]) if (Number.isFinite(q.x) && Number.isFinite(q.y)) box.expandByPoint(new THREE.Vector3(q.x, q.y, q.z ?? o.z ?? 0));
      }
      if (box.isEmpty()) throw new AiError('go_to: none of these items has a place on the map.');
      p = box.getCenter(new THREE.Vector3()); size = Math.max(4, box.getSize(new THREE.Vector3()).length());
    } else if (a.place) {
      const q = fold(a.place), all = [...WORLD_PLACES, ...INTERIOR_PLACES], found = all.find(x => fold(x.name) === q) || all.find(x => fold(`${x.name} ${x.area}`).includes(q));
      if (!found) throw new AiError(`go_to: no place of the list has this name. Some: ${WORLD_PLACES.filter((x, i) => i % 9 === 0).map(x => x.name).join('; ')}. Interiors: ${INTERIOR_PLACES.filter((x, i) => i % 9 === 0).map(x => x.name).join('; ')}. Or give at.`);
      const inside = INTERIOR_PLACES.includes(found);
      p = new THREE.Vector3(found.x, found.y, found.z); size = inside ? 5 : 40; name = found.name;
      if (inside && a.pitch === undefined) a.pitch = 10;
    } else {
      const w = whereOf(a, 'go_to');
      p = new THREE.Vector3(w.x, w.y, w.z ?? app.editor.surfaceZAt?.(w.x, w.y, 1200) ?? 20);
    }
    const fly = app.vp.fly, cam = app.vp.camera, d = Math.max(1, a.distance ?? size / (2 * Math.tan(cam.fov * D2R / 2)) * 1.2), pitch = Math.max(-89, Math.min(89, a.pitch ?? 30)) * D2R;
    const yaw = a.heading === undefined ? fly.yaw : (a.heading + 90) * D2R;
    const eye = new THREE.Vector3(p.x - Math.cos(yaw) * Math.cos(pitch) * d, p.y - Math.sin(yaw) * Math.cos(pitch) * d, p.z + Math.sin(pitch) * d);
    fly.setPose(eye, yaw, -pitch);
    app.streamer.invalidate();
    app.vp.requestRender();
    const r = regionOf(p.x, p.y, p.z);
    return `The camera looks at ${[p.x, p.y, p.z].map(v => v.toFixed(1)).join(', ')}${name || r?.name || typeof r === 'string' ? ` (${name || r.name || r})` : ''}, from ${d.toFixed(0)} m.`;
  },
};
const everything = (p) => ['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints', 'mapIcons', 'spawns', 'races', 'areas', 'waters', 'gangZones', 'removed'].flatMap(k => p[k] || []);

ACTIONS.view = {
  about: 'the View menu: the weather and the hour of the map in the editor (set { "weather": "rain", "time": "22:00" }), the cinematic movement of the camera (camCinema), its speed, how far one sees, collision, layers, shadows... Without set, lists all of them. '
    + 'What the user asks about the weather or the hour is here, unless they say it is for the game: then set_world (Singleplayer) or an area with the actions weather and time',
  look: true, screen: true,
  args: { set: ['any', 'the options to change: { option: value }, by the names the list tells ("viewWeather", or only "weather")'],
    follow: ['yes', 'true: the camera goes to each thing you make; false: it stays with the user (the same as the two buttons of the panel of the AI)'] },
  more: async () => weathersText(),
  async run(a) {
    const pop = $('#popView'), set = optionsOf(a.set, 'view'), out = [];
    if (typeof a.follow === 'boolean') { app.emit('ai-camera', a.follow); out.push(a.follow ? 'the camera follows what you make' : 'the camera stays with the user'); }
    if (!Object.keys(set).length) return out[0] || controlsText(pop) + `\nThe camera ${following() ? 'follows what you make' : 'stays with the user'} (follow).`;
    const told = await heard(async () => { setControls(pop, set, 'view'); });
    return [...out, Object.entries(set).map(([k, v]) => `${k} = ${v}`).join(', '), told].filter(Boolean).join('\n');
  },
};

ACTIONS.editing = {
  about: 'how the user edits by hand: the snap to the grid (snapOn, and snapMove and snapRot, its steps), following the ground (snapGround, snapTilt), joining pieces (snapMagnetic) and roads (snapRoads), the axes of the arrows (gizmoSpace: world or local), the point things turn around (pivotMode), and the tool in the hand. Without anything, lists them. Nothing of the project changes',
  look: true, screen: true,
  args: { set: ['any', 'the options to change: { option: value }'], tool: ['move|rotate|texture', 'what the arrows of the selection do'] },
  run(a) {
    const roots = [$('#popSnap'), $('#popAxis')], set = optionsOf(a.set, 'editing'), out = [];
    showAxis();
    for (const [k, v] of Object.entries(set)) {
      const root = roots.find(r => hasOption(r, k));
      if (!root) throw new AiError(`editing: there is no option ${JSON.stringify(k)} now. Use it without set, to see them.`);
      setControls(root, { [k]: v }, 'editing');
      out.push(`${k} = ${v}`);
    }
    if (a.tool) { $(`.topbar [data-mode="${{ move: 'translate', rotate: 'rotate', texture: 'texture' }[a.tool]}"]`).click(); out.push(`tool: ${a.tool}`); }
    if (out.length) return out.join(', ') + (app.editor.clickHook ? '. The user picks the point with a click on the map now; Esc gives it up' : '');
    const mode = document.querySelector('.topbar [data-mode][aria-pressed="true"], .topbar [data-mode].active')?.dataset.mode;
    return `${mode ? `tool: ${{ translate: 'move' }[mode] || mode}\n` : ''}${roots.map(controlsText).join('\n')}`;
  },
};

// The ids of the items an AI names, in this project: a word of the type items, ids, a name it gave with "as", a group, a name
export function uidsOf(v, p, where) {
  const all = [p, ...others(p).map(e => e.project)].flatMap(everything), d = draftNow(), out = new Set();
  if (v === 'project' || v === 'all') return new Set(everything(p).map(o => o.uid));
  if (v === 'selected') return new Set(app.editor.selection);
  if (v === 'draft') return new Set(d ? [...d.rows().values()].filter(r => r.after.data && !isSetting(r.uid)).map(r => r.uid) : []);
  for (const k of [].concat(asJson(v, where))) {
    if (typeof k !== 'string') throw new AiError(`${where}: items are ids, the name of a group ("Benches"), or "selected".`);
    for (const u of d?.names.get(k) || []) out.add(u);
    for (const o of all) if (o.uid === k || (o.name && o.name === k) || o.group?.id === k || (o.group?.name && o.group.name === k)) out.add(o.uid);
  }
  return out;
}

ACTIONS.select = {
  about: 'selects items in the editor, so that the user sees them in the right panel and moves them by hand',
  look: true, screen: true,
  args: { items: ['items', 'the items of the project; "none" for nothing'], buildings: ['list', 'or buildings of the map of the game: [{ "model": 1226, "at": [x, y, z] }, ...], as query_map buildings gives them'] },
  async run(a, job) {
    if ((a.items === undefined) === (a.buildings === undefined)) throw new AiError('select: say items or buildings.');
    if (a.buildings) {
      const land = Land.of(app.project), insts = await buildingsOf({ land, p: app.project, job }, { buildings: a.buildings }, 'select');
      app.editor.selectWorld(insts);
      return `${insts.length} buildings of the map selected.`;
    }
    const none = a.items === 'none', ids = none ? new Set() : uidsOf(a.items, app.project, 'select'), out = [...ids].filter(u => shownProjects().some(e => !e.readonly && e.project.find(u)));
    if (!none && !out.length) throw new AiError('select: none of these items is in a project the user may change. What is in the draft can be selected only after the user accepts it.');
    app.editor.select(out);
    return `${out.length} selected.`;
  },
};

// The project of the last step that can be undone or redone, as Ctrl+Z finds it (app.js)
function lastOf(redo) {
  const at = (p) => { const o = (redo ? p.redoStack : p.undoStack).at(-1); return o ? (redo && o._redoSeq) || o._seq || 0 : -1; };
  return shownProjects().filter(e => !e.readonly && at(e.project) >= 0).map(e => e.project).sort((p, q) => at(q) - at(p))[0] || null;
}
ACTIONS.undo_project = {
  about: 'undoes the last steps of the project (and of the ones beside it that the user may change), or does them again, as Ctrl+Z (what is only in the draft: the tool undo)',
  args: { steps: ['whole', '1 when it is not said'], redo: ['yes', 'does them again'] },
  ask: (a) => (a.redo ? t('A IA quer refazer os últimos passos do projeto: {0}.', a.steps || 1) : t('A IA quer desfazer os últimos passos do projeto: {0}.', a.steps || 1)),
  run(a) {
    const names = [];
    for (let i = 0; i < Math.min(50, a.steps || 1); i++) { const p = lastOf(a.redo), l = p && (a.redo ? p.redo() : p.undo()); if (!l) break; names.push((l === true ? 'one step' : l) + (p === app.project ? '' : ` (in ${JSON.stringify(p.name)})`)); }
    return names.length ? `${a.redo ? 'Done again' : 'Undone'}: ${names.join('; ')}.` : 'There was nothing.';
  },
};

// ---------------------------------------------------------------------------  photos, posters and videos

ACTIONS.photo_video = {
  look: (a) => !a.go && !a.set && !a.size, screen: true,
  about: 'the window Photo and video: a photo of what the camera sees, a poster of the map from above, or a video (around the selection, along a path of the camera). The file goes to the downloads of the user. ' +
    'Without go, tells the options of that kind',
  args: { kind: ['photo|poster|video!', ''], size: ['whole', 'photo: 1 to 4 times the screen; it stays'], set: ['any', 'the options to change: { option: value }'], go: ['yes', 'makes it'] },
  ask: (a) => (a.go ? { photo: t('A IA quer salvar uma foto do mapa.'), poster: t('A IA quer salvar um pôster do mapa.'), video: t('A IA quer gravar um vídeo do mapa.') }[a.kind] : ''),
  async run(a, job) {
    free('photo_video');
    const dlg = $('#dlgMedia'), set = optionsOf(a.set, 'photo_video');
    openMedia(a.kind);
    try {
      if (a.size) { const b = $(`#mediaScale [data-scale="${a.size}"]`); if (!b) throw new AiError('photo_video: size is 1, 2, 3 or 4.'); b.click(); }
      setControls(dlg, set, 'photo_video');
      if (!a.go) { await wait(150); return controlsText(dlg); }
    } finally { dlg.close(); }
    job.say(t('fazendo a foto ou o vídeo'));
    const made = heard(a.kind === 'photo' ? takePhoto : a.kind === 'poster' ? makePoster : recordVideo);
    const told = await Promise.race([made, wait(25000).then(() => null)]);
    job.check();
    return told === null ? 'It is being made; the bar over the map shows how far it is, and the editor tells the user when the file is saved.' : told || 'Nothing was made.';
  },
};

COMMANDS.video_path = {
  about: 'a path of the camera for the videos of the map (the window Photo and video, mode "path"): makes it, changes the one with this name, or takes it away',
  args: { name: ['text!', ''], points: ['list', 'in order, 2 to 200 of { at: [x, y, z] of the camera, look: [x, y, z] where it looks, seconds: from the point before (4) }'], delete: ['yes', ''] },
  run(c, a) {
    const paths = c.p.media.paths, i = paths.findIndex(p => p.name === a.name);
    if (a.delete) { if (i < 0) throw new AiError(`video_path: there is no path "${a.name}". ${paths.length ? 'They are: ' + paths.map(p => p.name).join(', ') : ''}`); c.p.media = normalizeMedia({ paths: paths.filter((_, k) => k !== i) }); c.note(`path "${a.name}" taken away`); return []; }
    if (!(a.points?.length >= 2 && a.points.length <= 200)) throw new AiError('video_path: points has 2 to 200 points.');
    const at = (v, k, what) => { if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw new AiError(`video_path: point ${k + 1}: ${what} is [x, y, z].`); return { x: v[0], y: v[1], z: v[2] }; };
    const keys = a.points.map((p, k) => ({ pos: at(p.at, k, 'at'), look: at(p.look, k, 'look'), time: k ? Math.round(Math.max(0.1, Math.min(600, p.seconds ?? 4)) * 1000) : 0 }));
    const path = { ...(paths[i] || {}), name: a.name, keys };
    c.p.media = normalizeMedia({ paths: i < 0 ? [...paths, path] : paths.map((p, k) => (k === i ? path : p)) });
    c.note(`path "${a.name}": ${keys.length} points, ${(keys.reduce((n, k) => n + k.time, 0) / 1000).toFixed(1)} s; after the user accepts it, photo_video makes the video with set { mediaMode: "path", mediaPath: "own:${(i < 0 ? c.p.media.paths.at(-1) : c.p.media.paths[i]).id}" }`);
    return [];
  },
};

// ---------------------------------------------------------------------------  versions and projects

const versionOf = async (a) => {
  const { versions } = await versionsNow.list(), v = versions.find(x => x.id === a.id || x.note === a.id);
  if (!v) throw new AiError(`versions: there is no version ${JSON.stringify(a.id ?? '')}. ${versions.length ? 'They are: ' + versions.slice(0, 30).map(x => x.id).join(', ') : 'There is none'}.`);
  return v;
};
// Opening another project (or another mode) waits for the answer to the proposal, and for the user to leave the window they are in
function openOther(a, name) {
  if (a.do !== 'open' && a.do !== 'mode') return '';
  free(name);
  if (draftNow()?.steps.length) throw new AiError(`${name}: there is a draft in this project. The user accepts or refuses it first.`);
  return '';
}
ACTIONS.versions = {
  about: 'the versions of the project (restore points): list, keep one with a name, compare one with now, restore it or some of its items, open it as another project, name, delete, automatic on or off',
  args: { do: ['list|keep|compare|restore|open|name|delete|delete_all|automatic!', ''], id: ['text', 'the version, as the list tells it'], name: ['text', 'for keep and name'], items: ['items', 'restore: only these ids'], on: ['yes', 'automatic'] },
  look: (a) => a.do === 'list' || a.do === 'compare',
  ask: async (a) => (a.do === 'delete_all' ? t('A IA quer mandar todas as versões deste projeto para a Lixeira.') : a.do === 'automatic' && a.on === false ? t('A IA quer desligar as versões automáticas do projeto.') : openOther(a, 'versions') || ['restore', 'open', 'delete'].includes(a.do) && await versionOf(a) && { restore: t('A IA quer voltar o projeto a uma versão guardada. Desfazer (Ctrl+Z) traz as mudanças de novo.'), open: t('A IA quer abrir uma versão como outro projeto. O de agora é salvo e fechado.'),
    delete: t('A IA quer mandar uma versão do projeto para a Lixeira.') }[a.do] || ''),
  async run(a) {
    const said = (r) => { if (!r?.ok) throw new AiError('versions: the editor could not do it.'); return 'Done.'; };
    if (a.do === 'list') {
      const { versions, auto } = await versionsNow.list();
      return `${versions.length} versions; the automatic ones are ${auto ? 'on' : 'off'}.\n` + versions.slice(0, 60).map(v => `${v.id}: ${new Date(v.at * 1000).toLocaleString()}${v.note ? ` "${v.note}"` : ''}, ${v.items} items`).join('\n');
    }
    if (a.do === 'keep') { if (!a.name) throw new AiError('versions: keep takes a name.'); return await heard(() => versionsNow.keep(a.name)); }
    if (a.do === 'automatic') return said(await versionsNow.change({ action: 'auto', on: a.on !== false }));
    if (a.do === 'delete_all') return said(await versionsNow.change({ action: 'deleteAll' }));
    const v = await versionOf(a);
    if (a.do === 'name' && a.name === undefined) throw new AiError('versions: name takes name ("": without one, and the editor may delete it by itself later, as the automatic ones).');
    if (a.do === 'name') return said(await versionsNow.change({ action: 'note', id: v.id, note: String(a.name || '').trim() }));
    if (a.do === 'delete') return said(await versionsNow.change({ action: 'delete', id: v.id }));
    if (a.do === 'open') return heard(() => versionsNow.asProject(v));
    const p = app.project, got = await versionsNow.read(v.id, () => p === app.project);
    if (!got) throw new AiError('versions: another project was opened.');
    const word = { add: 'new since then', del: 'gone since then', chg: 'changed' };
    if (a.do === 'compare') return got.rows.length ? `${got.rows.length} differences:\n` + got.rows.slice(0, 150).map(r => `${r.row.uid} ${word[r.type]}: ${r.text}`).join('\n') : 'Nothing changed since then.';
    const only = a.items && new Set([].concat(a.items)), list = got.rows.map(r => r.row), pick = only ? list.filter(r => only.has(r.uid)) : list;
    if (!pick.length) return 'There is nothing to restore: it is as in that version.';
    return heard(() => versionsNow.back(got.then, pick, list, v));
  },
};

const named = async (a) => {
  const { projects } = await listProjects(), p = projects.find(x => sameName(x.name, a.name));
  if (!p) throw new AiError(`projects: there is no project ${JSON.stringify(a.name ?? '')} in this mode. The list tells them.`);
  return p.name;
};
ACTIONS.projects = {
  look: (a) => a.do === 'list',
  about: 'the projects of this mode: list, open another, make a new one, rename the open one, save, show another beside this one on the map (you see it and build around it; with editable, the user may change it, and so may you: run_commands with project; close_beside takes it off), merge another into this one, delete; "mode" goes to the other mode of the game (Multiplayer or Singleplayer), which has its own projects',
  args: { do: ['list|open|new|rename|save|beside|close_beside|merge|delete|mode!', ''], mode: ['mp|sp', 'with do "mode": where to'], name: ['text', 'the project, or the new name'], file: ['text', `open: a project in a .json file of the user, instead of name. ${FILE_ABOUT.replace('tower.glb', 'city.json')}`], editable: ['yes', 'beside: the user, and you, may change it too (false: it is only seen). For one that is beside already it changes only this'] },
  async ask(a) {
    if (['open', 'new', 'rename', 'beside', 'merge', 'delete'].includes(a.do)) free('projects');
    if (a.file && a.do !== 'open') throw new AiError('projects: file goes with open.');
    if (a.do === 'mode') {
      if (!a.mode) throw new AiError('projects: mode takes mode: "mp" or "sp".');
      if (a.mode === (sp() ? 'sp' : 'mp')) throw new AiError(`projects: the editor is in the ${sp() ? 'Singleplayer' : 'Multiplayer'} already.`);
      openOther(a, 'projects');
      return a.mode === 'sp' ? t('A IA quer passar o editor para o Singleplayer. O projeto de agora é salvo e fechado.') : t('A IA quer passar o editor para o Multiplayer. O projeto de agora é salvo e fechado.');
    }
    if (!['list', 'save'].includes(a.do) && !a.name?.trim() && !a.file) throw new AiError(`projects: ${a.do} takes a name.`);
    if (['open', 'new', 'rename'].includes(a.do) && draftNow()?.steps.length) throw new AiError('projects: there is a draft in this project. The user accepts or refuses it first.');
    if (a.file) return t('A IA quer abrir este arquivo como um projeto novo: {0}. O projeto de agora é salvo e fechado.', cleanPath(a.file));
    if (['open', 'beside', 'merge', 'delete', 'close_beside'].includes(a.do)) a.name = await named(a);
    if (['merge', 'delete', 'close_beside', ...(a.editable ? [] : ['beside'])].includes(a.do) && draftNow()?.steps.length && sameName(draftNow().live.name, a.name)) throw new AiError(`projects: your draft is of the project ${JSON.stringify(a.name)}. The user accepts or refuses it first, or you discard it.`);
    if (['open', 'beside', 'merge'].includes(a.do) && sameName(a.name, app.project.name)) throw new AiError('projects: this is the project that is open.');
    if (a.do === 'beside' && besideEntry(a.name)) return '';                          // (it is on the map already: only if the user may change it is new)
    return { open: t('A IA quer abrir o projeto "{0}". O de agora é salvo e fechado.', a.name), new: t('A IA quer criar o projeto "{0}" e abrir. O de agora é salvo e fechado.', a.name), rename: t('A IA quer mudar o nome deste projeto para "{0}".', a.name),
    beside: t('A IA quer mostrar o projeto "{0}" junto com este no mapa.', a.name), merge: t('A IA quer juntar tudo do projeto "{0}" neste.', a.name), delete: t('A IA quer apagar o projeto "{0}". Isso não pode ser desfeito.', a.name) }[a.do] || '';
  },
  async run(a, job) {
    if (a.do === 'list') {
      const { projects, folder } = await listProjects(), c = (p) => Object.entries(p.counts || {}).filter(x => x[1]).map(([k, n]) => `${n} ${k}`).join(', ');
      return `In ${folder}:\n` + projects.map(p => `${p.name}${sameName(p.name, app.project.name) ? ' (open)' : besideEntry(p.name) ? ' (beside this one)' : ''}: ${new Date(p.modified * 1000).toLocaleString()}; ${c(p) || 'empty'}`).join('\n');
    }
    if (a.do === 'save') return (await saveNow({ ask: true })).every(x => x !== false) ? 'Saved.' + waits() : 'ERROR: it was not saved.';
    if (a.do === 'mode') return await goToMode(a.mode) ? `The editor opens again in the ${a.mode === 'sp' ? 'Singleplayer' : 'Multiplayer'}, with the last project of that mode. Call editor_status in some seconds: it answers when the editor is ready.` : 'ERROR: the project could not be saved, and the editor stays as it is.';
    if (a.do === 'new') { const p = await switchTo(new Project(await uniqueName(a.name.trim()))); return `"${p.name}" is open, and empty.`; }
    if (a.do === 'rename') return heard(() => renameProject(a.name));
    const name = a.name;
    if (a.file) {
      trustFile(a.file);
      const [f] = await userFiles('projects', [{ path: a.file, kind: 'project' }], job), p = await openProjectFile(f).catch(err => { throw new AiError(`projects: ${f.name} could not be opened: ${err.message}`); });
      return `"${p.name}" is open.`;
    }
    if (a.do === 'open') {
      const beside = others(app.project).map(e => e.project.name).filter(n => !sameName(n, name));
      await switchTo(name);
      return `"${name}" is open.${beside.length ? ` What was beside the other project left the map (${beside.map(n => JSON.stringify(n)).join(', ')}): beside shows it again.` : ''}`;
    }
    if (a.do === 'beside') return heard(() => openBeside(name, !a.editable));
    if (a.do === 'close_beside') { const e = besideEntry(name); if (!e) throw new AiError('projects: it is not beside this one.'); app.editor.removeExtraProject(e.project.name); return 'Done.'; }
    if (a.do === 'merge') return heard(() => mergeWith(name));
    await deleteProject(name);
    return `"${name}" was deleted.`;
  },
};

ACTIONS.import_map = {
  look: (a) => a.do === 'read', screen: true,
  about: 'the window Import: a map of any size in a file of the user, straight into the project, in one step the user can undo (it is no proposal). It brings all the file has: the entrances, the cameras and the own models too. ' +
    'read: only tells what the file has. add: with what the project has; replace: in place of what it has; new: in a new project. A small map, or a piece of code: run_commands import_code, which goes into your draft',
  args: { do: ['read|add|replace|new!', ''], file: ['text!', `.pwn, .inc, .txt, .map, .ipl, .json, .db (Texture Studio), .zip. ${FILE_ABOUT.replace('tower.glb', 'city.map')}`] },
  ask(a) {
    free('import_map');
    if (a.do !== 'read' && draftNow()?.steps.length) throw new AiError('import_map: there is a draft. The user accepts or refuses it first.');
    const file = cleanPath(a.file);
    return { add: t('A IA quer juntar neste projeto o mapa do arquivo {0}.', file), replace: t('A IA quer trocar tudo o que há neste projeto pelo mapa do arquivo {0}. O Ctrl+Z traz de volta.', file), new: t('A IA quer abrir este arquivo como um projeto novo: {0}. O projeto de agora é salvo e fechado.', file) }[a.do] || '';
  },
  async run(a, job) {
    if (a.do !== 'read') trustFile(a.file);
    const [f] = await userFiles('import_map', [{ path: a.file, kind: 'map' }], job), n = app.project.version;
    let r = null;
    const told = await heard(async () => { r = await importWindow.read(f, a.do === 'read' ? '' : a.do); }), said = r.said.replace(/\s+/g, ' ').slice(0, 1500);
    if (!r.ok) throw new AiError(`import_map: ${said || told || 'the editor found no map in this file.'}`);
    return a.do === 'read' ? said : `${said}\n${a.do === 'new' ? `"${app.project.name}" is open, with it.` : app.project.version === n ? 'Nothing changed.' : 'It is in the project.'}${told ? '\n' + told : ''}`;
  },
};

// ---------------------------------------------------------------------------  exporting and testing

// Opens a window with its button, changes options, does something in it and closes it
async function inWindow(name, btn, dlg, set, fn) {
  free(name);
  await $(btn).onclick();
  const d = $(dlg);
  try { setControls(d, set, name); return await fn(d); } finally { if (d.open) d.close(); }
}
// Clicks a button and waits until it can be clicked again (the windows turn it off while they work)
async function press(b, job, most = 120000) {
  b.click();
  for (let i = 0; i < 6; i++) await wait(50);
  for (const end = performance.now() + most; b.disabled && performance.now() < end;) { job.check(); await wait(200); }
}

ACTIONS.export_map = {
  look: (a) => (a.do === 'options' || a.do === 'code') && !a.set, screen: true,
  only: 'mp',
  about: 'the window Export: the code of the map for the server (Pawn with the Streamer or without it, gamemode, filterscript, include or only the lines) and other formats (IPL, .map of the MTA, .db of the Texture Studio). ' +
    'do "options" lists the options, "code" tells the code, "compile" compiles it with the compiler of the test server and tells the errors and warnings, "save" puts the file in the exports folder',
  args: { do: ['options|code|compile|save!', ''], set: ['any', 'the options to change: { option: value }; they stay changed'], from: ['whole', 'code: the first line to tell (1)'], lines: ['whole', 'code: how many (200, up to 1000)'],
    races: ['filterscript|include', 'code, save: the script of all the races alone, with the menu /race, in place of the map'] },
  ask: (a) => (a.do === 'save' ? t('A IA quer salvar o arquivo do mapa na pasta de exportação.') : ''),
  async run(a, job) {
    if (a.races) {
      if (!['code', 'save'].includes(a.do)) throw new AiError('export_map: races goes with code or save.');
      const kind = a.races === 'include' ? 'inc' : 'fs';
      if (a.do === 'save') return await heard(() => exportRaces(kind, 'save')) + waits();
      const code = await racesCode(kind), all = code.split('\n'), from = Math.max(1, a.from || 1), n = Math.min(1000, Math.max(1, a.lines || 200));
      if (!code) throw new AiError('export_map: no race has 2 points yet.');
      return `Lines ${from} to ${Math.min(all.length, from + n - 1)} of ${all.length}:\n` + all.slice(from - 1, from - 1 + n).join('\n') + waits();
    }
    return inWindow('export_map', '#btnExport', '#dlgExport', optionsOf(a.set, 'export_map'), async (d) => {
      if (a.do === 'options') return controlsText(d).split('\n').filter(l => !l.startsWith('exportText')).join('\n');
      const notes = ['#exportStats', '#exportLoss', '#exportNote'].map(q => words($(q))).filter(Boolean).join('\n');
      if (a.do === 'save') return [await heard(async () => { await $('#exSave').onclick(); }), notes, $('input[name="exFormat"]:checked')?.value === 'pwn' && !words($('#exportLoss')) ? 'All of the project is in the file, also what these numbers do not count (people, texts, pickups, checkpoints, gang zones, TextDraws, areas).' : ''].filter(Boolean).join('\n') + waits();
      if (a.do === 'compile') {
        const b = $('#exCompile');
        if (b.hidden) throw new AiError('export_map: only the Pawn code is compiled. Choose that format first (options).');
        const told = await heard(() => press(b, job)), box = $('#exportMsgs');
        return [told, box && !box.hidden ? [...box.children].slice(0, 60).map(l => l.innerText.replace(/\s+/g, ' ').trim()).join('\n') : ''].filter(Boolean).join('\n') || 'It was not compiled.';
      }
      job.check();
      const all = $('#exportText').value.split('\n'), from = Math.max(1, a.from || 1), n = Math.min(1000, Math.max(1, a.lines || 200));
      return `${notes}\nLines ${from} to ${Math.min(all.length, from + n - 1)} of ${all.length}:\n` + all.slice(from - 1, from - 1 + n).join('\n') + waits();
    });
  },
};

ACTIONS.make_mod = {
  look: (a) => a.do === 'status', screen: true,
  only: 'sp',
  about: 'the window Export of the Singleplayer: the mod of this map for the Modloader. "status" tells how it is, "build" makes its files, "zip" makes one file to share, "install" puts it in the game, "uninstall" takes it off',
  args: { do: ['status|build|zip|install|uninstall!', ''] },
  ask: (a) => ({ build: t('A IA quer gerar o mod deste mapa.'), zip: t('A IA quer gerar o ZIP do mod deste mapa.'), install: t('A IA quer instalar o mod deste mapa no jogo.'), uninstall: t('A IA quer desinstalar do jogo o mod deste mapa.') }[a.do] || ''),
  run(a, job) {
    return inWindow('make_mod', '#btnExport', '#dlgSp', {}, async () => {
      const box = $('#spStatus'), text = () => box.textContent.trim();
      const counts = () => `In it: ${[...$('#spStats').children].map(words).join('; ')}`;
      if (a.do === 'status') return `${text() || 'It was not made yet.'}\n${counts()}`;
      if (a.do === 'uninstall') {
        const b = [...document.querySelectorAll('#spMods [data-sp-un]')].find(x => app.project.installedAs && x.dataset.spUn === modFolder(app.project.installedAs));
        if (!b) throw new AiError('make_mod: the mod of this project is not in the game.');
        const told = await heard(async () => { b.click(); do { job.check(); await wait(150); } while ($('#spBuild').disabled); });       // (the question and the work: the window turns this button off meanwhile)
        return [told, app.project.installedAs ? `It is still in the game. ${text()}`.trim() : ''].filter(Boolean).join('\n');
      }
      job.say(t('gerando o mod'));
      const told = await heard(() => press($({ build: '#spBuild', zip: '#spZip', install: '#spInstall' }[a.do]), job).then(async () => { for (let i = 0; i < 600 && $('#spBuild').disabled; i++) { job.check(); await wait(200); } }));
      // (the scripts first: what happens in the game is in them, and the models are many)
      const files = [...$('#spFiles').children].map(l => l.textContent), models = files.filter(l => /\.(dff|txd|col)\b/i.test(l)), others = files.filter(l => !models.includes(l));
      return [told, text(), counts(), ...others.slice(0, 30), models.length ? `and ${models.length} files of models and textures` : ''].filter(Boolean).join('\n') + waits();
    });
  },
};

const serverNow = async () => (await fetch('/api/test/info')).json();
// How the test in the game goes
async function gameState() {
  return [await gameNow(), gameTest() && await gameSeen(), gameTest() && mapNews()].filter(Boolean).join('\n');
}
async function gameNow() {
  if (sp()) {
    const g = liveNow();
    if (!g) return 'No game opened by the test is open.';
    return [`The game: ${g.text}.`, !gameTest() && g.playing && g.pos && `The player is at ${g.pos.slice(0, 3).map(v => Math.round(v * 10) / 10).join(', ')}.`, !gameTest() && g.need.length && `Only seen when the game is opened again ("again"): ${g.need.join(', ')}.`, g.failed && `${g.failed} models did not open in the game.`].filter(Boolean).join('\n');
  }
  const i = await serverNow();
  // (what the open.mp says of its own parts as it starts is left out)
  const log = String(i.log || '').split('\n').filter(l => !/^\s*(Loading component |Successfully loaded component |Loaded \d+ component)/.test(l)).join('\n').trim().slice(-1500);
  return [i.running ? `The test server runs at 127.0.0.1:${i.port}.` : 'The test server is not running.', log && `The end of its log:\n${log}`].filter(Boolean).join('\n');
}

// What the game of the AI opens without (without: of test_map)
function less(a) {
  leaveOut([]);
  if (a.without === undefined) return;
  const uids = uidsOf(a.without, gameMap(), 'test_map');
  if (!uids.size) throw new AiError('test_map: without names nothing of the map.');
  leaveOut(uids);
}
ACTIONS.test_map = {
  about: 'tests the map. "editor": the test in the editor begins (at: where; without it, where the camera looks), for the user to walk on it, or for you to play it with play_test; "game": opens the GTA with it (Multiplayer: in a test server of their computer); '
    + 'with behind, the game opens out of sight for you to test it, without sound, and the user goes on using the computer: only when they ask you to test in the game yourself; your draft is in it, without the user having to accept it; without behind, the game is for them to play. A game of your test that the user took over comes back to you with the same "game" and behind, as it is. '
    + '"options": lists the options of the test in the game; "status": how the test goes, in the editor and in the game; "bring" (Singleplayer): the player of the open game comes to where the camera of the editor looks; '
    + '"again": opens the game again, with what changed (Singleplayer: in the same place); "stop": ends the test',
  test: true, look: (a) => a.do === 'status' || (a.do === 'options' && !a.set) || (a.do === 'game' && !!a.behind) || (!!gameTestText() && ['again', 'bring', 'stop'].includes(a.do)) || (a.do === 'again' && !sp() && !!lentGame()),
  args: { do: ['editor|game|options|status|bring|again|stop!', ''], at: ['xy', 'editor: where it begins'], heading: ['number', 'editor: where they look: 0 north, 90 west'], set: ['any', 'game: the options to change: { option: value }'], behind: ['yes', 'game: you test it, out of sight of the user, who allows it once for the whole test'], without: ['items', 'game, with behind: items to leave out of this opening, to find by halves what closes the game'],
    samp: ['text', 'game, with behind, in the Multiplayer: the SA-MP version, only when they ask for one (0.3.7-R1). Without it the editor takes the newest one that shows the whole map: a 0.3.DL when the project has models of its own, a 0.3.7 when it has none; "auto" goes back to that'],
    mine: ['yes', 'stop: the user began the test in the editor and asked you to end it'] },
  async ask(a) {
    if (a.do === 'editor') return walking() ? '' : t('A IA quer começar o Testar no editor.');
    if (gameTestText() && a.do !== 'game') return '';                                  // (a test out of sight: allowed when it began)
    if (a.do === 'game' && a.behind || a.do === 'again' && !sp() && lentGame()) return '';                                       // (asked with what it is: ai/gameTest.js)
    if (a.do === 'game' || a.do === 'again') return t('A IA quer abrir o jogo com este mapa.');
    if (a.do !== 'stop' || walking()) return '';
    return sp() ? (liveNow() ? t('A IA quer fechar o jogo do teste.') : '') : (await serverNow()).running ? t('A IA quer parar o servidor de teste.') : '';
  },
  async run(a, job) {
    if (a.do === 'stop') {
      if (walking()) {
        if (!a.mine && !ownTest(walkNow(), job)) throw new AiError('test_map: the user began this test and is playing it. End it only if they asked you to, with mine: true.');
        stopWalk();
        return 'The test in the editor ended.';
      }
      if (gameTestText()) { if (!ownGame(job)) throw new AiError('test_map: that game is of another AI program.'); return endOwnGame(); }
      if (!sp()) return !(await serverNow()).running ? 'No test is running in the editor, and the test server is not running.' : await heard(() => $('#testStop').onclick()) + '\nThe game itself is closed by the user.';
      if (!liveNow()) return 'No test is running in the editor, and no game opened by it.';
      await stopLive();
      return 'The game of the test is closed.';
    }
    if (a.do === 'status') return [testState(), gameTestText() || (lentGame() ? TAKEN : ''), await gameState()].filter(Boolean).join('\n\n');
    if (walking() && a.do !== 'editor') throw new AiError('test_map: a test is running in the editor. End it first ("stop").');
    if (a.do === 'bring' || a.do === 'again') {
      if (a.do === 'again' && (ownGame(job) ? !sp() || !liveNow() : !sp() && lentGame())) return ACTIONS.test_map.run({ do: 'game', behind: true, without: a.without, samp: a.samp, set: a.set }, job);
      if (!sp()) throw new AiError(`test_map: ${a.do} is for the Singleplayer. In the Multiplayer, "game" starts the test again.`);
      if (gameTestText() && !ownGame(job)) throw new AiError('test_map: that game is of another AI program.');
      if (!liveNow()) throw new AiError('test_map: no game opened by the test is open. "game" opens it.');
      if (a.do === 'bring') { if (!liveBring()) throw new AiError('test_map: the game is not ready for it yet. See "status".'); return 'The player of the game comes to where the camera of the editor looks.'; }
      if (ownGame(job)) { less(a); return await openOutOfSight(() => heard(() => liveAgain()), job) + '\n' + await gameState(); }
      free('test_map');
      return await heard(async () => { await liveAgain(); await wait(1500); }) + '\n' + await gameState();
    }
    if (a.do === 'editor') {
      free('test_map');
      if (walking()) throw new AiError('test_map: a test is running already. play_test plays it or tells how it goes; "stop" ends it.');
      if (a.at) {
        // (the ground by the collision: far from the camera, what is on the screen is the far model, some decimeters off, and he would begin inside the ground)
        const [x, y, near] = a.at, land = Land.of(app.project);
        await land.load([[x, y]], 2, job);
        const g = land.at(x, y, near ?? null), z = g ? g.z + (g.water || 0) : near;
        if (z === undefined) throw new AiError(`test_map: there is no ground at ${x}, ${y} to begin on.`);
        walkFrom({ x, y, z, rz: a.heading || 0 }, { by: job.session });
      } else walkHere({ by: job.session });
      for (let i = 0; i < 60 && !walking(); i++) await wait(50);
      return walking() ? `The test began. The user walks with the keys of the game (Exit, on the bar, ends it), or you play it for them with play_test. Its options: ${testOptions()}.` + waits() : 'ERROR: there is no ground there to begin on.';
    }
    const [btn, dlg, go] = sp() ? ['#btnSpTest', '#dlgSpTest', '#spTestGo'] : ['#btnTest', '#dlgTest', '#testGo'];
    if (a.behind && a.do === 'game') {
      // (its window is not shown: the user may be using the editor. The game goes into the map by itself, and opens whatever the option of the user says)
      // (the options are of this test only: the ones of the user go back to how they were)
      less(a);
      if (a.samp && sp()) throw new AiError('test_map: samp is for the Multiplayer.');
      if (!sp() && Object.keys(optionsOf(a.set, 'test_map') || {}).some(k => optionId($(dlg), k) === 'testClient')) throw new AiError('test_map: with behind, the SA-MP version is chosen with samp. The one in the window is of the tests of the user.');
      const set = { ...gameTest()?.set, ...optionsOf(a.set, 'test_map') }, open = sp() ? () => liveBegin() : () => $('#testGo').onclick();
      return await openOutOfSight(async () => {
        const back = keepControls($(dlg)), was = gameTest().samp;
        if (a.samp) gameTest().samp = /^auto$/i.test(a.samp) ? '' : a.samp.trim();
        try { setControls($(dlg), set, 'test_map'); gameTest().set = set; return await heard(open); } catch (err) { if (gameTest()) gameTest().samp = was; throw err; } finally { back(); }
      }, job, !!(a.without || a.samp || a.set)) + '\n' + await gameState();
    }
    return inWindow('test_map', btn, dlg, optionsOf(a.set, 'test_map'), async (d) => {
      if (a.do === 'options') return controlsText(d);
      const told = await heard(async () => { await press($(go), job); if (sp()) await wait(1500); });
      return [told, sp() ? await gameState() : $('#testStatus')?.textContent.trim()].filter(Boolean).join('\n') + waits();
    });
  },
};

// ---------------------------------------------------------------------------  sounds, colors, windows, settings

ACTIONS.sounds = {
  about: 'the sounds of the game (PlayerPlaySound) by name, with their numbers; play lets the user hear one',
  look: true, screen: true,
  args: { find: ['text', 'words of the name or of what it is'], play: ['whole', 'the number of the sound to play; 0 stops it'], page: ['whole', ''] },
  run(a) {
    if (a.play !== undefined && a.play !== null) {
      if (a.play === 0) { stopSoundPreview(); return 'Stopped.'; }
      if (!SOUND_CATALOG.some(s => s.id === a.play)) throw new AiError(`sounds: there is no sound ${a.play}.`);
      playSoundPreview(a.play);
      return `The user hears the sound ${a.play}.`;
    }
    const words = fold(a.find).split(/\s+/).filter(Boolean), list = SOUND_CATALOG.filter(s => words.every(w => fold(`${s.id} ${s.name} ${s.desc} ${t(s.desc || '')} ${s.category || ''}`).includes(w))), from = (Math.max(1, a.page || 1) - 1) * 60;
    return `${list.length} sounds${list.length > 60 ? `, page ${from / 60 + 1} of ${Math.ceil(list.length / 60)}` : ''}:\n` + list.slice(from, from + 60).map(s => `${s.id} ${s.name}: ${t(s.desc || '')}`).join('\n');
  },
};

ACTIONS.color = {
  about: 'a color in the forms of the game: reads #RRGGBB, 0xRRGGBBAA, {RRGGBB}, r, g, b or the number of a script, and tells all of them',
  look: true,
  args: { color: ['text!', ''] },
  run(a) {
    const c = parseColorText(a.color);
    if (!c) throw new AiError('color: it is not a color.');
    const h = (n) => Math.round(n).toString(16).toUpperCase().padStart(2, '0'), rgb = h(c.r) + h(c.g) + h(c.b), near = nearColors(c);
    return `#${rgb}, alpha ${c.a}; r, g, b: ${c.r}, ${c.g}, ${c.b}; RRGGBBAA: 0x${rgb}${h(c.a)}; AARRGGBB: 0x${h(c.a)}${rgb}; in a text: {${rgb}}; number: ${parseInt(rgb + h(c.a), 16) | 0}; ${hslOf(c)}; the nearest of the colors of a TextDraw: ~${near.tag}~ (${near.tagColor.join(', ')}); the nearest color of vehicles: ${near.car} (${near.carColor.join(', ')})`;
  },
};

ACTIONS.open_window = {
  about: 'opens a tool or window of the editor for the user, when they want to do it by hand or have to choose a file: import, export, projects, test, textdraws, traffic, help (the shortcuts), logs, about... To read one or use it yourself: use_window',
  look: true, screen: true,
  args: { name: ['text!', 'the window'] },
  more: async () => 'The windows: ' + Object.keys(OPENERS()).map(n => `${n} (${labelIn(n)})`).join(', '),
  run(a) {
    free('open_window');
    const all = OPENERS(), b = Object.hasOwn(all, a.name.trim().toLowerCase()) ? $('#' + all[a.name.trim().toLowerCase()]) : null;
    if (!b) throw new AiError(`open_window: there is no window "${a.name}". They are: ${Object.keys(all).join(', ')}.`);
    if (b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-expanded') === 'true') return 'It is open already.';
    b.click();
    return 'It is open in front of the user.';
  },
};

const SIDES = { left: '#btnToggleLeftSidebar', right: '#btnToggleRightSidebar' }, sideOpen = (side) => !$('#app').classList.contains(`sidebar-${side}-collapsed`);
ACTIONS.settings = {
  about: 'the settings of the editor itself: language, theme, the buttons of the top bar, the keyboard shortcuts, the side panels. Without arguments, tells how they are. The ones of the View menu (weather, hour, movement of the camera, layers) are in view; the snap and the arrows, in editing',
  args: { language: ['text', 'its code, as pt, en, es'], theme: ['dark|light', ''], bar: ['any', '{ order: [buttons], hidden: [buttons] }, or "reset"'],
    shortcuts: ['any', '{ action: ["Ctrl+K"] } (up to 3 keys each; [] for none; null for the ones it came with)'], replace: ['yes', 'shortcuts: takes the keys from the actions that have them'], shortcuts_file: ['text', `a set of shortcuts in a .json file, saved by the editor: takes the place of the ones of now. ${FILE_ABOUT.replace('tower.glb', 'keys.json')}`], panels: ['any', '{ left: true, right: false }: the side panels are open'] },
  look: (a) => Object.values(a).every(v => v === undefined || v === null),
  ask: (a) => (['language', 'theme', 'bar', 'shortcuts', 'shortcuts_file'].some(k => a[k] !== undefined && a[k] !== null) ? t('A IA quer mudar os ajustes do editor: idioma, tema, barra superior ou atalhos.') : ''),
  async run(a, job) {
    const out = [];
    if (a.language) { if (!getLanguages().some(l => l.code === a.language)) throw new AiError(`settings: the languages are ${getLanguages().map(l => `${l.code} (${l.name})`).join(', ')}.`); await setLanguage(a.language, { save: true }); out.push('language: ' + a.language); }
    if (a.theme) { if ((document.documentElement.dataset.theme === 'light' ? 'light' : 'dark') !== a.theme) $('#btnTheme').click(); out.push('theme: ' + a.theme); }
    if (a.bar === 'reset') { resetOrder(); out.push('the bar as it came'); } else if (a.bar) {
      if (!plain(a.bar) || ['order', 'hidden'].some(k => a.bar[k] !== undefined && a.bar[k] !== null && !Array.isArray(a.bar[k]))) throw new AiError('settings: bar is { order: [buttons], hidden: [buttons] } or "reset".');
      const now = getOrder(), bad = [...a.bar.order || [], ...a.bar.hidden || []].filter(id => !now.order.includes(id));
      if (bad.length) throw new AiError(`settings: the bar has no ${bad.join(', ')}.`);
      setOrder({ order: [...new Set([...a.bar.order || [], ...now.order])], hidden: a.bar.hidden || now.hidden });
      out.push('the bar changed');
    }
    if (a.panels) {
      if (!plain(a.panels)) throw new AiError('settings: panels is { left: true, right: true }.');
      for (const [side, id] of Object.entries(SIDES)) if (typeof a.panels[side] === 'boolean') { if (sideOpen(side) !== a.panels[side]) $(id).click(); out.push(`the ${side} panel: ${a.panels[side] ? 'open' : 'closed'}`); }
    }
    if (a.shortcuts !== undefined && a.shortcuts !== null) {
      if (!plain(a.shortcuts)) throw new AiError('settings: shortcuts is { action: [keys] }.');
      for (const [id, keys] of Object.entries(a.shortcuts)) {
        const taken = setShortcut(id, keys === null ? null : [].concat(keys), !!a.replace);
        if (!taken) throw new AiError(`settings: ${id} is not an action, or ${JSON.stringify(keys)} are not keys for it.`);
        out.push(taken.length ? `${id} was not changed, its key is of another action (${taken.join(', ')}): use replace` : `${id}: ${keys === null ? 'as it came' : [].concat(keys).join(', ') || 'no key'}`);
      }
    }
    if (a.shortcuts_file) {
      const [f] = await userFiles('settings', [{ path: a.shortcuts_file, kind: 'project' }], job), n = await importSet(f, true);
      if (!n) throw new AiError('settings: this file is not a set of shortcuts of the editor.');
      out.push(`${n} actions took their keys from ${f.name}`);
    }
    if (out.length) return out.join('\n');
    const now = getOrder();
    return [`language ${getLanguage()} (${getLanguages().map(l => l.code).join(', ')}); theme ${document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'}; side panels: left ${sideOpen('left') ? 'open' : 'closed'}, right ${sideOpen('right') ? 'open' : 'closed'}`,
      `The bar: ${now.order.filter(toolHere).map(id => `${id} (${toolName(id)})${now.hidden.includes(id) ? ' hidden' : ''}`).join(', ')}`,
      'The shortcuts:\n' + shortcutList().map(s => `${s.id} (${t(s.label)}): ${s.keys.join(', ') || 'none'}`).join('\n')].join('\n');
  },
};

ACTIONS.messages = {
  about: 'the last warnings and errors the editor wrote down (its Logs window), to find out why something did not work. Clearing them, opening the folder of the logs and showing the use of memory and CPU: use_window "logs"',
  look: true,
  args: { find: ['text', ''], last: ['whole', 'how many (40)'] },
  run(a) {
    const q = fold(a.find), list = AppLogger.logs.filter(l => (l.level === 'ERROR' || l.level === 'WARN') && (!q || fold(l.message).includes(q))).slice(-Math.min(200, Math.max(1, a.last || 40)));
    return list.length ? list.map(l => `${l.time.slice(11, 19)} ${l.level} ${String(l.message).slice(0, 400)}${l.source ? ` (${l.source})` : ''}`).join('\n') : 'There is none.';
  },
};
