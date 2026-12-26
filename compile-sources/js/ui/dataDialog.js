// SPDX-License-Identifier: MPL-2.0
// Singleplayer game data of the mod: vehicle handling (merged into handling.cfg by the modloader), the view distance of single models
// and the textures replaced in the whole map. The mod only carries what was changed.
import { app, $, esc, toast } from './common.js';
import { readHandling, readWeapons, handlingValue, weaponValue, weaponFields, weaponLevels, setLine, takesDrawDist, DRAW_DIST, putRetex } from '../editor/gameTables.js';

const FIELDS = [
  ['Massa (kg)', 'number'], ['Massa de giro', 'number'], ['Arrasto', 'number'],
  ['Centro de massa X', 'number'], ['Centro de massa Y', 'number'], ['Centro de massa Z', 'number'],
  ['Submersão (%)', 'number'], ['Tração', 'number'], ['Perda de tração', 'number'], ['Balanço da tração', 'number'],
  ['Marchas', 'number'], ['Velocidade máxima', 'number'], ['Aceleração do motor', 'number'], ['Inércia do motor', 'number'],
  ['Tração (F, R ou 4)', 'text'], ['Combustível (P, D ou E)', 'text'],
  ['Freio', 'number'], ['Balanço do freio', 'number'], ['ABS (0 ou 1)', 'number'], ['Ângulo do volante', 'number'],
  ['Suspensão: força', 'number'], ['Suspensão: amortecimento', 'number'], ['Suspensão: amortecimento em alta', 'number'],
  ['Suspensão: limite superior', 'number'], ['Suspensão: limite inferior', 'number'], ['Suspensão: frente e trás', 'number'], ['Suspensão: anti-mergulho', 'number'],
  ['Distância do banco', 'number'], ['Dano de colisão', 'number'], ['Valor (US$)', 'number'],
  ['Flags do modelo (hex)', 'text'], ['Flags do handling (hex)', 'text'],
  ['Luz da frente', 'number'], ['Luz de trás', 'number'], ['Grupo de animação', 'number'],
];

// weapon.dat: the lines of the game (editor/gameTables.js), and the names of the fields the window changes, by their place in the line
let weaponLines = null;
const WEAPON_LABELS = { 2: 'Alcance do alvo', 3: 'Alcance da arma', 8: 'Balas por pente', 9: 'Dano', 14: 'Nível de stat exigido', 15: 'Precisão', 16: 'Velocidade de movimento' };
let wpCurrent = '';

const loadWeapons = async () => (weaponLines = await readWeapons());

const SKILLS = ['Iniciante', 'Padrão', 'Profissional', 'Policial'];
const wstore = () => app.project.weapons || (app.project.weapons = {});
// The lines the edit applies to: the weapon at the selected level, or at every level when "all levels" is on
const wpKeys = () => ($('#wpAll').checked ? weaponLevels(weaponLines, wpCurrent) : [wpCurrent]);

function weaponNames() {
  const names = new Map();
  for (const k of weaponLines.keys()) { const [p, n] = k.split('|'); names.set(`${p}|${n}`, n); }
  return names;
}

function renderWeapons() {
  const sel = $('#wpName');
  if (!weaponLines) return;
  if (!sel.children.length) sel.innerHTML = [...weaponNames()].map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('');
  const base = sel.value;
  const rows = [...weaponLines.keys()].filter(k => k.startsWith(base + '|'));
  const rowSel = $('#wpRow');
  const keep = rowSel.value;
  rowSel.innerHTML = rows.map(k => { const s = k.split('|')[2]; return `<option value="${esc(k)}">${base.startsWith('$') ? SKILLS[+s] || s : 'Único'}</option>`; }).join('');
  if (rows.includes(keep)) rowSel.value = keep;
  wpCurrent = rowSel.value;
  const parts = wstore()[wpCurrent] || weaponLines.get(wpCurrent);
  const box = $('#wpFields');
  box.replaceChildren();
  if (!parts) return;
  for (const [i] of weaponFields(wpCurrent)) {
    const l = document.createElement('label');
    l.classList.add('door-num');
    const s = document.createElement('span');
    s.textContent = WEAPON_LABELS[i];
    const input = document.createElement('input');
    input.type = 'number'; input.step = 'any'; input.value = parts[i]; input.dataset.wpIndex = i;
    l.append(s, input);
    box.append(l);
  }
  $('#wpReset').disabled = !wpKeys().some(k => wstore()[k]);
  const ul = $('#wpChanged');
  ul.replaceChildren();
  for (const k of Object.keys(wstore())) {
    const [p, n, sk] = k.split('|');
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.classList.add('link-btn'); b.dataset.wpPick = k;
    b.textContent = p === '$' ? `${n} · ${SKILLS[+sk] || sk}` : n;
    li.append(b);
    ul.append(li);
  }
}

let original = null; // handling name -> its 35 values, as the game has them
let current = '';

const loadOriginal = async () => (original = await readHandling());

const store = () => app.project.handling || (app.project.handling = {});
const dists = () => app.project.drawDist || (app.project.drawDist = {});
const retex = () => app.project.retex || (app.project.retex = []);

function renderHandling() {
  const box = $('#hdFields');
  box.replaceChildren();
  if (!current || !original?.has(current)) return;
  const values = store()[current] || original.get(current);
  FIELDS.forEach(([label, kind], i) => {
    const l = document.createElement('label');
    l.classList.add('door-num');
    const s = document.createElement('span');
    s.textContent = label;
    const input = document.createElement('input');
    input.type = kind === 'number' ? 'number' : 'text';
    if (kind === 'number') input.step = 'any';
    input.value = values[i];
    input.dataset.hdIndex = i;
    l.append(s, input);
    box.append(l);
  });
  const changed = !!store()[current];
  $('#hdReset').disabled = !changed;
}

function renderChanged() {
  const ul = $('#hdChanged');
  ul.replaceChildren();
  for (const name of Object.keys(store())) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.classList.add('link-btn'); b.dataset.hdPick = name; b.textContent = name;
    li.append(b);
    ul.append(li);
  }
}

function renderDist() {
  const ul = $('#ddList');
  ul.replaceChildren();
  for (const [id, dist] of Object.entries(dists())) {
    const def = app.gd.models.get(+id);
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.classList.add('sp-mod-name');
    span.textContent = `${def?.name || def?.model || id} · ${id} → ${dist} m`;
    const del = document.createElement('button');
    del.type = 'button'; del.classList.add('btn', 'small', 'danger'); del.dataset.ddDel = id;
    del.innerHTML = '<svg><use href="#i-trash"/></svg>';
    del.append('Remover');
    li.append(span, del);
    ul.append(li);
  }
  if (!ul.children.length) ul.innerHTML = '<li class="ol-empty">Nenhuma distância alterada.</li>';
}

export function renderRetex() {
  const ul = $('#rtList');
  if (!ul) return;
  ul.replaceChildren();
  retex().forEach((r, i) => {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.classList.add('sp-mod-name');
    span.textContent = `${r.txd}/${r.name} → ${r.srcTxd}/${r.srcName}`;
    const del = document.createElement('button');
    del.type = 'button'; del.classList.add('btn', 'small', 'danger'); del.dataset.rtDel = i;
    del.innerHTML = '<svg><use href="#i-trash"/></svg>';
    del.append('Remover');
    li.append(span, del);
    ul.append(li);
  });
  if (!ul.children.length) ul.innerHTML = '<li class="ol-empty">Nenhuma textura trocada no mapa todo.</li>';
}

// A texture replaced for every object that uses it: the texture of the model slot -> the chosen library texture
export function addRetex(txd, name, srcTxd, srcName) {
  putRetex(retex(), txd, name, srcTxd, srcName);
  app.project.touch('retex');
  renderRetex();
}

export function initDataDialog() {
  const dlg = $('#dlgData');
  $('#btnData').onclick = async () => {
    renderChanged(); renderDist(); renderRetex();
    dlg.showModal();
    loadWeapons().then(renderWeapons);
    const map = await loadOriginal();
    const names = $('#hdNames');
    if (map && !names.children.length) names.innerHTML = [...map.keys()].map(n => `<option value="${esc(n)}">`).join('');
    if (!map) toast('Não consegui ler o handling.cfg do jogo', 'warn', 5000);
  };
  $('#dataClose').onclick = () => dlg.close();

  $('#wpName').addEventListener('change', renderWeapons);
  $('#wpRow').addEventListener('change', renderWeapons);
  $('#wpFields').addEventListener('change', (e) => {
    const i = e.target.dataset.wpIndex;
    if (i === undefined || !wpCurrent) return;
    const def = weaponFields(wpCurrent).find(d => d[0] === +i);
    const num = parseFloat(e.target.value);
    const parts = wstore()[wpCurrent] || weaponLines.get(wpCurrent);
    if (!Number.isFinite(num)) { toast('Valor inválido para este campo', 'warn'); e.target.value = parts[i]; return; }
    e.target.value = weaponValue(def[1], num);
    // The player's skill level changes with the game (and an NPC has its own): by default the value goes to every level of the weapon
    for (const key of wpKeys()) setLine(wstore(), weaponLines, key, { [i]: e.target.value });
    app.project.touch('weapons');
    renderWeapons();
  });
  // Reset to the default values: every level of the weapon too, when the option for all levels is on
  $('#wpReset').onclick = () => { for (const k of wpKeys()) delete wstore()[k]; app.project.touch('weapons'); renderWeapons(); };
  $('#wpAll').onchange = () => { $('#wpReset').disabled = !wpKeys().some(k => wstore()[k]); };
  $('#wpChanged').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wp-pick]');
    if (!b) return;
    const k = b.dataset.wpPick;
    $('#wpName').value = k.split('|').slice(0, 2).join('|');
    renderWeapons();
    $('#wpRow').value = k;
    renderWeapons();
  });

  $('#hdName').addEventListener('input', () => {
    const name = $('#hdName').value.trim().toUpperCase();
    if (original?.has(name)) { current = name; renderHandling(); }
  });
  $('#hdFields').addEventListener('change', (e) => {
    const i = e.target.dataset.hdIndex;
    if (i === undefined || !current) return;
    const was = (store()[current] || original.get(current))[i], v = handlingValue(+i, e.target.value);
    if (!v) toast('Valor inválido para este campo', 'warn');
    e.target.value = v || was;
    setLine(store(), original, current, { [i]: e.target.value });
    app.project.touch('handling');
    renderChanged();
    $('#hdReset').disabled = !store()[current];
  });
  $('#hdReset').onclick = () => {
    delete store()[current];
    app.project.touch('handling');
    renderHandling(); renderChanged();
  };
  $('#hdChanged').addEventListener('click', (e) => {
    const b = e.target.closest('[data-hd-pick]');
    if (!b) return;
    current = b.dataset.hdPick;
    $('#hdName').value = current;
    renderHandling();
  });

  // Draw distance of a model: the selected object's model
  $('#ddAdd').onclick = () => {
    const sel = app.editor.selectedObjects();
    const id = sel[0]?.item.model;
    const dist = parseFloat($('#ddDist').value);
    const def = app.gd.models.get(id);
    if (!sel.length || !def) { toast('Selecione um objeto do projeto primeiro', 'warn'); return; }
    if (!takesDrawDist(def)) { toast('Só modelos de objeto comuns têm a distância alterada', 'warn'); return; }
    if (!(dist >= DRAW_DIST.lo)) { toast('A distância mínima é 20 m', 'warn'); return; }
    dists()[id] = Math.min(DRAW_DIST.hi, Math.round(dist));
    app.project.touch('drawDist');
    renderDist();
  };
  $('#ddList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-dd-del]');
    if (!b) return;
    delete dists()[b.dataset.ddDel];
    app.project.touch('drawDist');
    renderDist();
  });
  $('#rtList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rt-del]');
    if (!b) return;
    retex().splice(+b.dataset.rtDel, 1);
    app.project.touch('retex');
    renderRetex();
  });
  app.on('project', () => { current = ''; $('#hdName').value = ''; $('#hdFields').replaceChildren(); });
}
