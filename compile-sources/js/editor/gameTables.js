// SPDX-License-Identifier: MPL-2.0
// The tables of data/handling.cfg and data/weapon.dat of the game folder, and the changes a Singleplayer project makes in them (project.handling,
// project.weapons: only the lines that differ from the game's). Used by the Data window and by the AI (ai/gameWorld.js).
let handling = null, weapons = null;            // the promises of the tables (each file is read once)

const lines = (text) => text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
async function gameFile(path) {
  const r = await fetch('/gta/' + path);
  if (!r.ok) throw new Error(path);
  return new Uint8Array(await r.arrayBuffer());
}
const once = (p, forget) => p.catch(() => { forget(); return null; });     // (a file that could not be read is tried again the next time)

// Handling name -> its 35 values, as the game has them; null when the file could not be read
export function readHandling() {
  return handling ||= once((async () => {
    const out = new Map();
    for (const line of lines(new TextDecoder().decode(await gameFile('data/handling.cfg')))) {
      if ('*;%$!^#'.includes(line[0])) continue;
      const parts = line.split(/\s+/);
      if (parts.length === 36) out.set(parts[0].toUpperCase(), parts.slice(1));
    }
    return out;
  })(), () => { handling = null; });
}
// Key ("$|PISTOL|1": prefix, name, skill level) -> the values of the line of weapon.dat (without the prefix); null when it could not be read
export function readWeapons() {
  return weapons ||= once((async () => {
    const bytes = await gameFile('data/weapon.dat'), out = new Map();
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    for (const t of lines(text)) {
      if (t[0] === '#') continue;
      const parts = t.slice(1).trim().split(/\s+/), gun = t[0] === '$';
      if (parts.length < 10 || (gun && parts.length < 25)) continue;
      out.set(`${t[0]}|${parts[0]}|${gun ? parts[13] : '0'}`, parts);
    }
    return out;
  })(), () => { weapons = null; });
}

const INTEGERS = new Set([6, 10, 18, 29, 34]); // submersion, gears, ABS, value, animation group
// What a field of a handling line keeps of a value typed, or '' when it does not take it: the game reads some fields as whole numbers, letters or
// hexadecimal, and anything else would shift the line and crash the game
export function handlingValue(i, raw) {
  raw = String(raw).trim();
  if (INTEGERS.has(i)) return Number.isFinite(parseFloat(raw)) ? String(Math.round(parseFloat(raw))) : '';
  if (i === 14) return /^[FR4]$/i.test(raw) ? raw.toUpperCase() : '';
  if (i === 15) return /^[PDE]$/i.test(raw) ? raw.toUpperCase() : '';
  if (i === 30 || i === 31) return /^[0-9a-f]{1,8}$/i.test(raw) ? raw.toUpperCase() : '';
  return Number.isFinite(Number(raw)) && raw !== '' ? raw : '';
}
// The fields of a weapon the project changes: [place in the line, 'f' (with decimals) | 'i' (whole)]
export const WEAPON_FIELDS = { gun: [[2, 'f'], [3, 'f'], [8, 'i'], [9, 'i'], [14, 'i'], [15, 'f'], [16, 'f']], melee: [[2, 'f'], [3, 'f']] };
export const weaponFields = (key) => WEAPON_FIELDS[key[0] === '$' ? 'gun' : 'melee'];
export const weaponValue = (kind, num) => (kind === 'i' ? String(Math.round(num)) : Number.isInteger(num) ? num.toFixed(1) : String(num));
// The lines of the same weapon at every skill level (the one of the player changes with the game, and an NPC has its own)
export const weaponLevels = (table, key) => { const own = (k) => k.split('|').slice(0, 2).join('|'); return [...table.keys()].filter(k => own(k) === own(key)); };

// A line of a project (changes: project.handling or project.weapons) with some values set: { place: text }. Back to the game's it leaves the project
export function setLine(changes, table, key, set) {
  const was = table.get(key), row = (changes[key] || was).slice();
  for (const [i, v] of Object.entries(set)) row[i] = v;
  if (row.every((v, k) => v === was[k])) delete changes[key]; else changes[key] = row;
}
// The distance a model may be seen from: whole meters; only the plain objects of the map take it
export const DRAW_DIST = { lo: 20, hi: 3000 };
export const takesDrawDist = (def) => def?.type === 'objs';
// A texture replaced for every object that uses it: txd/name -> srcTxd/srcName (list: project.retex)
export function putRetex(list, txd, name, srcTxd, srcName) {
  const same = list.find(r => r.txd === txd && r.name === name);
  if (same) { same.srcTxd = srcTxd; same.srcName = srcName; } else list.push({ txd, name, srcTxd, srcName });
}
