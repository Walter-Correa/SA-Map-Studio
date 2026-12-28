// SPDX-License-Identifier: MPL-2.0
// The draft of the AI: a hidden copy of the items of the project, where its commands work. The project of the user is only read. What differs between the
// two is the proposal: the items the AI touched, with how each one was and how it would be. When the user changes the project meanwhile, the draft is made
// again over it; an item both changed stays as the user left it (or as the AI made it, if they chose so: when.both), and is told as a conflict.
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { Project, SETTINGS, copyData, isExtra, settingOf } from '../editor/project.js';
import { AiError } from './link.js';
import { when } from './around.js';

const LISTS = ['objects', 'vehicles', 'actors', 'removed', 'vegRemoved', 'labels', 'pickups', 'gangZones', 'textDraws', 'checkpoints', 'mapIcons', 'spawns', 'races', 'waters', 'areas', 'bounds', 'sequences'];
const MAX_STEPS = 100;

let draft = null;
const told = new Set();
// fn(): the draft changed, began or ended
export function onDraft(fn) { told.add(fn); return () => told.delete(fn); }
// fn(project, title, items, was): the user took these items (snapshots) of the draft into the project; was: the version it had
const takers = new Set();
export const onTaken = (fn) => takers.add(fn);
export const draftChanged = () => { for (const fn of told) fn(); };
export const draftNow = () => draft;

// What is not an item (entrances, streets, sky, cameras...) is in the rows too, one row for each setting: its uid is '@' and its name
export const isSetting = (uid) => uid[0] === '@';
const settingsNow = (p) => Object.fromEntries(SETTINGS.map(k => [k, settingOf(p, k)]));
// All that a project has, as a number to compare two of them
export function signOf(p) {
  const s = JSON.stringify([LISTS.map(k => p[k]), settingsNow(p)]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length}:${h}`;
}
export const snapOf = (p, uid) => (isSetting(uid) ? { uid, kind: uid, data: { v: settingOf(p, uid.slice(1)) } } : p.snapshot(uid));
// Takes these items and settings of a project to how they were, as one step of undo
export function putStep(p, label, items) {
  const of = (yes) => Object.fromEntries(items.filter(i => isSetting(i.uid) && isExtra(i.uid.slice(1)) === yes).map(i => [i.uid.slice(1), i.data.v]));
  p.restoreStep(label, items.filter(i => !isSetting(i.uid)), of(true), of(false));
}

// The TextDraws that keep their place among the others, as the longest run of them in the same order before and after: a new one under them moves them up in the list,
// and that is no change of theirs
function stillOf(was, now) {
  const at = new Map(was.map((o, i) => [o.uid, i])), seq = now.filter(o => at.has(o.uid)), ends = [], back = new Array(seq.length);
  seq.forEach((o, i) => {
    const v = at.get(o.uid);
    let lo = 0, hi = ends.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (at.get(seq[ends[m]].uid) < v) lo = m + 1; else hi = m; }
    back[i] = lo ? ends[lo - 1] : -1; ends[lo] = i;
  });
  const out = new Set();
  for (let i = ends.length ? ends.at(-1) : -1; i >= 0; i = back[i]) out.add(seq[i].uid);
  return out;
}

// A project with items and settings of its own, and the rest shared with this one (which the commands never change)
export function twin(p) {
  const c = Object.assign(Object.create(Project.prototype), p);
  for (const k of LISTS) c[k] = p[k].map(copyData);
  c.listeners = new Set();
  c.applySettings(settingsNow(p));
  c.undoStack = []; c.redoStack = []; c.listeners = new Set(); c._idx = null;
  // (each step of a run is what tells what it changed: none of them is thrown away, as the oldest ones of a project are)
  // (nor are people left out in silence: ai/commands.js tells the AI of the limit of the game)
  c.fitNpcs = (items) => items;
  c.pushStep = (op) => { c.undoStack.push(op); c.redoStack.length = 0; };
  return c;
}

// What the user and the AI changed at once in one setting (the entrances, the streets, the sky): each part as whoever changed it left it. mine: of the AI; clash:
// { ai: who wins where both changed the same part, found }. Rows with an id are told apart by it, and with `sets` a list of words is what it has, in any order
const alike = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v), idOf = (v) => (isPlain(v) ? v.uid ?? v.id : undefined);
function mergeParts(was, mine, theirs, clash, sets) {
  if (alike(was, theirs) || alike(mine, theirs)) return mine;
  if (alike(was, mine)) return theirs;
  if ([mine, theirs, was ?? []].every(Array.isArray)) {
    const all = [was ?? [], mine, theirs];
    if (sets && all.every(l => l.every(v => typeof v === 'string'))) return [...theirs.filter(v => mine.includes(v) || !all[0].includes(v)), ...mine.filter(v => !theirs.includes(v) && !all[0].includes(v))];
    if (all.every(l => l.every(v => idOf(v) !== undefined))) {
      const [a, b, c] = all.map(l => new Map(l.map(v => [idOf(v), v])));
      return [...new Set([...c.keys(), ...b.keys()])].map(k => mergeParts(a.get(k), b.get(k), c.get(k), clash, sets)).filter(v => v !== undefined);
    }
  } else if ([mine, theirs, was ?? {}].every(isPlain)) {
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = mergeParts(was?.[k], mine[k], theirs[k], clash, sets); if (v !== undefined) out[k] = v; }
    return out;
  }
  clash.found = true;
  return clash.ai ? mine : theirs;
}

const same = (a, b) => (a?.kind || null) === (b?.kind || null) && JSON.stringify(a?.data ?? null) === JSON.stringify(b?.data ?? null);
// (the order of the TextDraws is the order they are drawn in: one that only went over another changed too)
const equal = (a, b) => same(a, b) && (a?.kind !== 'textDraws' || a.at === b.at);

export class Draft {
  constructor(live) {
    this.live = live;
    this.p = twin(live);
    this.base = live.version;
    this.steps = [];                              // [{ title, items: [{ uid, before, after }] }]: what each run of commands did
    this.lost = new Map();                        // uid -> title: items the user changed too, left out of the draft
    this.over = new Set();                        // uids of the items the user changed too, which stay as the AI made them (when.both)
    this.names = new Map();                       // what the AI called what it made -> uids
    this.built = new Set();                       // uids made by a ready builder of the editor, which places each piece itself: they are not checked one by one
    this.note = '';                               // what the AI says about the proposal
    this.shown = false;                           // is it before the user?
    this.good = null;                             // its steps when it was last before the user, for a change they give up
    this.left = false;                            // is it what a cancelled request had made? The next request does not begin with it
    this.returned = false;                          // was it brought back from disk (ai/keep.js)? Until the AI goes on with it
    this.by = '';                                 // the program that makes it
    this.busy = false;                            // commands running: it is not made again under them
    this.count = 0;                               // goes up at each change (what is drawn, the checks)
  }

  // Everything the draft would change: uid -> { uid, kind, before, after, title }
  rows() {
    if (this._rowsAt === this.count) return this._rows;
    const out = new Map();
    for (const s of this.steps) for (const i of s.items) {
      const was = out.get(i.uid);
      if (was) { was.after = i.after; was.title = s.title; } else out.set(i.uid, { uid: i.uid, before: i.before, after: i.after, title: s.title });
    }
    const still = stillOf(this.live.textDraws, this.p.textDraws);
    for (const [uid, r] of out) if (still.has(uid) && same(r.before, r.after)) out.delete(uid);
    for (const [uid, r] of out) { r.kind = r.after.kind || r.before.kind; if (equal(r.before, r.after)) out.delete(uid); }
    this._rowsAt = this.count; this._rows = out;
    return out;
  }

  // Runs fn on the copy as one step. A failure in the middle leaves nothing of it. Gives the uids it touched
  async run(title, fn) {
    const p = this.p, names = new Map(this.names);
    this.was = settingsNow(p);
    p.undoStack.length = 0;
    this.busy = true;
    try { await fn(p); if (draft !== this) throw new AiError('The user closed the draft meanwhile. Call editor_status.'); } catch (err) { this.back(); this.names = names; throw err; } finally { this.busy = false; }
    return this.keep(title);
  }
  back() { while (this.p.undoStack.length) this.p.undo(); this.p.applySettings(this.was); this.p.redoStack.length = 0; }
  // What was done to the copy since the last step becomes a step. Gives the uids it touched
  keep(title) {
    const items = new Map();
    for (const op of this.p.undoStack) for (const b of op.before) if (!items.has(b.uid)) items.set(b.uid, b);
    this.p.undoStack.length = 0;
    for (const [k, v] of Object.entries(this.was)) if (JSON.stringify(v) !== JSON.stringify(settingOf(this.p, k))) items.set('@' + k, { uid: '@' + k, kind: '@' + k, data: { v } });
    const list = [...items].map(([uid, before]) => ({ uid, before, after: snapOf(this.p, uid) })).filter(i => !equal(i.before, i.after));
    if (!list.length) return [];
    this.steps.push({ title, items: list });
    if (this.steps.length > MAX_STEPS) this.join();
    this.changed();
    return list.map(i => i.uid);
  }
  // The two oldest steps become one (they can no longer be undone apart)
  join() {
    const [a, b] = this.steps, items = new Map(a.items.map(i => [i.uid, { ...i }]));
    for (const i of b.items) { const was = items.get(i.uid); if (was) was.after = i.after; else items.set(i.uid, { ...i }); }
    this.steps.splice(0, 2, { title: b.title, items: [...items.values()] });
  }
  // Before the user, as a proposal
  show() { this.shown = true; this.left = false; this.good = this.steps.map(s => ({ ...s })); }
  // As it was when the user last had it before them
  rewind() { this.steps = this.good.map(s => ({ ...s })); return this.again(); }
  changed() { this.count++; this.shown = this.returned = false; draftChanged(); }
  // Its steps were put in from outside: made again over the project
  again() { this.count++; this.base = -1; return this.follow(); }

  undo() {
    const s = this.steps.pop();
    if (!s) return null;
    putStep(this.p, s.title, s.items.map(i => ({ ...i.before })));
    this.p.undoStack.length = 0;
    this.changed();
    return s;
  }

  // The user changed the project: the same steps over it as it is now
  follow() {
    if (this.busy || this.base === this.live.version) return this;
    const p = twin(this.live), first = new Map();
    // (a TextDraw that only went up in the list is as the user has it now, or gone with theirs)
    for (const s of this.steps) s.items = s.items.filter(i => {
      if (i.after.kind !== 'textDraws' || !i.before.data || !same(i.before, i.after)) return true;
      const now = snapOf(this.live, i.uid);
      if (now.data) { i.before = { ...i.before, data: now.data }; i.after = { ...i.after, data: now.data }; }
      return !!now.data;
    });
    this.base = this.live.version;
    for (const r of this.rows().values()) first.set(r.uid, r);
    const lost = new Set();
    for (const [uid, r] of first) {
      const now = snapOf(this.live, uid);
      if (same(now, r.before)) continue;
      if (isSetting(uid)) {
        const clash = { ai: when.both === 'ai', found: false }, was = r.before.data.v;
        let last = now;
        for (const s of this.steps) for (const i of s.items) if (i.uid === uid) { i.before = last; last = i.after = { ...i.after, data: { v: mergeParts(was, i.after.data.v, now.data.v, clash, uid === '@list' || uid === '@diagnosis') } }; }
        if (clash.found) { if (clash.ai) this.over.add(uid); else this.lost.set(uid, r.title); }
      } else if (when.both === 'ai' && now.data && !same(now, r.after)) { this.over.add(uid); this.steps.map(s => s.items.find(i => i.uid === uid)).find(Boolean).before = now; }
      else { lost.add(uid); if (!same(now, r.after)) this.lost.set(uid, r.title); }
    }
    // (what hangs on something that is no longer there goes with it)
    for (const s of this.steps) {
      s.items = s.items.filter(i => !lost.has(i.uid));
      if (s.items.length) putStep(p, s.title, s.items.map(i => ({ ...i.after })));
      for (const i of s.items) { const to = i.after.data?.attach?.to; if ((to && !p.find(to)) || (i.after.data?.route && !p.find(i.after.data.route))) { lost.add(i.uid); this.lost.set(i.uid, s.title); } }
    }
    this.steps = this.steps.map(s => ({ ...s, items: s.items.filter(i => !lost.has(i.uid)) })).filter(s => s.items.length);
    for (const uid of lost) if (!isSetting(uid) && p.find(uid) && !this.live.find(uid)) p.deleteItems('', [uid]);
    p.undoStack.length = 0;
    this.p = p;
    this.count++;
    draftChanged();
    return this;
  }
}

function live() {
  if (!app.project || !app.editor || app.editor.project !== app.project) throw new AiError('No project is open in the editor. Ask the user to open one.');
  return app.project;
}

// The draft to change, made when there is none. want: the project it is of; without it, the one it is of already, and the open one for a new draft
export function openDraft(want = null) {
  const open = live(), now = draft?.steps.length && shownProjects().some(e => e.project === draft.live) ? draft : null, p = want || now?.live || open;
  if (now && now.live !== p) throw new AiError(`Your draft is ${ofProject(shownProjects().find(e => e.project === now.live))}, and a draft is of one project. Show it to the user first (proposal), or discard it, and then change ${JSON.stringify(p.name)}.`);
  if (!canChange(p)) throw new AiError(`The user only sees the project ${JSON.stringify(p.name)} now, and it stays as it is. Ask them to make it editable, or to say what to do.`);
  if (draft?.live !== p) { draft = new Draft(p); draftChanged(); }
  return draft.follow();
}
// The user cancelled a request, and begins another one: what was left of the first goes away
export function dropLeft() { if (draft?.left && !draft.shown) closeDraft(); }
// A draft with nothing in it is none: it does not keep the project, nor the other programs, waiting
export function dropEmpty() { if (draft && !draft.busy && !draft.steps.length && !draft.lost.size && !draft.good) closeDraft(); }
export function closeDraft() { if (draft) { draft = null; draftChanged(); } }

// The projects on the map: the open one, and the ones the user shows beside it. [{ project, open, readonly }]. The AI sees all of them. What it makes goes into the
// open one, or into one beside it that the user may change too: a draft is of one project
export const shownProjects = () => [{ project: app.project, open: true, readonly: false }, ...[...(app.editor?.extraProjects?.values() || [])].map(e => ({ project: e.project, open: false, readonly: !!e.readonly }))].filter(e => e.project);
// (the copy a draft works on has the name of its project)
export const others = (p) => shownProjects().filter(e => e.project.name !== p.name);
export const otherOf = (p, uid) => others(p).find(e => e.project.find(uid)) || null;
// The project an item is in: p, or another one on the map (null: none of them)
export const holderOf = (p, uid) => (p.find(uid) ? p : otherOf(p, uid)?.project || null);
export const liveOf = (p) => shownProjects().find(e => e.project.name === p.name)?.project || app.project;
export const canChange = (p) => shownProjects().some(e => e.project === p && !e.readonly);
export const ofProject = (e) => (e.open ? `of the open project ${JSON.stringify(e.project.name)}` : `of the project ${JSON.stringify(e.project.name)}, beside the open one`);
export const howToChange = (e) => (e.readonly ? `The user only sees that project: to change it, ask them if it may be made editable (editor_action projects, do "beside", with editable true), and then call run_commands with project ${JSON.stringify(e.project.name)}.`
  : `To change it, call run_commands with project ${JSON.stringify(e.project.name)}: the user may change it, and so may you.`);
// Items (or names of groups) that p does not have and another project on the map does: the error that says so, or null. Its `other`, when the user may change that
// project: the run is of it, and goes there by itself (runCommands)
export function elsewhere(p, list) {
  const e = others(p).find(q => list.some(u => q.project.find(u) || q.project.objects.some(o => o.group?.name === u)));
  return e ? Object.assign(new AiError(`${list.length === 1 ? JSON.stringify(list[0]) : 'One of these items'} is ${ofProject(e)}. ${howToChange(e)}`), { other: e.readonly ? null : e.project }) : null;
}
// The buildings that are not on the map now: the ones this project removes, and the ones the other projects on the map do
export function hiddenHere(p) {
  const more = others(p).filter(e => e.project.removed.length);
  return more.length ? new Set([p, ...more.map(e => e.project)].flatMap(q => [...hiddenIn(q)])) : hiddenIn(p);
}

// The items of these the user locked or hid in the list of the project (or in the one of its category): they stay as they are. What is only of the draft is free
export function shutOf(p, uids) {
  const ed = app.editor;
  return uids.filter(u => { const o = p.find(u), k = o && p.kindOf(u); return !!o && (ed.listHidden(p, k, o) || ed.listLockedItem(p, k, o)); });
}
export function mustBeFree(p, uids) {
  const shut = shutOf(p, uids);
  if (shut.length) throw new AiError(`The user locked or hid these items, and they stay as they are: ${shut.slice(0, 8).join(', ')}${shut.length > 8 ? ` and ${shut.length - 8} more` : ''}.`);
}

// The project as the AI sees it: with its draft, when there is one
export function seen() {
  const p = live();
  if (draft && !shownProjects().some(e => e.project === draft.live)) closeDraft();
  return draft ? draft.follow().p : p;
}

// The rows that go in with these (all of them when not said): an object goes with what it hangs on, when that is new too, and the points of a race with it
export function takenOf(d, uids = null) {
  const rows = d.rows(), take = new Set(uids ? uids.filter(u => rows.has(u)) : rows.keys());
  const goes = (u) => rows.has(u) && !rows.get(u).after.data, comes = (u) => rows.has(u) && !rows.get(u).before.data;
  // (and nothing stays in the project hanging on what goes, or as a point of a race that is not there)
  for (let n = -1; n !== take.size;) {
    n = take.size;
    for (const uid of take) { const now = rows.get(uid).after.data; if (now?.attach?.to && rows.has(now.attach.to)) take.add(now.attach.to); if (now?.route && comes(now.route)) take.add(now.route); }
    for (const [uid, r] of rows) if (!take.has(uid) && [r.before.data?.attach?.to, r.before.data?.route].some(u => u && take.has(u) && goes(u))) take.add(uid);
  }
  return take;
}

// The TextDraws of the project once these rows are in it, in the order of the draft: the ones that stay out are where the project has them
function orderOf(d, take) {
  const rows = d.rows(), was = d.live.textDraws.map(o => o.uid), out = d.p.textDraws.map(o => o.uid).filter(u => take.has(u) || was.includes(u));
  was.forEach((u, i) => { if (!out.includes(u) && !(rows.has(u) && take.has(u))) out.splice(i ? out.indexOf(was[i - 1]) + 1 : 0, 0, u); });
  return out;
}

// The screen of the player with these rows: the TextDraws in the order they are drawn in
export function screenWith(d, take) { const rows = d.rows(); return orderOf(d, take).map(u => (rows.has(u) && !take.has(u) ? d.live : d.p).find(u)); }

// Puts these rows of the draft (all of them when not said) in the project, as one step of undo. Gives { done: uids, left: uids that conflict }
export function acceptDraft(uids = null, label = '') {
  const d = draft?.follow();
  if (!d) return { done: [], left: [] };
  const rows = d.rows(), take = takenOf(d, uids);
  // (without their places in the lists of the draft: the ones of the project may be other ones)
  const items = [...take].map(u => rows.get(u).after).map(s => ({ uid: s.uid, kind: s.kind, data: s.data && copyData(s.data) })), screen = orderOf(d, take);
  // (the TextDraws have a place in the order they are drawn in)
  for (const i of items) if (i.kind === 'textDraws' && i.data) i.at = screen.indexOf(i.uid);
  const left = [...d.lost.keys()];
  const title = label || t('IA: {0}', d.steps[d.steps.length - 1].title);
  const was = d.live.version;
  if (items.length) { putStep(d.live, title, items); for (const fn of takers) fn(d.live, title, items, was); }
  closeDraft();
  return { done: items.filter(i => i.data).map(i => i.uid), gone: items.filter(i => !i.data).map(i => i.uid), left };
}

// The buildings of the map the project removes, as the streamer counts them: Set of their numbers
const hiddenOf = new WeakMap();
export function hiddenIn(p) {
  const st = app.streamer, was = hiddenOf.get(p), sig = p.version + '|' + p.removed.length;
  if (was?.sig === sig && was.grid === st.grid) return was.set;
  const set = new Set();
  for (const r of p.removed) for (const i of st.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.01), r.model)) set.add(i.index);
  hiddenOf.set(p, { sig, grid: st.grid, set });
  return set;
}
