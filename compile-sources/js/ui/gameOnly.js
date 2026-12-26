// SPDX-License-Identifier: MPL-2.0
// What only the editor draws (the marks, the boxes, the lines, the areas...) out of sight, for a picture (ui/media.js) or while the test in the editor
// runs (ui/walkScreen.js): the world, the water, the sky, the items the game draws and what moves with them stay.
import { app } from './common.js';
import { showEffectMarks } from '../world/particlePreview.js';

const GAME_KINDS = new Set(['objects', 'vehicles', 'actors', 'pickups', 'labels', 'checkpoints', 'waters']);   // the items the game draws
// What works while the test runs shows in it too: of the entrances, what the game draws (the pickup, the checkpoint and the text of the Multiplayer; the cone
// of the Singleplayer is of the test itself, ui/walkDoorCones.js)
export const TEST_KINDS = new Set([...GAME_KINDS, 'doors']);

// withMarks: only the interface goes (the manipulator, what shows the items as selected). kinds: the kinds of items that stay. pass() again hides what
// appeared since (a video); restore() shows everything as it was
// (a photo taken during the test puts back only what it hid: the one of the test goes over everything again)
const live = new Set();
// (something else showed them again: the picture of the AI, ai/picture.js)
export const hideAgain = () => { for (const it of live) it.pass(); };
export function gameOnly(withMarks, kinds = GAME_KINDS) {
  const hidden = new Set(), ed = app.editor;
  const hide = (o) => { if (o?.visible) { o.visible = false; hidden.add(o); } };     // (again when the editor showed it again: the manipulator)
  const pass = () => {
    hide(ed.gizmo); hide(ed.hoverBox);           // (the manipulator and the box under the mouse are the interface, never a mark)
    ed.showSelected(false);                      // (nor what shows the items as selected)
    if (withMarks) return;
    showEffectMarks(false);
    for (const c of app.vp.scene.children) {
      if (c.isLight || c.isCamera) continue;
      if (c.name === 'doors' && kinds.has('doors')) { for (const g of c.children) for (const m of g.children) if (!m.userData.inGame) hide(m); continue; }
      if (!c.userData.inGame) { hide(c); continue; }
      if (c === ed.root) for (const n of c.children) if (!kinds.has(n.userData?.kind)) hide(n);
    }
  };
  pass();
  const it = { pass, restore: () => { live.delete(it); showEffectMarks(true); for (const o of hidden) o.visible = true; hidden.clear(); ed.showSelected(true); for (const g of live) g.pass(); } };
  live.add(it);
  return it;
}
