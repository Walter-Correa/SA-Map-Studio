// SPDX-License-Identifier: MPL-2.0
// Singleplayer world settings. Start tab: the spawn point of the player, fixed weather and fixed time of the day. Sky and weather tab
// (ui/skyPanel.js): the day cycle of the game; the window then sits at the right of the map without blocking it, as the code of the export.
// Radar and map tab (ui/radarPanel.js): the pictures of the radar and of the map of the pause menu, in a wider window in the middle.
import { app, $ } from './common.js';
import { showWeathers } from './weather.js';
import { makeWorld } from '../editor/project.js';
import { spawnItem, createSpawn, focusSpawn, cameraSpot } from './spawnPoint.js';
import { showSky, setupSkyPanel } from './skyPanel.js';
import { showRadar, setupRadarPanel } from './radarPanel.js';
import { closePopCycle } from './popCycleDialog.js';

const TABS = ['start', 'sky', 'radar'];

let tab = 'start';

function world() {
  return app.project.world || (app.project.world = makeWorld(null));
}

function render() {
  const w = world();
  const s = spawnItem();
  for (const [id, k] of [['#wsX', 'x'], ['#wsY', 'y'], ['#wsZ', 'z'], ['#wsRot', 'rz']]) { $(id).value = s ? s[k] : ''; $(id).disabled = !s; }
  $('#wsSpawnAdd').hidden = !!s;
  for (const id of ['#wsSpawnMove', '#wsHere', '#wsSpawnDel']) $(id).hidden = !s;
  $('#wsSpawnNote').textContent = s
    ? 'Qualquer jogo salvo que for carregado começa aqui, olhando para onde a seta aponta. Remova o local de spawn para o jogador voltar ao ponto do save.'
    : 'Sem local de spawn, o jogador começa onde o jogo salvo estava.';
  $('#wsWeatherOn').checked = w.weather >= 0;
  $('#wsWeather').value = w.weather >= 0 ? w.weather : 10;
  $('#wsWeather').disabled = w.weather < 0;
  showWeathers();
  $('#wsHourOn').checked = w.hour >= 0;
  $('#wsTime').value = `${String(Math.max(0, w.hour)).padStart(2, '0')}:${String(w.minute || 0).padStart(2, '0')}`;
  $('#wsTime').disabled = w.hour < 0;
}

function save() {
  const w = world();
  const s = spawnItem();
  if (s) {
    const v = (id, d) => (Number.isFinite(parseFloat($(id).value)) ? parseFloat($(id).value) : d);
    const next = { x: v('#wsX', s.x), y: v('#wsY', s.y), z: v('#wsZ', s.z), rz: v('#wsRot', s.rz) % 360 };   // keeps the sign: -30 stays -30
    if (Object.keys(next).some(k => next[k] !== s[k])) { app.project.updateItems('Editar o local de spawn', [s.uid], (o) => Object.assign(o, next)); app.editor.syncAll(); }
  }
  w.weather = $('#wsWeatherOn').checked ? Math.max(0, Math.min(45, parseInt($('#wsWeather').value, 10) || 0)) : -1;
  const [h, m] = ($('#wsTime').value || '10:00').split(':').map(n => parseInt(n, 10) || 0);
  w.hour = $('#wsHourOn').checked ? h : -1;
  w.minute = m;
  app.project.touch('world');
}

// Shows a tab: the Start and the Radar ones in the middle of the screen, blocking the map; the Sky one at its right side, with the map free
function setTab(name) {
  if (!TABS.includes(name)) name = 'start';
  const dlg = $('#dlgWorld'), sky = name === 'sky', radar = name === 'radar';
  tab = name;
  if (sky) closePopCycle();                        // (it takes the same place at the right side)
  for (const b of document.querySelectorAll('#worldTabs [data-world-tab]')) {
    const on = b.dataset.worldTab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  $('#worldStart').hidden = name !== 'start';
  if (dlg.open && dlg.classList.contains('docked') !== sky) dlg.close();
  dlg.classList.toggle('docked', sky);
  dlg.classList.toggle('wide', radar);
  if (name === 'start') render();
  if (!dlg.open) { if (sky) dlg.show(); else dlg.showModal(); }
  showSky(sky);
  showRadar(radar);
}

// Opens the window at a tab (a light zone of the Game zones tab opens the Sky and weather one at its colors)
export function openWorldTab(name) { if (app.project?.mode === 'sp') setTab(name); }

export function initWorldDialog() {
  const dlg = $('#dlgWorld');
  setupSkyPanel();
  setupRadarPanel();
  $('#btnWorld').onclick = () => setTab(tab);
  $('#worldClose').onclick = () => dlg.close();
  // The close event comes after close(): when the window was opened again for the other tab, it is not a real close
  dlg.addEventListener('close', () => { if (!dlg.open) { dlg.classList.remove('docked', 'wide'); showSky(false); showRadar(false); } });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg.classList.contains('docked') && !e.defaultPrevented) dlg.close(); });
  $('#worldTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-world-tab]'); if (b && b.dataset.worldTab !== tab) { setTab(b.dataset.worldTab); b.focus(); } });
  $('#worldTabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const i = TABS.indexOf(tab), next = e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : TABS[(i + (e.key === 'ArrowLeft' ? TABS.length - 1 : 1)) % TABS.length];
    if (next !== tab) setTab(next);
    $(`#worldTabs [data-world-tab="${next}"]`).focus();
  });
  // another project: the window follows it (a Multiplayer one has no World window)
  app.on('project', (p) => { if (dlg.open && p?.mode !== 'sp') dlg.close(); else if (dlg.open && tab === 'start') render(); });
  dlg.addEventListener('change', (e) => { if (e.target.closest('#worldSky, #worldRadar')) return; save(); render(); });
  $('#wsSpawnAdd').onclick = () => { createSpawn(); render(); };
  $('#wsHere').onclick = () => {
    const s = spawnItem();
    if (!s) return;
    app.project.updateItems('Editar o local de spawn', [s.uid], (o) => Object.assign(o, cameraSpot()));
    app.editor.syncAll();
    render();
  };
  $('#wsSpawnDel').onclick = () => {
    const s = spawnItem();
    if (!s) return;
    app.project.deleteItems('Apagar o local de spawn', [s.uid]);
    app.editor.syncAll();
    render();
  };
  $('#wsSpawnMove').onclick = () => focusSpawn();
}
