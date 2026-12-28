// SPDX-License-Identifier: MPL-2.0
// The map that is in the game of the test of the AI: the project as it was when the test began, with what the AI makes in it (its draft, or what the user took
// of it meanwhile). It is a copy: the project of the user stays as it is, and what they change during the test only goes into the game if they chose so. The parts of the
// editor that open the game (ui/singleplayer.js, ui/dialogs.js) and keep it up to date (ui/spLive.js) ask for it with testMap() of ui/gameTest.js.
import { app } from '../ui/common.js';
import { gameTest, lentGame, setTestMap } from '../ui/gameTest.js';
import { MOD_ID_RE, newModId } from '../editor/project.js';
import { liveChanged } from '../ui/spLive.js';
import { draftNow, onDraft, onTaken, putStep, signOf, twin } from './draft.js';
import { when } from './around.js';

let now = null;                                   // { id: the test, live: the project, version: of it, base, draft, count: of the draft, p, mixed: did a change of the user go in? }
let without = new Set();                          // what this opening of the game leaves out, to find what closes it
const copyOf = (items) => items.map(i => ({ ...i, data: i.data && structuredClone(i.data) }));

export function gameMap() {
  const g = gameTest();
  if (!g || !app.project) return app.project;
  if (now?.id !== g.id || now.live !== app.project) {
    now = { id: g.id, live: app.project, version: app.project.version, base: twin(app.project), p: null };
    if (!MOD_ID_RE.test(now.base.modId || '')) now.base.modId = newModId();                // (an older project gets its own when the user makes its mod)
  }
  if (when.edit === 'new' && now.version !== app.project.version) Object.assign(now, { base: Object.assign(twin(app.project), { modId: now.base.modId }), version: app.project.version, p: null, mixed: true });
  const d = draftNow(), mine = d?.live === now.live && d.steps.length ? d : null;
  if (!now.p || now.draft !== mine || now.count !== mine?.count) {
    const p = twin(now.base);
    for (const s of mine?.steps || []) putStep(p, s.title, copyOf(s.items.map(i => i.after)));
    const gone = [...without].filter(u => p.find(u));
    if (gone.length) putStep(p, '', gone.map(uid => ({ uid, kind: p.kindOf(uid), data: null })));
    p.undoStack.length = 0;
    Object.assign(now, { p, draft: mine, count: mine?.count });
  }
  return now.p;
}
setTestMap(gameMap);

// Is what the AI makes now of a project beside the open one? That one does not go into the game
export const besideTest = () => { const d = draftNow(); return !!d?.steps.length && d.live !== app.project; };
// Did the user change the map since the test began? '': no; 'old': the game goes on with the one of the beginning; 'new': the changes went into it
export const userChanged = () => (!gameTest() || !now || now.live !== app.project ? '' : now.mixed ? 'new' : now.version !== app.project.version ? (when.edit === 'new' ? 'new' : 'old') : '');
// The items the next opening leaves out (uids; none: all of the map is in it). Gives how many there are
export function leaveOut(uids) { without = new Set(uids); if (now) now.p = null; const p = gameMap(); return [...without].filter(u => app.project.find(u) && !p.find(u)).length; }
export const leftOut = () => without.size;

// Opened with the map as it is now; and is the one in it (Multiplayer: the server reads the map when it starts) another one since then?
// (the user changing theirs makes the draft again, with the same things in it: that is no other map)
let inGame = null;
const signs = new WeakMap(), signNow = () => { const p = gameMap(); if (!signs.has(p)) signs.set(p, signOf(p)); return signs.get(p); };
export function mapOpened() { inGame = signNow(); }
export const mapOld = () => !!gameTest()?.open && inGame !== signNow();

onTaken((project, title, items, was) => {
  if (!now || now.live !== project) return;
  const same = now.version === was;
  putStep(now.base, title, copyOf(items));
  now.base.undoStack.length = 0;
  if (same) now.version = project.version;                          // (that is no change of the user)
});
onDraft(() => { if (gameTest()) liveChanged(); });
app.on('project-change', () => { if (gameTest()?.open && when.edit === 'new') liveChanged(); });
// (the game that the user took over may come back to the AI, and the test goes on with the same map)
app.on('game-test', ({ what }) => {
  if (!gameTest() && !lentGame()) { now = inGame = null; without = new Set(); }
  if (what === 'back' && gameTest()?.other) { inGame = null; gameTest().other = false; }
});
