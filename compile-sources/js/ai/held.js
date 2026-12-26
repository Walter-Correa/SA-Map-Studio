// SPDX-License-Identifier: MPL-2.0
// The own models the AI makes (a terrain, a building of one piece) while they are only a proposal: in the memory, with no file (holdModel of ui/customModels.js).
// They become files of the project when the user accepts; refused, taken back or failed, nothing is left of them.
import { dropHeld, holdModel } from '../ui/customModels.js';
import { SHADE_DEFAULT } from '../formats/shade.js';
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { pictureFiles } from '../ui/modelBuild.js';
import { modelLibrary } from '../editor/project.js';
import { userFiles } from './files.js';
import { AiError } from './link.js';
import { checkArgs } from './commands.js';
import { draftNow, isSetting, onDraft } from './draft.js';
import { customName, retexModel } from '../editor/ownModels.js';

// What a row of the draft has where an own model can be named: the item, or the textures replaced in the whole map
export const namesIn = (snap) => (!snap?.data ? [] : snap.uid === '@retex' ? (snap.data.v || []).map(r => ({ model: retexModel(r) })) : isSetting(snap.uid) ? [] : [snap.data]);
// The models a step of the draft (or the proposal the user may go back to) names stay; the others leave the memory
function tidyHeld() {
  const d = draftNow();
  dropHeld(d ? [...d.steps, ...(d.good || [])].flatMap(s => s.items.flatMap(i => [...namesIn(i.before), ...namesIn(i.after)])) : []);
}
onDraft(tidyHeld);
export function hold(name, files, opts) {
  const d = draftNow();
  // (its files go into the folder of the open project)
  if (d && d.live !== app.project) throw new AiError(`This makes a model of its own (a terrain, a construction as one model, a picture as a texture), and that is done only in the open project. Open ${JSON.stringify(d.live.name)} for it (editor_action projects), or make it another way.`);
  const got = holdModel(name, files, opts);
  if (!got) throw new AiError('The draft has too many big models of its own. Show what there is to the user first, and go on after they accept it.');
  return got;
}
// Runs what makes models of its own: when it fails, the ones it made go away
export async function holding(fn) { try { return await fn(); } catch (err) { tidyHeld(); throw err; } }

// A picture of the user as a texture for the objects: it is the one of a sign of its own, as in the window of the models. The same picture is made once
const pictures = new Map();              // what the file has and how it was made -> { id, texture }; only the numbers of models, a few bytes each
export async function pictureAsTexture(what, path, { size = 512, full = false } = {}, job) {
  if (!(size >= 32 && size <= 2048)) throw new AiError(`${what}: texture_size goes from 32 to 2048.`);
  const [file] = await userFiles(what, [{ path, kind: 'picture' }], job), mark = new Uint8Array(await crypto.subtle.digest('SHA-1', await file.arrayBuffer())), key = [...mark].map(b => b.toString(16).padStart(2, '0')).join('') + size + full;
  for (const [k, v] of pictures) if (!modelLibrary.models.some(m => m.id === v.id && (m.textures || []).includes(v.texture))) pictures.delete(k);
  if (!pictures.has(key)) {
    const r = await pictureFiles(file, file.name, { name: 'model', width: 2, maxTex: size, format: full ? '8888' : 'dxt', bothWays: true }).catch(() => { throw new AiError(`${what}: ${JSON.stringify(file.name)} could not be read as a picture.`); });
    pictures.set(key, { id: hold(file.name.replace(/\.[^.]+$/, '').slice(0, 60) || t('Imagem'), { dff: r.dff, txd: r.txd, col: r.col }, { textures: r.textures, kind: 'picture', made: false }).id, texture: r.textures[0] });
  }
  const { id, texture } = pictures.get(key);
  return { model: id, txd: customName(id), name: texture };
}

// The light and shadow painted on an own model, from what the AI asks; was: how it is now
export function shadeAsked(v, what, was = null) {
  const std = { ...SHADE_DEFAULT, night: app.project.mode === 'sp', ...(was || {}) };
  if (!v || v === 'false') return null;
  if (typeof v !== 'object') return std;
  checkArgs(`${what}, shade`, { strength: ['number', ''], sun: ['yes', ''], az: ['number', ''], el: ['number', ''] }, v);
  if ((v.strength !== undefined && !(v.strength >= 0 && v.strength <= 100)) || (v.el !== undefined && !(v.el >= 5 && v.el <= 90))) throw new AiError(`${what}, shade: strength goes from 0 to 100, and el from 5 to 90.`);
  return { ...std, ...v, ...(v.az !== undefined ? { az: ((Math.round(v.az) % 360) + 360) % 360 } : {}) };
}
