// SPDX-License-Identifier: MPL-2.0
// The files of the user a command takes by their path: a model, a picture, a file of another mod. The user allows each one, by its name, before it is read; nothing of it is kept here,
// and only the list of what they allowed stays, until the editor closes.
import { esc } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { AiError } from './link.js';
import { askUser } from './ask.js';

const KINDS = { model: ['dff', 'obj', 'gltf', 'glb', 'fbx'], picture: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'], beside: ['txd', 'col', 'mtl', 'bin', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga'],
  nodes: ['dat', 'txt'], radar: ['txd', 'png', 'jpg', 'jpeg', 'bmp', 'webp', 'gif', 'zip', 'img'], sky: ['dat', 'txt'], zones: ['zon', 'ipl', 'dat', 'cs', 'zip', 'txt'], recording: ['rec'], project: ['json'],
  map: ['pwn', 'inc', 'txt', 'map', 'ipl', 'json', 'db', 'zip'] };
const allowed = new Set();
const same = (p) => p.replace(/\//g, '\\').toLowerCase();
export const extOf = (p) => /\.([a-z0-9]+)$/i.exec(p)?.[1].toLowerCase() || '';
export const cleanPath = (p) => String(p || '').trim().replace(/^"|"$/g, '');
// The user allowed this file in another question, which told its whole path
export const trustFile = (p) => allowed.add(same(cleanPath(p)));
export const nameOf = (p) => p.replace(/^.*[\\/]/, '');
export const FILE_ABOUT = 'the path in the computer of the user, as they gave it: "C:/maps/tower.glb". The editor asks them before it reads it';

// A model of another program with the files it uses, which are beside it: { main, files }. more: other paths the user gave; missing(files): the names it still misses
export async function modelFamily(what, path, more, job, missing) {
  const dir = String(path).trim().replace(/^"/, '').replace(/[^\\/]*$/, ''), files = await userFiles(what, [{ path, kind: 'model' }, ...more.map(p => ({ path: p, kind: 'beside' }))], job, dir), main = files[0], tried = new Set();
  const take = async (names) => {
    let some = false;
    for (const n of names.map(nameOf)) {
      if (tried.has(n.toLowerCase()) || !KINDS.beside.includes(extOf(n)) || files.some(f => f.name.toLowerCase() === n.toLowerCase())) continue;
      tried.add(n.toLowerCase());
      for (const at of [dir, dir + 'textures/']) { allowed.add(same(at + n)); const [f] = await userFiles(what, [{ path: at + n, kind: 'beside', optional: true }], job); if (f) { files.push(f); some = true; break; } }
    }
    return some;
  };
  const own = main.name.replace(/\.[^.]+$/, ''), kind = extOf(main.name);
  if (kind === 'dff') await take([own + '.txd', own + '.col']);
  if (kind === 'obj') await take([...(await main.text()).matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)].map(m => m[1]).concat(own + '.mtl'));
  for (let i = 0; i < 3 && await take(await missing(files)); i++);
  return { main, files };
}

// what: the command; list: [{ path, kind: 'model' | 'picture' | 'beside', optional }]. Gives a File for each one (null: an optional one that is not there)
// family: the folder of a model, whose other files it may use too
export async function userFiles(what, list, job, family = '') {
  await allowFiles(what, list, job, family);
  const out = [];
  for (const f of list) {
    job.check();
    const r = await fetch('/api/ai/file', { method: 'POST', body: JSON.stringify({ path: f.path }) });
    if (!r.headers.get('X-User-File')) {
      const j = await r.json().catch(() => ({}));
      if (j.error === 'missing' && f.optional) { out.push(null); continue; }
      throw new AiError(j.error === 'big' ? `${what}: ${nameOf(f.path)} is bigger than 128 MB.` : `${what}: there is no file ${JSON.stringify(f.path)} in the computer of the user. Ask them for the right path.`);
    }
    if (!r.ok) throw new AiError(`${what}: ${nameOf(f.path)} could not be read.`);
    out.push(new File([await r.blob()], nameOf(f.path)));
  }
  return out;
}
// Only the question of the editor (the file is opened by the tool that uses it): the paths of the list become whole and clean
export async function allowFiles(what, list, job, family = '') {
  for (const f of list) {
    f.path = cleanPath(f.path);
    if (!/^[a-z]:[\\/]/i.test(f.path)) throw new AiError(`${what}: ${JSON.stringify(f.path)} is not a whole path, as "C:/maps/tower.glb". Ask the user for it.`);
    if (!KINDS[f.kind].includes(extOf(f.path))) throw new AiError(`${what}: ${JSON.stringify(nameOf(f.path))} is not of a kind it takes: ${KINDS[f.kind].join(', ')}.`);
  }
  const fresh = list.filter(f => !allowed.has(same(f.path)));
  if (fresh.length) {
    const title = fresh.length > 1 ? t('A IA quer ler estes arquivos do seu computador:') : t('A IA quer ler este arquivo do seu computador:');
    const html = esc(title) + fresh.map(f => `<br><b translate="no">${esc(f.path)}</b>`).join('') + (family ? `<br><small>${esc(t('As texturas e os outros arquivos que o modelo usa, na mesma pasta, vão junto.'))}</small>` : '');
    if (!await askUser(what, html, job, { html: true }, [title, ...fresh.map(f => f.path)].join(' '))) throw new AiError(`${what}: the user did not allow the file to be read. Do not ask for it again unless they want it.`);
    for (const f of fresh) allowed.add(same(f.path));
  }
}

// The pixels of a picture, at most `side` on its longer side: { data, width, height }
export async function pixelsOf(file, side) {
  const bmp = await createImageBitmap(file), k = Math.min(1, side / Math.max(bmp.width, bmp.height)), w = Math.max(2, Math.round(bmp.width * k)), h = Math.max(2, Math.round(bmp.height * k));
  const g = new OffscreenCanvas(w, h).getContext('2d');
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  return g.getImageData(0, 0, w, h);
}
