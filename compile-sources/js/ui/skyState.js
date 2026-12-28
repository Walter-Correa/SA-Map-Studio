// SPDX-License-Identifier: MPL-2.0
// The sky of the project on the map (Singleplayer): the day cycle of the game the map shows (data/timecyc.dat of the game, or of the mod of
// the Modloader that wins among the ones shown) with the differences of the project on it (editor/sky.js). While the Sky and weather tab of the
// World window compares, the map shows the file alone. In Multiplayer the map always shows the file alone.
import { app } from './common.js';
import { t } from './i18n.js';
import { readTimecycFile } from '../formats/timecyc.js';
import { skyTable, skyCount } from '../editor/sky.js';
import { waterOf } from '../world/water.js';
import { modScan } from './gameMods.js';

let base = null, baseKey = '', reading = null, shownKey = '';
let compare = false;
let extra = { key: '', files: [] };    // the other day cycle files of the game folder (data/timecycp.dat, data/timecyc_24h.dat)

// What tells the file of the game data apart (the game's own or the one of a mod)
const keyOf = (gd) => { const o = gd?.fs?.over?.get('data/timecyc.dat'); return o ? `${o.mod || ''}|${o.path || ''}|${o.sign || ''}|${o.text?.length ?? ''}` : 'game'; };

// The file the game reads, as formats/timecyc.js reads it: { file, mod } (mod: the folder of the mod it comes from; '' = the game's own)
export async function skyBase(gd = app.gd) {
  const key = keyOf(gd);
  if (base && baseKey === key) return base;
  if (reading?.key === key) return reading.promise;
  const promise = (async () => {
    let text = null;
    try { text = await gd.fs.text('data/timecyc.dat'); } catch { /* no file */ }
    const out = { file: text == null ? { ok: false, why: 'missing', table: null } : readTimecycFile(text, { game: true }), mod: gd.fs.over.get('data/timecyc.dat')?.mod || '' };
    if (keyOf(gd) === key) { base = out; baseKey = key; }
    return out;
  })();
  reading = { key, promise };
  try { return await promise; } finally { if (reading?.promise === promise) reading = null; }
}
// The same, when it was already read for the game data of now (null when not)
export const skyBaseNow = () => (base && baseKey === keyOf(app.gd) ? base : null);

const projectDiffs = () => (app.project?.mode === 'sp' ? app.project.timecyc || {} : {});
// The table of the project (the file with its changes), or of the file when the project changes nothing; null without a file
export function projectTable() {
  const b = skyBaseNow();
  if (!b?.file?.table) return null;
  const d = projectDiffs();
  return skyCount(d) ? skyTable(b.file.table, d) : b.file.table;
}

// Why a file is not a day cycle San Andreas reads (readTimecycFile: why), said to the user
export const skyWhy = (why) => ({
  missing: t('o arquivo não existe'), empty: t('não há linhas de números'), gta3: t('é o arquivo do GTA III'), vc: t('é o arquivo do GTA Vice City'),
  short: t('tem menos linhas do que os 23 climas com 8 horários que o jogo lê'), columns: t('as linhas não têm os números do San Andreas'),
}[why] || why);

export const skyComparing = () => compare;
export function setSkyCompare(on) { compare = !!on; applySky(); }

// For a picture (ai/picture.js): the sky of another map, as a draft of the AI, until what this gives is called
export function lendSky(p) {
  const vp = app.vp, b = skyBaseNow(), d = p?.mode === 'sp' ? p.timecyc || {} : {};
  if (!vp || !b?.file?.table || (!compare && JSON.stringify(d) === JSON.stringify(projectDiffs()))) return () => {};
  const was = [vp.skyTable, vp.gameLight?.override, vp.water?.override], put = ([sky, light, water]) => {
    vp.skyTable = sky;
    if (vp.gameLight) { vp.gameLight.override = light; vp.gameLight.key = ''; }
    if (vp.water) vp.water.override = water;
  };
  const table = skyCount(d) ? skyTable(b.file.table, d) : null;
  put([table, table, table ? waterOf(table) : null]);
  return () => put(was);
}

// Puts on the map the table it has to show: the light, the sky and the water
export function applySky(force = false) {
  const vp = app.vp;
  if (!vp) return;
  const b = skyBaseNow(), d = projectDiffs();
  const key = `${baseKey}#${compare}#${JSON.stringify(d)}`;
  if (!force && key === shownKey) return;
  shownKey = key;
  const table = b?.file?.table && !compare && skyCount(d) ? skyTable(b.file.table, d) : null;
  vp.skyTable = table;
  if (vp.gameLight) { vp.gameLight.override = table; vp.gameLight.key = ''; }
  if (vp.water) {
    vp.water.override = table ? waterOf(table) : null;
    const e = vp.water.env;
    if (e) vp.water.setEnvironment(e.weather, e.hour, e.minute);
  }
  vp.requestRender?.();
  app.emit('sky');
}

// The other day cycle files there are to import: the ones of the game folder the game does not read (the console one, the one of the plugin of
// 24 hours) and the ones of the mods of the Modloader. [{ name, path, mod }] (path: for gd.fs.rawText)
export function timecycFilesOf() {
  const out = [...extra.files];
  for (const m of modScan()?.mods || []) {
    for (const [rel] of m.files || []) {
      const name = rel.slice(rel.lastIndexOf('/') + 1).toLowerCase();
      if (/^timecyc.*\.dat$/.test(name)) out.push({ name, path: `modloader/${m.folder}/${rel}`, mod: m.folder });
    }
  }
  return out;
}
// Whether the game folder has the file of the plugin of 24 hours (the game then does not read timecyc.dat)
export const has24hFile = () => extra.files.some(f => f.name === 'timecyc_24h.dat');
async function readExtra(gd) {
  const key = gd?.fs?.base || '';
  if (extra.key === key) return;
  // the server says which of them the game folder has (asking for a file that is not there leaves an error in the console)
  const names = ['timecycp.dat', 'timecyc_24h.dat'];
  let has = [];
  try { has = (await (await fetch('/api/game/has?' + names.map(n => 'path=data/' + n).join('&'))).json()).has || []; } catch { /* none */ }
  extra = { key, files: names.filter(n => has.includes('data/' + n)).map(name => ({ name, path: 'data/' + name, mod: '' })) };
}

// The file read again when the game data changes (a mod with another timecyc.dat shown or hidden), then the map
export async function refreshSky() {
  if (!app.gd) return;
  await skyBase();
  applySky(true);
  await readExtra(app.gd);
}

export function setupSky() {
  app.on('project', () => { compare = false; applySky(); });
  app.on('project-change', () => applySky());
  app.on('game-data', () => refreshSky());
  refreshSky();
}
