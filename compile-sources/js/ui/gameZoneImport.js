// SPDX-License-Identifier: MPL-2.0
// Importing game zones in the Game zones tab (Singleplayer): zone files from the computer (loose or in a .zip) or from a mod of the Modloader
// of the game folder, as changes of the project on the zones of the game (editor/gameZoneImport.js). The Import window of the editor takes
// the same files (ui/dialogs.js).
import { app, $, esc, toast } from './common.js';
import { t } from './i18n.js';
import { decodeBytes, unzipEntries } from '../editor/importers.js';
import { zonesFromFiles, mergeGameZones } from '../editor/gameZoneImport.js';
import { zonesCount } from '../editor/gameZones.js';
import { zonesBase, changeZones } from './gameZoneState.js';
import { modScan } from './gameMods.js';
import { renderInspector } from './inspector.js';

// Why a zone file cannot come in, said to the user
export const zoneWhy = (why) => ({
  gta3vc: t('é um arquivo do GTA III ou do Vice City, com outras linhas'), empty: t('não tem zonas'), missing: t('o arquivo não existe'),
  short: t('tem menos linhas do que os 20 tipos de zona com 24 horários que o jogo lê'), columns: t('as linhas não têm os 24 números do San Andreas'),
  nobase: t('o popcycle.dat do jogo não foi lido'),
}[why] || why);

const ZONE_NAME = /(^|\/)((info|map)\.zon|cull\.ipl|tunnels\.ipl|audiozon\.ipl|popcycle\.dat|[^/]*_zones\.(ipl|cs))$/i;
// The mods of the Modloader with zone files: [{ mod, files: [path] }]
export function modsWithZones() {
  const out = [];
  for (const m of modScan()?.mods || []) {
    const files = (m.files || []).map(([rel]) => rel).filter(rel => ZONE_NAME.test(rel.replace(/\\/g, '/')));
    if (files.length) out.push({ mod: m.folder, files: files.map(rel => `modloader/${m.folder}/${rel}`) });
  }
  // the mods of the projects of this editor (the open one is not among them: its changes are already here)
  const own = new Map(), scan = modScan(), mine = [app.project?.name, app.project?.installedAs].filter(Boolean).map(n => String(n).toLowerCase());
  for (const [rel] of scan?.group?.files || []) {
    const r = rel.replace(/\\/g, '/'), folder = r.split('/')[0];
    if (!ZONE_NAME.test(r) || mine.includes(folder.toLowerCase())) continue;
    if (!own.has(folder)) own.set(folder, []);
    own.get(folder).push(`modloader/SA Map Studio/${r}`);
  }
  for (const [folder, files] of own) out.push({ mod: folder, files });
  return out;
}

export function gameZoneImportHtml() {
  const mods = modsWithZones();
  return `<div class="insp-section"><div class="insp-label">${esc(t('Importar zonas'))}</div>
    <p class="insp-note">${esc(t('Arquivos de zonas do San Andreas (info.zon, map.zon, IPLs com zonas, popcycle.dat), soltos ou num .zip, ou o mod de zonas de outro projeto.'))}</p>
    <div class="btn-row wrap"><button type="button" class="btn small" data-gzi="file">${esc(t('De arquivos…'))}</button>
      ${mods.map((m, i) => `<button type="button" class="btn small" data-gzi="${i}" title="${esc(m.files.join('\n'))}">${esc(t('Do mod {0}', m.mod))}</button>`).join('')}</div>
    <input type="file" id="gziFile" accept=".zon,.ipl,.dat,.cs,.zip,.txt" multiple hidden></div>`;
}

async function take(files, from) {
  const base = await zonesBase();
  if (!base) return;
  const r = zonesFromFiles(files, base);
  for (const x of r.refused) toast(t('{0} não serve para o San Andreas: {1}.', x.name.split('/').pop(), zoneWhy(x.why)), 'error', 8000);
  const n = zonesCount(r.zones);
  if (!n) { if (!r.refused.length) toast(t('Nenhuma mudança nas zonas do jogo em {0}.', from), 'warn'); return; }
  changeZones(z => mergeGameZones(r.zones, z), t('Importar zonas do jogo'));
  const mirrors = r.notes.filter(x => x.why === 'mirror').reduce((s, x) => s + x.n, 0);
  toast(t('Zonas do jogo importadas de {0}. Mudanças: {1}.', from, n) + (mirrors ? ' ' + t('Zonas de espelho ficaram de fora: {0}.', mirrors) : ''), mirrors ? 'warn' : 'ok', 6000);
  app.emit('gameZones');
  renderInspector();
}

async function fromComputer(list) {
  await take(await zoneFilesFrom(list), list.length === 1 ? list[0].name : t('{0} arquivos', list.length));
}
// The zone files in files of the computer (a .zip too): [{ name, text or bytes }]
export async function zoneFilesFrom(list) {
  const files = [];
  for (const f of list) {
    const u8 = new Uint8Array(await f.arrayBuffer());
    if (u8[0] === 0x50 && u8[1] === 0x4b) { for (const e of await unzipEntries(u8, true)) if (ZONE_NAME.test(e.name) || /\.ipl$/i.test(e.name)) files.push(fileOf(e.name, e.bytes)); }
    else files.push(fileOf(f.name, u8));
  }
  return files;
}
const fileOf = (name, u8) => (/\.cs$/i.test(name) ? { name, bytes: u8 } : { name, text: decodeBytes(u8) });

// The zone files of a mod, read: { files, missing: [path] }
export async function zoneFilesOf(m) {
  const files = [], missing = [];
  for (const path of m.files) try { files.push(fileOf(path, new Uint8Array(await app.gd.fs.raw(path)))); } catch { missing.push(path); }
  return { files, missing };
}
async function fromMod(m) {
  const { files, missing } = await zoneFilesOf(m);
  for (const path of missing) toast(t('Não deu para ler {0}.', path), 'error');
  await take(files, m.mod);
}

export function bindGameZoneImport(box) {
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gzi]');
    if (!b) return;
    if (b.dataset.gzi === 'file') { $('#gziFile', box)?.click(); return; }
    const m = modsWithZones()[+b.dataset.gzi];
    if (m) fromMod(m);
  });
  $('#gziFile', box)?.addEventListener('change', (e) => { const list = [...e.target.files]; e.target.value = ''; if (list.length) fromComputer(list); });
}
