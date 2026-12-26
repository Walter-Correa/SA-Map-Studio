// SPDX-License-Identifier: MPL-2.0
// What the editor uses of memory and processor (docs/development/resource-usage.md): the text of the button of Logs, to send with a complaint, the
// numbers of the panel that shows it as it happens (ui/resourcePanel.js) and the warning written in Logs when the memory stays above normal with nobody
// using the editor. Only numbers and the names of the tools that are open:
// never the name of a project, a model or a folder.
import { app, $, copyText, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { AppLogger } from './logger.js';
import { walkNow } from './walkTest.js';
import { mediaBusy } from './media.js';
import { openTools } from './topbar.js';

const EVERY = 60000;                          // ms between two looks at the processes of the editor (a light question to the server)
const IDLE = 5 * 60000, TIMES = 3;            // how long without the mouse and the keyboard, and in how many looks in a row, for the warning
const AGAIN = 60 * 60000;                     // the same warning is not written again before this
// MB each part normally takes at the most: about twice the highest measured with resource_check.py (560 after a poster, 570, 110 and 50), for a bigger
// screen and custom models. PER_1000: what each 1000 items of the project add to it (measured: 30, 15, 0 and 0)
const NORMAL = { page: 1000, card: 1200, window: 300, server: 250 }, PER_1000 = { page: 60, card: 60, window: 0, server: 20 };
export const PARTS = { page: () => t('Página do editor'), card: () => t('Placa de vídeo'), window: () => t('Janela'), server: () => t('Servidor local') };

export const KEPT = 5 * 60;                   // s of answers kept: one a minute, or one every 2 s with the panel open (about 150)
export const samples = [];                    // the last answers of the server, and one older than that (the charts start at it)
let touched = 0, high = 0, warned = -AGAIN;
const started = performance.now();

export const number = (v, d = 0) => v.toLocaleString(uiLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });
const long = (ms) => { const s = Math.round(ms / 1000), two = (n) => String(n).padStart(2, '0'); return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
const count = (n, one, many) => t(n === 1 ? one : many, number(n));
const itemsOf = (p) => (p ? [p.objects, p.vehicles, p.actors, p.removed, p.labels, p.pickups, p.gangZones, p.textDraws, p.checkpoints, p.mapIcons, p.areas].reduce((n, l) => n + (l?.length || 0), 0) : 0);

export async function look() {
  const s = await (await fetch('/api/resources', { cache: 'no-store' })).json();
  samples.push(s);
  while (samples.length > 2 && s.at - samples[1].at > KEPT) samples.shift();
  return s;
}
// % of the whole processor (as the Task Manager shows) of a part between a look (the last one) and the one before it
export function processor(part, i = samples.length - 1) {
  let j = i - 1;
  while (j > 0 && samples[i].at - samples[j].at < 1) j--;          // (two looks almost at the same time say little)
  const a = samples[j], b = samples[i], use = b?.parts[part], was = a?.parts[part];
  return use && was && b.at > a.at ? Math.max(0, use.cpu - was.cpu) / (b.at - a.at) / b.cores * 100 : null;
}

// The tools open now, by the names of their buttons
const openNow = () => [...(walkNow() ? [t('Testar no editor')] : []), ...openTools()].join(', ') || t('só o mapa');

export async function resourceText() {
  const s = await look(), p = app.project, { models, streamer } = app.editor, info = app.vp.renderer.info, MB = 1048576;
  const lines = [
    `=== ${t('USO DE RECURSOS')} ===`,
    ['SA Map Studio ' + s.version, p?.mode === 'sp' ? 'Singleplayer' : 'Multiplayer', new Date().toLocaleString(uiLocale())].join(', '),
    t('Aberto há {0}', long(performance.now() - started)),
  ];
  if (s.ram) lines.push(t('Memória do computador: {0} GB, {1} GB livres', number(s.ram[0] / 1024, 1), number(s.ram[1] / 1024, 1)));
  lines.push('');
  let mb = 0, cpu = 0, known = true;
  const line = (name, m, c) => (c === null ? t('{0}: {1} MB', name, number(m)) : t('{0}: {1} MB, {2}% do processador', name, number(m), number(c, 1)));
  for (const [part, name] of Object.entries(PARTS)) {
    const use = s.parts[part];
    if (!use) continue;
    const c = processor(part);
    mb += use.mb;
    if (c === null) known = false; else cpu += c;
    lines.push(line(name(), use.mb, c));
  }
  if (Object.keys(s.parts).length > 1) lines.push(line(t('Total'), mb, known ? cpu : null));
  if (performance.memory) lines.push(t('Dados da página: {0} MB', number(performance.memory.usedJSHeapSize / MB)));
  lines.push(t('Cache em disco: {0} MB', number(s.cache)), '');
  lines.push(t('Aberto agora: {0}', openNow()));
  lines.push(t('No projeto: {0}', count(itemsOf(p), '{0} item', '{0} itens')));
  lines.push(t('Desfazer: {0}, {1} MB', count(p?.undoStack.length || 0, '{0} passo', '{0} passos'), number((p?.undoStack || []).reduce((n, o) => n + (o._bytes || 0), 0) / MB, 1)));
  lines.push(t('Mapa: {0} objetos à vista, {1} modelos na memória', number(streamer?.shown.size || 0), number(models?.ready.size || 0)));
  lines.push(t('Na placa de vídeo: {0} texturas e {1} formas', number(info.memory.textures), number(info.memory.geometries)));
  return lines.join('\n');
}

// MB a part normally takes at the most, with the project that is open
export const mostOf = (part) => NORMAL[part] + PER_1000[part] * itemsOf(app.project) / 1000;

// Writes in Logs, once, that a part of the editor stays above normal with nobody using it
function check(s) {
  const now = performance.now(), busy = walkNow() || mediaBusy() || app.streamer?.loading;
  const over = now - touched > IDLE && !busy ? Object.keys(PARTS).filter(k => s.parts[k]?.mb > mostOf(k)) : [];
  high = over.length ? high + 1 : 0;
  if (high < TIMES || now - warned < AGAIN) return;
  warned = now; high = 0;
  for (const part of over) {
    AppLogger.record({
      level: 'WARN', source: 'resources',
      message: t('Memória acima do normal com o editor parado. {0}: {1} MB (o normal vai até {2} MB). Aberto agora: {3}. Abrir o editor de novo libera a memória.', PARTS[part](), number(s.parts[part].mb), number(mostOf(part)), openNow()),
    }, false);
  }
}

export async function copyUse() {
  try {
    await copyText(await resourceText());
    toast('Uso de recursos copiado para a área de transferência!', 'ok', 3500);
  } catch (e) {
    toast(t('Não foi possível ler o uso de recursos: {0}', e.message), 'error', 5000);
  }
}

export function setupResourceUse() {
  const touch = () => { touched = performance.now(); };
  touch();
  for (const name of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(name, touch, { capture: true, passive: true });
  setInterval(() => look().then(check).catch(() => { /* the server is busy or closing: asked again */ }), EVERY);
  look().catch(() => {});
  $('#btnCopyUse').onclick = copyUse;
}
