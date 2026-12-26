// SPDX-License-Identifier: MPL-2.0
// What the two Test windows share (Multiplayer: dlgTest in dialogs.js; Singleplayer: dlgSpTest in spLive.js): the skin at the top, kept for both
// modes, and the button "Test in editor" (ui/walkTest.js), which starts the walk from the place chosen in the window. Its key starts it from where
// the camera looks, without the window. (The time and the weather of the windows are the ones of the View menu: app.js keeps them the same.)
import { app, $, store, toast } from './common.js';
import { openSkinPicker } from './skinPicker.js';
import { bindNumSteps } from './numStep.js';
import { startWalk, walking } from './walkTest.js';
import { t } from './i18n.js';
import { spSkinOk } from '../editor/project.js';
import { spawnPoint } from './dialogs.js';
import { cameraStart } from './spawnPoint.js';
import { mediaBusy } from './media.js';

const FIELDS = [['#testSkin', '#testSkinPick'], ['#spTestSkin', '#spTestSkinPick']];

export const testSkin = () => Math.max(0, store.get('testSkin', 0) | 0);
// In the game of the Singleplayer only a skin of the game's peds can be the player's (the test keeps CJ for the others)
export const spTestSkin = () => (spSkinOk(testSkin()) ? testSkin() : 0);

function showSkin() {
  const v = testSkin();
  for (const [f] of FIELDS) { const el = $(f); if (el && document.activeElement !== el) el.value = v; }
  const note = $('#spTestSkinNote');
  if (note) note.hidden = spSkinOk(v);
}
function setSkin(v) {
  v = Math.max(0, Math.min(32767, Math.round(+v) || 0));
  store.set('testSkin', v);
  showSkin();
}

export function setupTestCommon() {
  for (const [f, b] of FIELDS) {
    const input = $(f), pick = $(b);
    if (!input) continue;
    input.addEventListener('change', () => setSkin(input.value));
    input.addEventListener('input', () => { const n = $('#spTestSkinNote'); if (n) n.hidden = spSkinOk(+input.value | 0); });
    pick?.addEventListener('click', () => openSkinPicker({ currentSkin: testSkin(), onSelect: (id) => setSkin(id) }));
  }
  for (const d of ['#dlgSpTest', '#dlgTest']) if ($(d)) bindNumSteps($(d));     // (the arrows of the number fields)
  showSkin();
}
export const showTestSkin = showSkin;

// The walk from a start of the window or of the key: { x, y, z (the feet), rz (degrees) }
export function walkFrom(start, { video = false, by = '' } = {}) {
  if (mediaBusy() && !video) return;             // (a photo or a video being made has the camera)
  if (!start || ![start.x, start.y, start.z].every(Number.isFinite)) { toast('Não achei um lugar para começar', 'warn'); return; }
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  startWalk({ start, skin: testSkin(), onSkin: setSkin, by }).catch((e) => toast(t('Não foi possível começar o teste: {0}', e.message || e), 'error', 6000));
}
// The key: from where the camera looks. video: the video of the test starts it (ui/media.js)
export function walkHere(opts) {
  if (walking() || !app.project || !app.gd) return;
  if (app.project.mode === 'sp') walkFrom(cameraStart(), opts);
  else {
    const s = spawnPoint('camera');
    walkFrom(s && { x: s.x, y: s.y, z: s.z - 1, rz: s.a, far: s.far }, opts);
  }
}
