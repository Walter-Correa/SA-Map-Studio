// SPDX-License-Identifier: MPL-2.0
// The options of a menu or window of the editor, for the AI: read from what is on the screen, so that a new option is there by itself, and changed as the user
// changes them. Only for what is not in the project (what is seen, photos, exporting, tests): the project is changed by the commands, in the draft.
import { $$ } from '../ui/common.js';
import { weatherParts } from '../ui/weather.js';
import { AiError } from './link.js';

// (which program is started in the computer of the user is never the choice of an AI: the folders of the game and of the test server)
export const THEIRS = new Set(['testServer', 'testGtaPath']);
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const own = (el) => { const c = el.cloneNode(true); for (const x of $$('input, select, textarea, button, svg, .tag, .hint', c)) x.remove(); return clean(c.textContent); };
const hiddenIn = (el, root) => { for (let e = el; e && e !== root; e = e.parentElement) if (e.hidden || e.style.display === 'none') return true; return false; };
// What the user reads beside a field
export function labelOf(el) {
  const l = el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
  return clean((l && own(l)) || el.getAttribute('aria-label') || el.title || (el.parentElement && own(el.parentElement)) || el.placeholder || '').slice(0, 90);
}
// (the choices of one question may have a title and a line under it: they are told apart)
const choiceOf = (el) => { const l = el.closest('label'), parts = l ? [...l.querySelectorAll('b, strong, small, span')].filter(x => !x.children.length).map(x => clean(x.textContent)).filter(Boolean) : []; return parts.length > 1 ? parts.join(': ').slice(0, 120) : labelOf(el); };
const TINY = '.time-pick *, .vec-arrow-btn';                 // (the parts of the field of an hour are drawn by ui/timePick.js; the field itself is hidden)
// The name of a field without an id: what the panel calls it, or what the user reads beside it
const nameOf = (el) => { const d = Object.entries(el.dataset).find(([k, v]) => /^[A-Za-z][\w.-]{0,40}$/.test(v) && !/^(numStep|timePick|i18n)/.test(k)); return el.name || (d ? d[1] : Object.keys(el.dataset).find(k => !/^(numStep|timePick|i18n)/.test(k))) || fold(labelOf(el)).slice(0, 40) || 'field'; };
// [{ key, el, label, type, value, options }] of the fields the user can use there now. key: the id, or the name of the group of a radio button.
// all: also the fields without an id, by the name of nameOf (one that comes again has its number: "x#2")
export function controlsOf(root, all = false) {
  const out = [], radios = new Map(), times = new Map();
  for (const el of $$('input, select, textarea', root)) {
    if (THEIRS.has(el.id) || el.disabled || ['file', 'hidden', 'password', 'submit', 'button'].includes(el.type) || el.matches(TINY)) continue;
    const seen = el.type === 'time' ? el.parentElement : el;
    if (all ? !seen.checkVisibility({ visibilityProperty: true }) : hiddenIn(seen, root)) continue;
    if (el.type === 'radio') {
      if (!radios.has(el.name)) { const r = { key: el.name || 'choice', el: [], label: '', type: 'choice', value: '', options: [] }; radios.set(el.name, r); out.push(r); }
      const r = radios.get(el.name);
      r.el.push(el); r.options.push([el.value, choiceOf(el)]);
      if (el.checked) r.value = el.value;
    } else if (el.id || all) {
      const name = el.id || nameOf(el), n = (times.get(name) || 0) + 1;
      times.set(name, n);
      out.push({ key: n > 1 ? `${name}#${n}` : name, el, label: labelOf(el), type: el.type === 'checkbox' ? 'yes' : el.tagName === 'SELECT' ? 'choice' : el.type === 'range' || el.type === 'number' ? 'number' : 'text',
        value: el.type === 'checkbox' ? el.checked : el.value, options: el.tagName === 'SELECT' ? [...el.options].map(o => [o.value, clean(o.textContent)]) : null, lo: el.min, hi: el.max });
    }
  }
  return out;
}
const LONG = 600;                                             // letters of the value of a field told at once
export const controlText = (c) => `${c.key} = ${JSON.stringify(typeof c.value === 'string' && c.value.length > LONG ? c.value.slice(0, LONG) + '...' : c.value)}${c.label ? ` (${c.label})` : ''}` +
  (c.type === 'choice' ? `: ${c.options.slice(0, 50).map(([v, l]) => (l && l !== v ? `${JSON.stringify(v)} ${l}` : JSON.stringify(v))).join(', ')}${c.options.length > 50 ? ', ...' : ''}` : c.type === 'number' && (c.lo || c.hi) ? (!c.hi ? `: ${c.lo} or more` : !c.lo ? `: up to ${c.hi}` : `: ${c.lo} to ${c.hi}`) : c.type === 'yes' ? ': true or false' : '');
export const controlsText = (root) => controlsOf(root).map(controlText).join('\n');
// { option: value } as the AI gave it, or written as text
export function plainSet(v, where) {
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { /* told below */ } }
  if (v !== undefined && v !== null && (typeof v !== 'object' || Array.isArray(v))) throw new AiError(`${where}: set is { option: value }.`);
  return { ...(v || {}) };
}

// An hour as it is said: "22:00", 22, "10 pm", "22h" -> "22:00"
export function hourOf(v, where) {
  const m = /^(\d{1,2})(?:\s*[:h]\s*(\d{2})?)?\s*(am|pm)?$/i.exec(String(v ?? '').trim()), half = m?.[3]?.toLowerCase(), h = m ? (half ? (+m[1] % 12) + (half === 'pm' ? 12 : 0) : +m[1]) : NaN;
  if (!m || h > 23 || +(m[2] || 0) > 59 || (half && (+m[1] < 1 || +m[1] > 12))) throw new AiError(`${where}: the hour is as "22:00".`);
  return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
}
// A weather by its number (0 to 45) or by a word: "rain"
const WEATHER = { sunny: 1, sun: 1, clear: 1, hot: 0, extrasunny: 0, smog: 2, cloudy: 4, overcast: 4, rain: 8, rainy: 8, storm: 8, thunderstorm: 8, fog: 9, foggy: 9, sandstorm: 19, underwater: 20 };
export const weathersText = () => `The weathers: ${Array.from({ length: 23 }, (_, i) => `${i} ${weatherParts(i).join(' ')}`).join(', ')}; 23 to 45 have no name. Also by a word: ${Object.keys(WEATHER).join(', ')}.`;
export function weatherOf(v, where) {
  const s = String(v ?? '').trim(), w = fold(s);
  if (/^\d+$/.test(s) && +s <= 45) return +s;
  const id = Object.hasOwn(WEATHER, w) ? WEATHER[w] : w.length > 2 ? Array.from({ length: 23 }, (_, i) => i).find(i => fold(weatherParts(i)[1]) === w || fold(weatherParts(i).join('')) === w) : undefined;
  if (id === undefined) throw new AiError(`${where}: there is no weather ${JSON.stringify(v)}. ${weathersText()}`);
  return id;
}

// The option an AI means: by its key, by the key without the name of its menu ("weather": viewWeather), or by what the user reads beside it
function optionOf(root, k, every) {
  const all = controlsOf(root, every), w = fold(k), short = (c, of) => fold(String(c.key).replace(of, '')), MAIN = /^(view|cam|snap|spTest|test|media|ex|import)(?=[A-Z])/;
  for (const is of [(c) => c.key === k, (c) => fold(c.key) === w, (c) => short(c, MAIN) === w, (c) => short(c, /^show(?=[A-Z])/) === w, (c) => fold(c.label) === w, (c) => w.length > 3 && (fold(c.key).includes(w) || fold(c.label).includes(w))]) { const l = all.filter(is); if (l.length === 1) return l[0]; }
  return null;
}
export const hasOption = (root, k) => !!optionOf(root, k);
export const optionId = (root, k) => optionOf(root, k)?.el?.id || '';
// Changes one field as the user does. c: { key, el, label, type, options, lo, hi }
export function setControl(c, v, where) {
  const k = c.key;
  if (/weather$/i.test(k) && c.type !== 'yes') v = String(weatherOf(v, where));
  if (c.type === 'choice') { const o = c.options.find(([x]) => x === String(v)) || c.options.find(([, l]) => l && fold(l) === fold(v)); if (!o) throw new AiError(`${where}: ${k} is one of ${c.options.slice(0, 60).map(([x, l]) => JSON.stringify(x) + (l && l !== x ? ' ' + l : '')).join(', ')}.`); v = o[0]; }
  if (c.type === 'yes' && typeof v !== 'boolean') { if (!['true', 'false'].includes(String(v))) throw new AiError(`${where}: ${k} is true or false.`); v = String(v) === 'true'; }
  if (c.type === 'number' && !(String(v ?? '').trim() !== '' && Number.isFinite(+v) && (!c.lo || +v >= +c.lo) && (!c.hi || +v <= +c.hi))) throw new AiError(`${where}: ${k} is a number from ${c.lo || '...'} to ${c.hi || '...'}.`);
  const el = Array.isArray(c.el) ? c.el.find(e => e.value === String(v)) : c.el;
  if (el.type === 'time') v = hourOf(v, `${where}: ${k}`);
  if (el.type === 'radio') el.checked = true; else if (el.type === 'checkbox') el.checked = v; else el.value = String(v);
  for (const ev of ['input', 'change']) el.dispatchEvent(new Event(ev, { bubbles: true }));
}
// The fields as they are now: a function that puts them back so
export function keepControls(root) {
  const was = $$('input, select, textarea', root).map(el => [el, el.checked, el.value]);
  return () => { for (const [el, on, v] of was) if (el.checked !== on || el.value !== v) { el.checked = on; el.value = v; if (on || el.type !== 'radio') for (const ev of ['input', 'change']) el.dispatchEvent(new Event(ev, { bubbles: true })); } };
}
// Changes fields as the user does: { key: value }
export function setControls(root, values, where, all = false) {
  for (const [k, v] of Object.entries(values || {})) {
    const c = optionOf(root, k, all);                                                    // (one may show or hide another)
    if (!c) throw new AiError(`${where}: there is no option ${JSON.stringify(k)} now. Use it without set, to see them.`);
    setControl(c, v, where);
  }
}
