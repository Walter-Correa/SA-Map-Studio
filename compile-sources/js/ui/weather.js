// SPDX-License-Identifier: MPL-2.0
// The weathers of the game by their names, beside the fields where the number of one is typed. The names and their order are the ones of the game's own
// data/timecyc.dat. The numbers above the last one (up to 45) have no name: SA-MP takes them, and the game reads colors of other hours for them.
import { $, esc } from './common.js';
import { t, onLanguageChange } from './i18n.js';

const PLACES = [
  ['Los Santos', ['Sol forte', 'Ensolarado', 'Sol forte com poluição', 'Ensolarado com poluição', 'Nublado']],
  ['San Fierro', ['Ensolarado', 'Sol forte', 'Nublado', 'Chuva', 'Neblina']],
  ['Las Venturas', ['Ensolarado', 'Sol forte', 'Nublado']],
  ['Campo', ['Sol forte', 'Ensolarado', 'Nublado', 'Chuva']],
  ['Deserto', ['Sol forte', 'Ensolarado', 'Tempestade de areia']],
  ['Especiais', ["Debaixo d'água", 'Cores extras 1', 'Cores extras 2']],
];
const COUNT = PLACES.reduce((n, [, names]) => n + names.length, 0);
// The place and the name of a weather of the game (0 to 22), in the language of the editor: [place, name]
export function weatherParts(id) {
  let n = id;
  for (const [place, names] of PLACES) { if (n < names.length) return [t(place), t(names[n])]; n -= names.length; }
  return ['', String(id)];
}
// The places with the numbers of their weathers: [[place, [ids]]]
export const weatherPlaces = () => { let id = 0; return PLACES.map(([place, names]) => [t(place), names.map(() => id++)]); };

function options(value) {
  let id = 0;
  const has = value >= 0 && value < COUNT;
  return PLACES.map(([place, names]) => names.map(name => { const n = id++; return `<option value="${n}"${n === value ? ' selected' : ''}>${n} · ${esc(t(place))} · ${esc(t(name))}</option>`; }).join('')).join('')
    + `<option value="" disabled${has ? ' hidden' : ' selected'}>${esc(t('Sem nome no jogo (23 a 45)'))}</option>`;
}

// Puts the list of the weathers after a number field, or brings it up to date when it is there
function pick(input) {
  const own = input.closest('.num-step') || input;           // (a field with arrows keeps them beside it, not over the list)
  let list = own.nextElementSibling;
  if (!list?.matches('select.weather-list')) {
    list = document.createElement('select');
    list.className = 'weather-list';
    list.setAttribute('aria-label', t('Climas do jogo'));
    const box = document.createElement('span');
    box.className = 'weather-pick';
    own.replaceWith(box); box.append(own, list);
    input.addEventListener('input', () => pick(input));
    input.addEventListener('change', () => pick(input));
    list.addEventListener('change', (e) => {
      e.stopPropagation();
      input.value = list.value;
      for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
    });
    list.addEventListener('input', (e) => e.stopPropagation());
  }
  list.innerHTML = options(parseInt(input.value, 10));
  list.disabled = input.disabled;
}

// Every weather field of the page (or of a part of it), after its value was changed by the code
export function showWeathers(root = document) {
  for (const input of root.querySelectorAll('input[data-weather]')) pick(input);
}

export function setupWeathers() {
  showWeathers();
  onLanguageChange(() => showWeathers());
  $('#btnView')?.addEventListener('click', () => showWeathers());
}
