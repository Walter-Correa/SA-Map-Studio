// SPDX-License-Identifier: MPL-2.0
// The AI at any window, panel, menu or bar of the editor, as the user is: it reads what is there, changes its options and presses its buttons. What is there is
// read from the screen, so a new window or a new button of the editor is reached by the AI without a line written for it. It is the way for what no command and
// no other action does: here a change goes straight into the project, so the user allows it, window by window, for as long as the project is open.
import { $, $$, app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { closePopovers, TOOLS, toolHere, toolName } from '../ui/topbar.js';
import { opSeq } from '../editor/project.js';
import { modalOpen } from '../editor/viewport.js';
import { AiError } from './link.js';
import { ACTIONS } from './list.js';
import { mayChange } from './actions.js';
import { askUser, closeOpened, opened } from './ask.js';
import { controlsOf, controlText, plainSet, setControls } from './controls.js';
import { ownStep } from './moment.js';

const wait = (ms) => new Promise(done => setTimeout(done, ms));
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+<>]+/g, ' ').trim();
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const sp = () => app.project?.mode === 'sp';
const LINES = 120, TEXT = 1500, WORK = 45000;              // lines of options and of buttons, letters of the rest; ms a button may work before the AI is answered

// ---------------------------------------------------------------------------  what opens what
// The buttons of the top bar that open something, by the name the AI uses for them: { name: id }
export const OPENERS = () => ({
  import: 'btnImport', export: 'btnExport', projects: 'btnProjects', test: sp() ? 'btnSpTest' : 'btnTest', snap: 'btnSnap', axis: 'btnAxis',
  ...Object.fromEntries(Object.keys(TOOLS).filter(id => toolHere(id) && !['btnAi', 'btnTheme'].includes(id) && $('#' + id)).map(id => [id.slice(3).toLowerCase(), id])),
});
// The parts of the editor that are always there
const PARTS = { bar: '.topbar', catalog: '#tab-catalog', textures: '#tab-textures', cameras: '#tab-cameras', list: '#tab-outline', item: '#sidebarRight', map: '#mapBars' };
const tabOf = (name) => { const b = PARTS[name]?.startsWith('#tab-') && $(`#sidebarLeft button.tab[data-tab="${PARTS[name].slice(5)}"]`); return b && b.offsetParent !== null && !b.hidden ? b : null; };
const isPart = (name) => Object.hasOwn(PARTS, name) && (!PARTS[name].startsWith('#tab-') || !!tabOf(name) || $('#app').classList.contains('sidebar-left-collapsed'));
export const labelIn = (name) => { const id = OPENERS()[name]; return id ? { btnImport: t('Importar'), btnExport: t('Exportar'), btnProjects: t('Projetos'), btnTest: t('Testar'), btnSpTest: t('Testar'), btnSnap: t('Encaixe em grade'), btnAxis: t('Eixos das setas') }[id] || toolName(id)
  : { bar: t('Barra superior'), catalog: t('Objetos'), textures: t('Texturas'), cameras: t('Câmeras'), list: t('Projeto'), item: t('Propriedades'), map: t('Mapa') }[name] || name; };

// What only the user touches: the questions of the editor, the panel of the AI with what it may do, the update, the screens over everything
const THEIRS = '.ai-panel, .ai-bar, #dlgConfirm, #dlgUpdate, #modeSelect, #overlay, .busy-cover';
const ONLY_USER = { btnMode: 'editor_action projects, do "mode", changes it', brandLink: '', btnAi: '', testBrowse: '', testClientAdd: '', testSampAdd: '', openExternalProjectBtn: 'editor_action projects, do "open" with file, opens one' };
// What has an action of its own, with its own question to the user
const OWN = { exSave: 'export_map', exDownload: 'export_map', exCompile: 'export_map', btnQuickPhoto: 'photo_video', spBuild: 'make_mod', spInstall: 'make_mod', spZip: 'make_mod', testGo: 'test_map', testStop: 'test_map', testWalk: 'test_map', spTestGo: 'test_map', spTestWalk: 'test_map' };
// What leaves a file in the computer, or takes one away, and has no action: the user is asked at each time
const ASKED = '#btnClearLogs, #kmExport, #btnDownloadAllAnims, [data-npc-act="recSave"]';
// Here nothing of the project changes: the user is not asked
const SAFE = new Set(['view', 'snap', 'axis', 'goto', 'colors', 'sounds', 'about', 'logs', 'measure', 'catalog']);

const shown = (el) => !el.inert && el.checkVisibility({ visibilityProperty: true });
const ROOTS = 'dialog[open], .popover:not([hidden]), .builder-panel:not([hidden]), .measure-panel:not([hidden]), .use-panel:not([hidden]), .water-panel:not([hidden]), .cp-panel:not([hidden])';
const openRoots = () => $$(ROOTS).filter(el => !el.closest(THEIRS) && shown(el));
const barsOpen = () => [...($('#mapBars')?.children || [])].filter(el => shown(el) && !el.matches('.ai-bar, .empty-hint') && el.querySelector('button, input, select'));
export const windowName = (el) => (el.id ? el.id.replace(/^(dlgSpTest|dlgTest)$/, 'test').replace(/^dlgSp$/, 'export').replace(/^(dlg|pop|tab-)(?=[A-Za-z])/, '')
  : [...el.classList].find(c => c.endsWith('-panel') && c !== 'builder-panel')?.slice(0, -6) || (el.classList.contains('builder-panel') ? 'builder' : 'window')).toLowerCase();
const titleOf = (el) => { if (Object.values(PARTS).some(s => el.matches(s))) return ''; const h = $$('h2, h3, .builder-title, .pop-title', el).find(shown), c = h?.cloneNode(true); for (const k of c ? $$('.kbd', c) : []) k.remove(); return clean(c?.textContent).slice(0, 80); };
// What is on the screen now and use_window does not reach: nothing should be (resource_check.py opens every window and asks)
export const outOfReach = () => $$('button, input, select, textarea').filter(el => el.type !== 'hidden' && shown(el) && !el.closest(`${ROOTS}, ${THEIRS}, ${Object.values(PARTS).join(', ')}, #sidebarLeft .tab, .sidebar-toggle, #btnToggleLeftSidebar, #btnToggleRightSidebar`)).map(el => el.id || clean(el.title || el.innerText || '') || el.className);
// The windows that are open now, for the AI
export const openNow = () => [...openRoots().map(windowName), ...(barsOpen().length ? ['map'] : [])];

// ---------------------------------------------------------------------------  what is in one
const TINY = '.vec-arrow-btn, [data-num-step], .time-pick *, .num-step button';
// The buttons there: [{ name, el, on, off }]. A name that comes again has its number: "Remover#2"
export function buttonsOf(root) {
  const out = [], times = new Map();
  for (const el of $$('button, summary, [role="button"], [role="tab"], a[href], a[data-open-url]', root)) {
    if (el.matches(TINY) || el.closest(THEIRS) || !shown(el)) continue;
    let name = clean(el.innerText || '') || clean(el.title || el.getAttribute('aria-label') || $('img', el)?.alt || '');
    if (!name) name = el.id || Object.values(el.dataset)[0] || '';
    if (!name) continue;
    name = name.length > 60 ? name.slice(0, 60).replace(/\s+\S*$/, '') : name;
    const n = (times.get(name) || 0) + 1;
    times.set(name, n);
    out.push({ name: n > 1 ? `${name}#${n}` : name, el, off: !!el.disabled, on: el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-selected') === 'true' || el.classList.contains('active') || (el.tagName === 'SUMMARY' && el.parentElement.open) });
  }
  return out;
}
function buttonOf(root, v) {
  const all = buttonsOf(root), w = fold(v), s = String(v).trim();
  for (const is of [(b) => b.name === s || b.el.id === s, (b) => fold(b.name) === w, (b) => fold(b.el.title) === w || fold(b.el.getAttribute('aria-label')) === w, (b) => w.length > 2 && fold(b.name).startsWith(w)]) { const l = all.filter(is); if (l.length) return l[0]; }
  throw new AiError(`use_window: there is no button ${JSON.stringify(v)} there now. They are: ${all.slice(0, 60).map(b => JSON.stringify(b.name)).join(', ') || 'none'}.`);
}
// What is written there besides the options and the buttons
function textOf(root) {
  const out = [];
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) {
    const s = clean(w.currentNode.textContent), p = w.currentNode.parentElement;
    if (!s || out.at(-1) === s || p.closest(`button, select, textarea, label, summary, option, style, script, ${THEIRS}`) || !shown(p)) continue;
    out.push(s);
  }
  return out.join(' · ');
}
const quote = (b) => JSON.stringify(b.name) + (b.on ? ' (on)' : '') + (b.off ? ' (off)' : '');
export function windowText(root, name, find = '') {
  const w = fold(find), has = (s) => !w || fold(s).includes(w), fields = controlsOf(root, true).map(controlText).filter(has), buttons = buttonsOf(root).filter(b => has(b.name)).map(quote), text = textOf(root), title = titleOf(root);
  return [`${name}${title && fold(title) !== fold(name) ? ` (${title})` : ''}`,
    text && has(text) && `It says: ${text.length > TEXT ? text.slice(0, TEXT) + ' ...' : text}`,
    fields.length && `Options:\n${fields.slice(0, LINES).join('\n')}${fields.length > LINES ? `\n... and ${fields.length - LINES} more: say find` : ''}`,
    buttons.length && `Buttons: ${buttons.slice(0, LINES).join(', ')}${buttons.length > LINES ? `, ... and ${buttons.length - LINES} more: say find` : ''}`,
    !fields.length && !buttons.length && (w ? 'Nothing there has this in its name.' : 'There is nothing to choose there now.')].filter(Boolean).join('\n');
}

// ---------------------------------------------------------------------------  opening one
// Gives { root, mine: did it open here? }
const MENU = { btnSnap: '#popSnap', btnAxis: '#popAxis' };         // (whose button says if the snap is on, not if the menu is open)
async function reach(name) {
  if (isPart(name)) {
    const side = PARTS[name].startsWith('#tab-') ? 'left' : name === 'item' ? 'right' : '';
    if (side) app.emit('expand-sidebar', side);
    const tab = tabOf(name);
    if (tab && tab.getAttribute('aria-selected') !== 'true') { tab.click(); await wait(250); }
    return { root: $(PARTS[name]), mine: false };
  }
  const id = OPENERS()[name], before = openRoots(), here = before.find(r => windowName(r) === name), bars = barsOpen().length;
  if (here) return { root: here, mine: false };
  if (!id) throw new AiError(`use_window: there is no window ${JSON.stringify(name)}. ${windowsText()}`);
  const b = $('#' + id), pop = MENU[id] && $(MENU[id]), isOn = () => (pop ? !pop.hidden : b.getAttribute('aria-pressed') === 'true');
  if (!isOn()) {
    b.click();
    for (let i = 0; i < 40 && !openRoots().some(r => !before.includes(r)) && barsOpen().length <= bars && !(i > 6 && isOn()); i++) await wait(50);
    await wait(200);
  }
  // (some tools show a bar over the map, or the fields of what they make in the panel at the right)
  const fresh = openRoots().filter(r => !before.includes(r)), root = fresh.at(-1) || openRoots().find(r => windowName(r) === name) || (barsOpen().length ? $('#mapBars') : $('#sidebarRight'));
  return { root, mine: true };
}
// Closes it as the user would
function shut(root, name) {
  const b = $('#' + OPENERS()[name]);
  if (root.tagName === 'DIALOG') { if (root.open) root.close(); } else if (root.classList.contains('popover')) closePopovers(); else if (!isPart(name) && b?.getAttribute('aria-pressed') === 'true') b.click();
}
const windowsText = () => `The windows: ${Object.keys(OPENERS()).map(n => `${n} (${labelIn(n)})`).join(', ')}. The parts of the screen: ${Object.keys(PARTS).filter(isPart).map(n => `${n} (${labelIn(n)})`).join(', ')}.`;

// ---------------------------------------------------------------------------  using it
// A button that opens the choice of a file would open nothing (the browser wants the hand of the user for it): it is told, and nothing is asked
async function noFiles(fn) {
  const own = HTMLInputElement.prototype.click, pick = HTMLInputElement.prototype.showPicker;
  let asked = false;
  HTMLInputElement.prototype.click = function click() { if (this.type === 'file') asked = true; else own.call(this); };
  HTMLInputElement.prototype.showPicker = function showPicker() { if (this.type === 'file') asked = true; else pick?.call(this); };
  try { await fn(); } finally { HTMLInputElement.prototype.click = own; HTMLInputElement.prototype.showPicker = pick; }
  return asked;
}
const asking = () => { const d = $('#dlgConfirm'); return d?.open ? clean($('#confirmMsg', d)?.textContent).slice(0, 400) : ''; };
// Presses it and waits until it did what it does. Gives what the AI is told
async function press(b, job) {
  const id = b.el.id, own = OWN[id] || (b.el.dataset.spUn !== undefined ? 'make_mod' : b.el.dataset.exp !== undefined ? 'export_map' : '');
  if (own) throw new AiError(`use_window: ${JSON.stringify(b.name)} has an action of its own: ${own}.`);
  if (Object.hasOwn(ONLY_USER, id) || b.el.matches('a[href], a[data-open-url]')) throw new AiError(`use_window: ${JSON.stringify(b.name)} is for the user to press.${ONLY_USER[id] ? ` ${ONLY_USER[id]}.` : ''}`);
  if (b.off) throw new AiError(`use_window: ${JSON.stringify(b.name)} is off now${b.el.title ? ` (${clean(b.el.title)})` : ''}.`);
  if (b.el.matches(ASKED) && !await askUser('use_window', t('A IA quer apertar o botão "{0}" por você.', b.name), job, { over: openRoots().filter(r => r.tagName === 'DIALOG').at(-1) || null })) throw new AiError('The user did not allow it. Do not ask for it again unless they want it.');
  const said = [], end = performance.now() + WORK;
  if (await noFiles(async () => { b.el.click(); await wait(200); })) said.push(`${JSON.stringify(b.name)} opens the choice of a file, which only the user can do. For a file whose path you know, see the commands that take file (find_commands "file").`);
  let told = '';
  while (((b.el.isConnected && b.el.disabled && shown(b.el)) || $('.busy-cover[open]') || asking()) && performance.now() < end) { job.check(); told = asking() || told; await wait(150); }
  if (told) said.push(asking() ? `The editor asks the user ${JSON.stringify(told)}, and they did not answer yet.` : `The editor asked the user ${JSON.stringify(told)}, and they answered.`);
  else if (performance.now() >= end) said.push(`${JSON.stringify(b.name)} is still working.`);
  return said.join('\n');
}

const allowed = new Map();                        // session -> { project, names: the windows the user let it use }
async function permit(name, job, over) {
  mayChange();
  let ok = allowed.get(job.session);
  if (ok?.project.deref() !== app.project) { if (allowed.size > 20) allowed.clear(); allowed.set(job.session, ok = { project: new WeakRef(app.project), names: new Set() }); }
  if (SAFE.has(name) || ok.names.has(name)) return;
  if (!await askUser('use_window', t('A IA quer usar "{0}" por você. O que ela mudar ali entra direto no projeto, e Ctrl+Z desfaz.', labelIn(name)), job, { over })) throw new AiError('The user did not allow it. Do not ask for it again unless they want it.');
  ok.names.add(name);
}

// The notices the editor gave while fn ran, and what it asked or showed the user in its window of questions
export async function heard(fn, asks = true) {
  const out = [], hear = (e) => out.push(`${e.detail.kind === 'error' ? 'ERROR: ' : e.detail.kind === 'warn' ? 'Warning: ' : ''}${e.detail.msg}`);
  const eye = new MutationObserver(() => { const s = asking(); if (s) out.push(`The editor showed the user: ${JSON.stringify(s)}`); });
  app.bus.addEventListener('toast', hear);
  if (asks) eye.observe($('#dlgConfirm'), { attributes: true, attributeFilter: ['open'] });
  try { await fn(); } finally { app.bus.removeEventListener('toast', hear); eye.disconnect(); }
  return [...new Set(out)].join('\n');
}

// "Name", ["Name", ...], or the list as text
function namesOf(v) {
  if (v === undefined || v === null) return [];
  if (typeof v === 'string' && v.trim().startsWith('[')) { try { v = JSON.parse(v); } catch { /* it is the name of a button */ } }
  return [].concat(v).map(String).filter(s => s.trim());
}

ACTIONS.use_window = {
  about: 'uses any window, panel, menu or bar of the editor as the user does: tells its options and its buttons, changes options and presses buttons. Only for what no command and no other action does: what it changes goes straight into the project, not into your draft, and the user is asked. '
    + 'Without name, tells the windows and which ones are open',
  look: (a) => !a.set && !a.press, screen: true,
  args: { name: ['text', 'the window or part of the screen; also one the user has open'], set: ['any', 'options to change, first: { option: value }'], press: ['any', 'then the buttons to press, in order: "Name" or ["Name", ...], by the names it tells'],
    find: ['text', 'only the options and buttons with this in the name'], close: ['yes', 'closes it at the end; without set and press, a window you opened closes by itself'] },
  more: async () => windowsText(),
  async run(a, job) {
    const now = openRoots().filter(r => r.tagName === 'DIALOG').at(-1), name = a.name?.trim().toLowerCase().replace(/^(dlg|pop|btn)/, '');
    if (!name) return `Open now: ${openNow().join(', ') || 'none'}.\n${windowsText()}`;
    const set = plainSet(a.set, 'use_window'), buttons = namesOf(a.press);
    if (buttons.length > 20) throw new AiError('use_window: up to 20 buttons at once.');
    const changes = Object.keys(set).length > 0 || buttons.length > 0;
    // (a window the user is in is theirs, unless it is the one asked for)
    if (now && windowName(now) !== name) { closeOpened(); if (now.open && modalOpen()) throw new AiError(`use_window: the user has the window ${JSON.stringify(titleOf(now) || windowName(now))} open. Use that one (${windowName(now)}), or ask them to close it.`); }
    if (changes) await permit(name, job, now);
    const { root, mine } = await reach(name), close = () => shut(root, name), was = openRoots(), from = opSeq(), p = app.project;
    job.check();
    const top = () => { const l = openRoots().filter(r => !was.includes(r)); return l.at(-1) || (root.isConnected && (root.tagName !== 'DIALOG' || root.open) && shown(root) ? root : null); };
    const said = [];
    let done = false, text = '';
    try {
      const told = await heard(async () => {
        if (Object.keys(set).length) { setControls(root, set, 'use_window', true); await wait(150); }
        for (const v of buttons) {
          job.check();
          const r = top();
          if (!r) { said.push(`The window closed before ${JSON.stringify(v)}.`); break; }
          const s = await press(buttonOf(r, v), job);
          if (s) said.push(s);
        }
        if (changes) await wait(150);
      }, false);
      if (told) said.push(told);
      if (!changes) text = windowText(root, name, a.find);                            // (before it closes)
      done = true;
    } finally {
      if (changes && app.project === p) {
        const ops = p.undoStack.filter(o => o._seq > from);
        if (ops.length) { ownStep(labelIn(name), ops); said.push(`Went into the project: ${[...new Set(ops.map(o => o.label))].slice(0, 12).join('; ')}. undo_project takes it back.`); }
      }
      if (a.close || (mine && (!done || !changes))) close();
    }
    if (app.project !== p) return [...said, 'Another project is open now.'].join('\n');
    if (app.editor.clickHook || app.editor.placing) said.push('The editor waits for a click of the user on the map now; Esc gives it up.');
    const at = a.close ? null : changes ? top() : root;
    if (mine && changes && !a.close && at) opened(close);
    return [...said, !changes ? text : !at ? 'It is closed now.' : windowText(at, at === root ? name : windowName(at), a.find)].filter(Boolean).join('\n');
  },
};
