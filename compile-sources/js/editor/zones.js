// SPDX-License-Identifier: MPL-2.0
// Region of a point, with the names of the game: the main region (Los Santos, Red County...) and the neighborhood or
// place inside it (Ganton, Downtown...). Both come from the GTA folder of the user: the boxes of data/info.zon and their
// names in text/american.gxt. Until they load (or without them) the main region comes from an approximate rule.
import { GameFS } from '../world/gamedata.js';
import { regionOf } from './places.js';
import { t } from '../ui/i18n.js';

// Keys of the big boxes that are the main regions (ROBAD1 is the second box of Tierra Robada, with the same key)
const MAIN_KEYS = new Set(['LA', 'SF', 'VE', 'RED', 'FLINTC', 'WHET', 'BONE', 'ROBAD']);

let mains = [], subs = [], state = 'none';      // none | loading | ok | fail
const listeners = [];

// CRC32 of the key in capitals, without the final inversion: how the game finds a text by its key
const CRC = (() => {
  const tab = new Uint32Array(256);
  for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[i] = c >>> 0; }
  return tab;
})();
export function keyHash(s) {
  let c = 0xffffffff;
  for (const ch of s.toUpperCase()) c = CRC[(c ^ ch.charCodeAt(0)) & 0xff] ^ (c >>> 8);
  return c >>> 0;
}

// The texts of the MAIN table of a GXT of San Andreas: hash -> text
export async function readGxt(fs, path) {
  const head = new DataView(await fs.read(path, 0, 12));
  const bpc = head.getUint16(2, true);
  if (String.fromCharCode(...new Uint8Array(head.buffer, 4, 4)) !== 'TABL') throw new Error('gxt');
  const tablSize = head.getUint32(8, true);
  const tabl = new DataView(await fs.read(path, 12, tablSize));
  const offs = [];
  for (let i = 0; i + 12 <= tablSize; i += 12) offs.push(tabl.getUint32(i + 8, true));
  const main = offs[0];
  const end = Math.min(...offs.filter(o => o > main));
  const buf = await fs.read(path, main, (Number.isFinite(end) ? end : main + 2_000_000) - main);
  const dv = new DataView(buf);
  const keySize = dv.getUint32(4, true);
  const datAt = 8 + keySize + 8;
  const out = new Map();
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < keySize; i += 8) {
    const at = datAt + dv.getUint32(8 + i, true);
    let s = '';
    if (bpc === 16) for (let p = at; p + 1 < bytes.length; p += 2) { const c = dv.getUint16(p, true); if (!c) break; s += String.fromCharCode(c); }
    else for (let p = at; p < bytes.length && bytes[p]; p++) s += String.fromCharCode(bytes[p]);
    out.set(dv.getUint32(12 + i, true), s);
  }
  return out;
}

// Loads the zones once (the sign and the reference points ask again when they are ready)
export async function loadZones() {
  if (state !== 'none') return;
  state = 'loading';
  try {
    const fs = new GameFS('/gta/');
    const [zon, texts] = await Promise.all([fs.text('data/info.zon'), readGxt(fs, 'text/american.gxt')]);
    let inZone = false;
    for (const raw of zon.split(/\r?\n/)) {
      const line = raw.split('#')[0].trim();
      if (/^zone$/i.test(line)) { inZone = true; continue; }
      if (/^end$/i.test(line)) { inZone = false; continue; }
      if (!inZone || !line) continue;
      const f = line.split(',').map(s => s.trim());
      if (f.length < 10) continue;
      const [x1, y1, z1, x2, y2, z2] = f.slice(2, 8).map(Number);
      if (![x1, y1, z1, x2, y2, z2].every(Number.isFinite)) continue;
      const key = f[9];
      const name = (texts.get(keyHash(key)) || '').replace(/~[a-z]~/gi, '').trim();
      if (!name) continue;
      const box = { name, key, x1: Math.min(x1, x2), x2: Math.max(x1, x2), y1: Math.min(y1, y2), y2: Math.max(y1, y2), z1: Math.min(z1, z2), z2: Math.max(z1, z2) };
      box.size = (box.x2 - box.x1) * (box.y2 - box.y1) * (box.z2 - box.z1);
      (MAIN_KEYS.has(key.toUpperCase()) ? mains : subs).push(box);
    }
    subs.sort((a, b) => a.size - b.size);           // the smallest box that has the point is the place the game shows
    state = mains.length ? 'ok' : 'fail';
  } catch {
    mains = []; subs = [];
    state = 'fail';
  }
  for (const fn of listeners) fn();
}
export function onZonesReady(fn) { if (state === 'ok' || state === 'fail') fn(); else listeners.push(fn); }

const inBox = (b, x, y, z) => x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2 && z >= b.z1 && z <= b.z2;

// { main, sub }: the names of the game; sub only when it is not the same name as the main region. Outside the boxes
// (or before they load) the main region is the approximate one, translated (Interior, Mar aberto...)
export function zoneOf(x, y, z = 20) {
  const main = state === 'ok' ? mains.find(b => inBox(b, x, y, z)) : null;
  if (!main) return { main: t(regionOf(x, y, z)), sub: '' };
  const sub = subs.find(b => inBox(b, x, y, z));
  return { main: main.name, sub: sub && sub.name.toLowerCase() !== main.name.toLowerCase() ? sub.name : '' };
}

// "Los Santos - Downtown", or only the main region
export function zoneLabel(x, y, z) {
  const { main, sub } = zoneOf(x, y, z);
  return sub ? `${main} - ${sub}` : main;
}
