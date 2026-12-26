// SPDX-License-Identifier: MPL-2.0
// The draft of the AI on disk (compile-sources/ai_drafts.py), written as it grows: when the project is opened again, also after the editor closed or stopped in
// the middle, what the user did not answer yet is there. Its own models, which are only in memory, go along as files. The user chooses it (when.leave).
import { app, postJSON, toast } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { bringHeld, heldNow } from '../ui/customModels.js';
import { followModels, followRetex } from '../editor/ownModels.js';
import { canChange, closeDraft, draftNow, isSetting, onDraft, openDraft } from './draft.js';
import { link } from './link.js';
import { when } from './around.js';

const SOON = 1200;                                // ms after a change
let line = Promise.resolve(), timer = 0, on = null, staying = false;      // on: the project that has a draft on disk, { mode, name }; staying: it closes, and stays on disk
let warned = false;                               // was the user told that it could not be kept? Once, until it can again
const sent = new Set();                           // the files of models already on disk, of the project `on`
const whereOf = (p) => ({ mode: p.mode === 'sp' ? 'sp' : 'mp', name: p.name });
const isOf = (a, b) => a?.mode === b?.mode && a?.name === b?.name;
const later = (fn) => (line = line.then(fn).catch(err => console.warn('AI draft:', err)));
const file = (at, name, body) => fetch('/api/ai/draft_file?' + new URLSearchParams({ ...at, file: name }), { method: 'POST', body });

function drop() {
  const at = on;
  on = null; sent.clear();
  if (at) later(() => postJSON('/api/ai/draft', { do: 'drop', ...at }));
}
function write() {
  clearTimeout(timer); timer = 0;
  const d = draftNow();
  if (!d || when.leave !== 'keep') { if (!staying) drop(); return; }
  if (!d.steps.length) { drop(); return; }
  const at = whereOf(d.live), held = heldNow(), files = held.flatMap(h => Object.entries(h.files).filter(([, b]) => b?.byteLength).map(([k, b]) => [`${h.code}.${k}`, b]));
  if (!isOf(on, at)) { drop(); on = at; }
  const fresh = files.filter(([n]) => !sent.has(n)), body = JSON.stringify({ do: 'keep', ...at, draft: {
    at: Date.now(), shown: d.shown, note: d.note, steps: d.steps, lost: [...d.lost], names: [...d.names], built: [...d.built],
    models: held.map(({ files: f, ...m }) => ({ ...m, files: Object.keys(f).filter(k => f[k]?.byteLength) })),
  } });
  for (const [n] of fresh) sent.add(n);
  later(async () => {
    let kept = 0;
    try { for (const [n, b] of fresh) { if (!(await (await file(at, n, b)).json()).ok) throw new Error('a model of the draft was not kept'); kept++; } }
    catch (err) { for (const [n] of fresh.slice(kept)) sent.delete(n); throw err; }          // (they go again with the next change)
    const ok = await fetch('/api/ai/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then(r => r.json()).then(r => !!r.ok, () => false);
    if (!ok && !warned) toast(t('Não consegui guardar no disco o que a IA está montando. Se o editor fechar antes de você aceitar, isso se perde.'), 'warn', 8000);
    warned = !ok;
  });
}
export function keepSoon() { if (!timer) timer = setTimeout(write, SOON); }
// What is still to be written, before the page goes away
export function keepNow() { if (timer) write(); return line; }

// The project closes, or the control is turned off: the draft leaves the map. Gives what became of it: 'kept', 'gone' or '' (there was none)
export function leaveDraft() {
  const d = draftNow(), some = !!d?.steps.length, keep = some && when.leave === 'keep' && !d.live.deleted;
  if (keep) write(); else if (some) drop();
  staying = true;
  closeDraft();
  staying = false; clearTimeout(timer); timer = 0;
  on = null; sent.clear();
  return keep ? 'kept' : some ? 'gone' : '';
}

// The draft kept for the open project (or for one beside it), back on the map. Gives it, or null
export async function bringBack(p = app.project) {
  if (!p || p.placeholder || !link.on || draftNow()) return null;
  if (timer) write();                                                // (what was thrown away a moment ago is still on the disk)
  const at = whereOf(p), other = () => !canChange(p) || !!draftNow() || !link.on;
  await line;
  const { draft: got } = await postJSON('/api/ai/draft', { do: 'take', ...at }).catch(() => ({}));
  if (!got || other()) return null;
  const giveUp = () => { on = at; closeDraft(); drop(); return null; };
  const own = [];
  for (const m of got.models || []) {
    const files = {};
    for (const k of m.files) { const r = await file(at, `${m.code}.${k}`).catch(() => null); if (r?.ok) files[k] = new Uint8Array(await r.arrayBuffer()); }
    own.push([m, files]);
  }
  if (other()) return null;
  const d = openDraft(p), ids = new Map(), dead = new Set();
  try {
    // (in the draft already: a model of no draft leaves the memory)
    for (const [m, files] of own) {
      const id = Object.keys(files).length === m.files.length ? bringHeld(m, files) : 0;
      if (!id) dead.add(m.id); else if (id !== m.id) ids.set(m.id, id);
    }
    const items = got.steps.flatMap(s => s.items.flatMap(i => [i.before, i.after])), made = items.filter(i => i.data && !isSetting(i.uid)).map(i => i.data);
    if (ids.size) { followModels(made, { ids, mps: new Map() }); for (const i of items) if (i.uid === '@retex') followRetex(i.data.v, { ids }); }
    d.steps = got.steps.map(s => ({ title: s.title, items: s.items.filter(i => !dead.has(i.after.data?.model)) }));     // (a model whose file is gone cannot be drawn)
    d.note = got.note || ''; d.lost = new Map(got.lost); d.names = new Map(got.names); d.built = new Set(got.built);
    d.again();
    if (!d.rows().size) return giveUp();
    d.returned = true;
    if (got.shown) d.show();
    on = at;
    for (const m of got.models || []) for (const k of m.files) sent.add(`${m.code}.${k}`);
    if (ids.size) keepSoon();
    return d;
  } catch (err) { console.warn('AI draft:', err); return giveUp(); }
}

export function setupKeep() {
  onDraft(() => { if (!staying) keepSoon(); });
  app.leaving.add(keepNow);
  app.on('project-renamed', () => { const d = draftNow(); if (d) { d.p.name = d.live.name; write(); } });     // (written again whole, under the new name: the old one leaves with the old file of the project)
}
