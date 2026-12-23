// SPDX-License-Identifier: MPL-2.0
// The other mods of the player's Modloader folder, put together as the Modloader does when the game opens (Singleplayer). The server
// lists the files of each mod (mods_scan in serve.py); here is what wins and what each file becomes:
// - the mods go in one by one, lower priority first, and inside the same priority the shorter name first, then by letter. What comes
//   later wins;
// - a model, a texture, a collision or a binary IPL wins over the file of the same name of any IMG, wherever it is inside the mod;
// - an IMG takes the place of the one of the game with its name;
// - the files of data/ are found by name. IPL and the ones that are not lists: the last one is used. IDE, gta.dat and water.dat: the
//   only one there is is used as it is, two or more are joined (what one of them took away is gone, what any of them adds stays);
// - an IDE or an IPL out of the folder it has in the game (loose in the mod) goes after the ones in the right folder, whatever the
//   priority, and these go among themselves in the order of the table the Modloader keeps them in (see readOrder);
// - the lines of gta.dat written in a text of a mod count as if they were in gta.dat.
import { decodeText } from '../formats/binary.js';

const DATA = ['.ide', '.ipl', '.dat', '.cfg', '.zon'];
const JOINED = ['data/water.dat'];                         // joined line by line (the IDE files and gta.dat have their own way)
const extOf = (name) => { const i = name.lastIndexOf('.'); return i < 0 ? '' : name.slice(i); };
export const fileName = (path) => path.slice(path.lastIndexOf('/') + 1);
export const normPath = (path) => String(path).replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
const clean = (line) => line.replace(/[#;].*$/, '').replace(/[\s,]+/g, ' ').trim();

export async function scanGameMods() {
  const r = await fetch('/api/sp/mods', { method: 'POST', body: '{}' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// A short name made from the files something comes from (16 letters): a thumbnail of a mod is kept on the disk with it
export function filesKey(entries, extra = '') {
  let a = 0x811c9dc5, b = 0x1000193;
  for (const c of entries.map(e => `${e.img}|${e.offset}|${e.size}|${e.time || 0}`).join(';') + '#' + extra) {
    a = Math.imul(a ^ c.charCodeAt(0), 0x01000193) >>> 0;
    b = Math.imul(b ^ (c.charCodeAt(0) + (a >>> 13)), 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

// The path a file of data/ has in the game, from the one it has in the mod (lower case): what comes from the first data folder on, or the whole of it
export const gamePlace = (rel) => { const i = `/${rel}`.indexOf('/data/'); return i < 0 ? rel : rel.slice(i); };

// Priority first, then the length of the name, then the name; the last one wins
export const installOrder = (a, b) => a.priority - b.priority || a.folder.length - b.folder.length || (a.folder.toLowerCase() < b.folder.toLowerCase() ? -1 : 1);

// The order in which the Modloader goes through the data files of the mods. It keeps them in a hash table (std::unordered_multimap of the
// compiler it was made with), by the path they would have in the game, and goes through it as it is: files that go to a bucket come
// before the others of it (after the ones of the same path), a new bucket goes to the end, and the table is made again when it is full.
// Checked with the game: the files come out in this order in modloader.log, and the last one out of its folder is the one it uses.
// mods: in the order they go in. Returns [{ mod, rel, key }]
const IN_TABLE = new Set(['animgrp', 'ar_stats', 'carcols', 'carmods', 'fistfite', 'gta', 'default', 'melee', 'object', 'ped', 'pedstats', 'plants', 'procobj', 'shopping', 'statdisp',
  'surface', 'surfaud', 'surfinfo', 'water', 'weapon', 'cargrp', 'pedgrp'].map(n => n + '.dat').concat('handling.cfg', 'particle.cfg'));
const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const pathKey = (rel) => rel.toLowerCase().replace(/\//g, '\\');
function hashOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ (text.charCodeAt(i) & 255), 0x01000193) >>> 0;
  return h;
}
export function readOrder(mods) {
  let size = 8, table = new Map(), count = 0;
  const put = (e) => {
    const b = e.hash % size, list = table.get(b);
    if (!list) { table.set(b, [e]); return; }
    const same = list.findLastIndex(x => x.key === e.key);
    list.splice(same + 1, 0, e);
  };
  for (const mod of mods) for (const [rel, , , flag] of [...mod.files].sort((a, b) => byPath(pathKey(a[0]), pathKey(b[0])))) {
    const low = rel.toLowerCase(), ext = extOf(low);
    const key = ext === '.ide' || ext === '.zon' || (ext === '.ipl' && !flag) ? pathKey(gamePlace(low)) : IN_TABLE.has(fileName(low)) ? fileName(low) : null;
    if (!key) continue;
    put({ mod, rel, key, hash: hashOf(key) });
    if (++count > size) {
      const all = [...table.values()].flat();
      size *= size < 512 ? 8 : 2;
      table = new Map();
      all.forEach(put);
    }
  }
  return [...table.values()].flat();
}
// The files of the mods for a path of the game, the one that wins last: { mod, rel }
export function filesAt(order, path) {
  const key = pathKey(path), name = key.slice(key.lastIndexOf('\\') + 1), list = order.filter(e => e.key.slice(e.key.lastIndexOf('\\') + 1) === name);
  return list.filter(e => e.key === key).concat(list.filter(e => e.key !== key));
}

// Joins the lists several mods made of one file of the game. def: key -> line of the game's own file (null: the game has no such file),
// mods: the same of each mod's file. The line fewer mods have wins, and of two with the same number the first
function joinLists(own, mods) {
  const out = new Map(), def = own || new Map();
  // (without a file of the game the Modloader counts the first one twice)
  const votes = own ? mods : [...mods, mods[0]];
  const pick = (key) => {
    const vals = votes.filter(m => m.has(key)).map(m => m.get(key)).filter(v => v !== def.get(key));
    if (!vals.length) return def.get(key);
    const count = (v) => vals.filter(x => x === v).length;
    return vals.reduce((a, b) => (count(b) < count(a) ? b : a));
  };
  for (const key of def.keys()) if (mods.every(m => m.has(key))) out.set(key, pick(key));
  for (const m of mods) for (const key of m.keys()) if (!def.has(key) && !out.has(key)) out.set(key, pick(key));
  return out;
}

const IDE_SECTIONS = new Set(['objs', 'tobj', 'anim', 'cars', 'peds', 'weap', 'hier', 'txdp']);
// The lines of an IDE by the id of the model (or the TXD, for the parents of the TXDs), with their section: the value is "section|line"
function ideLines(text) {
  const out = new Map();
  let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = clean(raw), low = line.toLowerCase();
    if (!line) continue;
    if (low === 'end') section = null;
    else if (!section) { if (/^[a-z0-9]+$/.test(low)) section = low; }
    else if (IDE_SECTIONS.has(section)) { const k = low.split(' ')[0]; out.set(section === 'txdp' ? 'txdp ' + k : k, `${section}|${line.split(' ').join(', ')}`); }
  }
  return out;
}
function ideText(lines) {
  const parts = new Map();
  for (const v of lines.values()) { const i = v.indexOf('|'), s = v.slice(0, i); if (!parts.has(s)) parts.set(s, []); parts.get(s).push(v.slice(i + 1)); }
  return [...parts].map(([s, rows]) => `${s}\n${rows.join('\n')}\nend\n`).join('');
}
const plainLines = (text) => new Map(text.split(/\r?\n/).map(clean).filter(Boolean).map(l => [l.toLowerCase(), l]));

// The mods shown, together. `off`: folders the user turned off in the editor (Set of lower case names)
export class ModLayer {
  constructor(scan, off = new Set()) {
    this.scan = scan;
    this.mods = (scan?.mods || []).filter(m => !m.off && !off.has(m.folder.toLowerCase())).sort(installOrder);
    this.stream = new Map();     // file name -> { img, offset, size, mod, time } of the loose file that wins
    this.archives = new Map();   // name of an IMG -> { path, mod }
    this.data = new Map();       // name of a file of data/ -> [{ path, at, mod }], the winner last
    this.lines = [];             // { mod, line } of gta.dat written in the texts of the mods
    this.notes = new Map();      // folder -> [{ file, why }]: what the game will not load of a mod
    this.used = new Set();       // names of data files that took their place
    for (const m of this.mods) {
      const root = `modloader/${m.folder}/`;
      for (const [rel, size, time, flag] of [...m.files].sort((a, b) => byPath(pathKey(a[0]), pathKey(b[0])))) {
        const low = rel.toLowerCase(), name = fileName(low), ext = extOf(name), path = root + rel;
        if (ext === '.dff' || ext === '.txd' || ext === '.col' || ext === '.ifp' || flag) {
          if (/(^|\/)player[._]img\//.test(low)) continue;                             // clothes of CJ: they go to another archive
          if (!size) { this.note(m.folder, rel, 'empty'); continue; }
          this.stream.set(name, { img: path, offset: 0, size, mod: m.folder, time });
        } else if (ext === '.img') this.archives.set(name, { path, mod: m.folder, time });
        else if (DATA.includes(ext)) {
          if (!this.data.has(name)) this.data.set(name, []);
          this.data.get(name).push({ path, rel, at: gamePlace(low), mod: m.folder, sign: `${size}.${time}` });
        }
      }
      for (const [, lines] of m.dat) for (const line of lines) this.lines.push({ mod: m.folder, line });
    }
  }

  get empty() { return !this.mods.length; }
  note(mod, file, why) { if (!this.notes.has(mod)) this.notes.set(mod, []); this.notes.get(mod).push({ file, why }); }

  // The files of the mods for a path of the game: the ones in the same place, then (a path no other file of the game shares) the others of that name
  filesFor(path, alone = true) {
    const low = normPath(path), list = this.data.get(fileName(low)) || [];
    this.order ||= readOrder(this.mods);
    const turn = (f) => this.order.findIndex(e => e.mod.folder === f.mod && e.rel === f.rel);
    const found = !/\.(ide|ipl|zon)$/.test(low) ? [...list] : list.filter(f => f.at === low).concat(alone ? list.filter(f => f.at !== low).map(f => [turn(f), f]).sort((a, b) => a[0] - b[0]).map(([, f]) => f) : []);
    if (found.length) this.used.add(fileName(low));
    return found;
  }

  // Reads what the game will read: gta.dat and default.dat with the lines of the mods, the IDE files, the place of each IPL. `fs` gets the
  // version in use of each file (fs.over); fs.raw() goes on reading the one of the game
  async prepare(fs) {
    this.origin = new Map();     // path of an IDE -> Map(key -> folder of the mod) or the folder of the only mod that has it
    fs.over = new Map();
    this.gamePaths = new Set();  // what the gta.dat and the default.dat of the game list: a path only the mods have is not asked for in its folder
    const listOf = (text) => text.split(/\r?\n/).map(l => /^(IDE|IPL|IMG)\s+(.+)$/i.exec(clean(l))).filter(Boolean).map(m => ({ kind: m[1].toLowerCase(), path: normPath(m[2]) }));
    const textOf = async (f) => { try { return decodeText(await fs.raw(f.path)); } catch { this.note(f.mod, f.rel, 'unreadable'); return null; } };
    // gta.dat
    for (const path of ['data/default.dat', 'data/gta.dat']) {
      const own = (await fs.rawText(path)) || '', texts = [];
      for (const l of listOf(own)) this.gamePaths.add(l.path);
      for (const f of this.filesFor(path)) { const text = await textOf(f); if (text != null) texts.push(text); }
      const extra = path === 'data/gta.dat' ? this.lines.map(l => l.line) : [];
      if (!texts.length && !extra.length) continue;
      if (texts.length === 1 && !extra.length) { fs.over.set(path, { text: texts[0] }); continue; }
      const def = plainLines(own), lists = texts.map(plainLines);
      if (extra.length) lists.push(new Map([...def, ...plainLines(extra.join('\n'))]));
      fs.over.set(path, { text: [...joinLists(def, lists).values()].join('\r\n') });
    }
    const listed = [];
    for (const path of ['data/default.dat', 'data/gta.dat']) listed.push(...listOf((await fs.tryText(path)) || ''));
    this.paths = new Map(listed.map(l => [fileName(l.path), l.path]));       // file name -> its path, the ones the mods add too
    const same = new Map();
    for (const l of listed) same.set(fileName(l.path), (same.get(fileName(l.path)) || new Set()).add(l.path));
    for (const { kind, path } of listed) {
      if (kind === 'img') { this.used.add(fileName(path)); continue; }
      if (fs.over.has(path)) continue;
      const files = this.filesFor(path, same.get(fileName(path)).size === 1);
      if (!files.length) continue;
      if (kind === 'ipl' || files.length === 1) {
        const f = files[files.length - 1];
        fs.over.set(path, { path: f.path, mod: f.mod, sign: f.sign });
        if (kind === 'ide') this.origin.set(path, f.mod);
        continue;
      }
      const lists = [], whose = [], from = new Map();
      for (const f of files) {
        const text = await textOf(f);
        if (text == null) continue;
        const rows = ideLines(text);
        lists.push(rows);
        whose.push(f.mod);
      }
      if (!lists.length) continue;
      const own = this.gamePaths.has(path) ? await fs.rawText(path) : null;
      const joined = joinLists(own == null ? null : ideLines(own), lists);
      for (const [k, v] of joined) { const i = lists.findIndex(l => l.get(k) === v); if (i >= 0) from.set(k, whose[i]); }
      fs.over.set(path, { text: ideText(joined) });
      this.origin.set(path, from);
    }
    // the other files of data/
    for (const [name, files] of this.data) {
      if (this.used.has(name)) continue;
      const ext = extOf(name), path = 'data/' + name;
      if (ext === '.ide' || ext === '.ipl') { for (const f of files) this.note(f.mod, f.rel, 'unlisted'); continue; }
      const last = files[files.length - 1];
      if (JOINED.includes(path) && files.length > 1) {
        const texts = [];
        for (const f of files) { const text = await textOf(f); if (text != null) texts.push(plainLines(text)); }
        if (texts.length) fs.over.set(path, { text: [...joinLists(plainLines((await fs.rawText(path)) || ''), texts).values()].join('\r\n'), mod: last.mod });
      } else fs.over.set(path, { path: last.path, mod: last.mod, sign: last.sign });
    }
    for (const [name, a] of this.archives) if (!this.used.has(name) && !/^(gta3|gta_int|player|cutscene|cuts|anim|carrec|script)\.img$/.test(name)) this.note(a.mod, a.path.split('/').slice(2).join('/'), 'unlisted');
    return this;
  }

  // The mod a line of an IDE came from ('' when the file is the one of the game)
  originOf(path, key) { const o = this.origin?.get(normPath(path)); return typeof o === 'string' ? o : o?.get(String(key)) || ''; }
}

// Every model id the IDE files of the mods of the folder use, the ones that are off too: an id of the editor never takes one of them.
// The text of each file is kept until the file changes
const ideIds = new Map();        // path -> { sign, ids: [[id, model]] }
export async function modIds(scan, fs) {
  const out = new Map();         // id -> [{ mod, model, file, off }]
  for (const m of scan?.mods || []) {
    for (const [rel, size, time] of m.files) {
      if (!/\.ide$/i.test(rel)) continue;
      const path = `modloader/${m.folder}/${rel}`, sign = `${size}.${time}`;
      let have = ideIds.get(path);
      if (have?.sign !== sign) {
        const ids = [];
        try {
          for (const [k, v] of ideLines(decodeText(await fs.raw(path)))) if (+k > 0) ids.push([+k, (v.split('|')[1].split(', ')[1] || '').toLowerCase()]);
        } catch { /* told with the notes of the mod */ }
        ideIds.set(path, (have = { sign, ids }));
      }
      for (const [id, model] of have.ids) { if (!out.has(id)) out.set(id, []); out.get(id).push({ mod: m.folder, model, file: rel, off: !!m.off }); }
    }
  }
  return out;
}
