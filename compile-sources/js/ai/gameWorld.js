// SPDX-License-Identifier: MPL-2.0
// The game of the Singleplayer, for the AI: its weather and hour, the colors of the sky, the radar, the zones, the data of the vehicles, weapons and models, and the
// mods of the game. The streets, the water and the ground vegetation are in gameLand.js. Each change goes through what the windows of the editor use.
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { makeWorld } from '../editor/project.js';
import { copyWeather, darkerNight, diffsOf, fogFarther, resetCells, resetField, setField, skyCount, skyTable, warmerSunset } from '../editor/sky.js';
import { FIELD, FIELDS, HOURS, readTimecycFile, WEATHERS } from '../formats/timecyc.js';
import { decodeText } from '../formats/binary.js';
import { skyBase, skyWhy, timecycFilesOf } from '../ui/skyState.js';
import { weatherParts } from '../ui/weather.js';
import { makeRadar, MIN_PIECE, PHOTO_SIZES } from '../editor/radar.js';
import { tileBox, tileName, TILES } from '../formats/radarTiles.js';
import { keepPicture, photoSign, radarInputs, radarMods, radarOf, tilesToMake } from '../ui/radarState.js';
import { modRadarTiles, readRadarFiles, spreadPicture } from '../ui/radarImport.js';
import { photoOfTile } from '../ui/radarPhoto.js';
import { zonesBase } from '../ui/gameZoneState.js';
import * as Z from '../editor/gameZones.js';
import { EFFECTS, GAME_LANGS, GANGS, lightRow, LIMITS, POP_COLUMNS, popRow, POP_SLOTS, POP_TYPES, TUNNEL_BITS } from '../formats/gameZones.js';
import { heightsOf, outlineOf } from '../editor/gameZoneView.js';
import { waterBox } from '../editor/waterModel.js';
import { mergeGameZones, zonesFromFiles } from '../editor/gameZoneImport.js';
import { modsWithZones, zoneFilesFrom, zoneFilesOf, zoneWhy } from '../ui/gameZoneImport.js';
import { modTag } from '../ui/singleplayer.js';
import { DRAW_DIST, handlingValue, putRetex, readHandling, readWeapons, setLine, takesDrawDist, weaponFields, weaponLevels, weaponValue } from '../editor/gameTables.js';
import { beatsEditor, fileAction, mapFiles, modFacts, modIsShown, modsBusy, modScan, modsOfFile, putEditorLast, readModsAgain, showMods } from '../ui/gameMods.js';
import { modelName } from '../editor/diagnosis.js';
import { vehicleName } from '../world/vehicleNames.js';
import { ACTIONS } from './actions.js';
import { COMMANDS } from './commands.js';
import { seen } from './draft.js';
import { FILE_ABOUT, userFiles } from './files.js';
import { keysOf, listOf, placeOf, say, within } from './gameLand.js';
import { AiError, until } from './link.js';
import { num, quoted } from './query.js';
import { texturesReady } from './things.js';

const low = (s) => String(s ?? '').trim().toLowerCase(), fold = (s) => low(s).replace(/[^a-z0-9]/g, '');
const isColor = (f) => f.n === 3;
const hex = (v) => '#' + v.map(k => Math.round(k).toString(16).padStart(2, '0')).join('');

// ------------------------------------------------------------------------------------------------ the weather and the hour
const weatherText = (id) => { if (id >= WEATHERS) return `${id} (no name)`; const [place, name] = weatherParts(id); return `${id} ${place}, ${name}`; };
COMMANDS.set_world = {
  about: 'fixes the weather and the hour of the game of the mod, or leaves them to the game', only: 'sp',
  args: { weather: ['whole', '0 to 45, or -1: it changes by itself, as in the game (game_sky lists them)'], hour: ['whole', '0 to 23, or -1: the time goes on as in the game'],
    minute: ['whole', '0 to 59'] },
  run(c, a) {
    if (a.weather === undefined && a.hour === undefined && a.minute === undefined) throw new AiError('set_world: say weather, hour or both.');
    const was = c.p.world, w = c.p.world = makeWorld({ ...was, weather: within(a.weather, -1, 45, 'weather', true) ?? was.weather, hour: within(a.hour, -1, 23, 'hour', true) ?? was.hour,
      minute: within(a.minute, 0, 59, 'minute', true) ?? was.minute });
    c.note(worldText(w));
    return [];
  },
};
const worldText = (w) => `the weather ${w.weather < 0 ? 'changes as in the game' : `is fixed at ${weatherText(w.weather)}`}, and the time ${w.hour < 0 ? 'goes on as in the game' : `is fixed at ${w.hour}:${String(w.minute || 0).padStart(2, '0')}`}.`;

// ------------------------------------------------------------------------------------------------ the sky
const SKY_IS = {
  amb: 'light on the map', ambObj: 'light on people, vehicles and objects', skyTop: 'top of the sky', skyBottom: 'horizon, and the fog', sunCore: 'the sun',
  sunCorona: 'the glow of the sun', sunSize: '', spriteSize: 'size of the glow of the lamps', spriteBright: 'its strength',
  shadow: 'strength of the shadows', lightShadow: 'of the shadows of lights', poleShadow: 'of the shadows of poles', farClip: 'm: how far is seen', fogStart: 'm: where the fog begins',
  lightOnGround: 'light of the lamps on the ground', clouds: 'low clouds', fluffy: 'bottom of the clouds',
  water: 'color and see-through (4 numbers)', alpha1: 'strength of filter1', filter1: 'a color over all the screen', alpha2: 'strength of filter2', filter2: 'a second one',
  cloudAlpha: 'how much the clouds show', intensityLimit: '', waterFogAlpha: 'fog on the water', dirMult: 'light of the sun',
};
const SKY_FIELDS = FIELDS.filter(f => !f.unused);
const rangeOf = (f) => (isColor(f) ? '"#rrggbb"' : `${f.n > 1 ? f.n + ' numbers ' : ''}${f.lo ?? 0} to ${f.hi ?? 255}`);
const PRESET = { dark_night: darkerNight, less_fog: fogFarther, warm_sunset: warmerSunset };
async function skyOf(name) {
  const b = await skyBase();
  if (!b?.file?.table) throw new AiError(`${name}: the timecyc.dat of the game could not be read (${skyWhy(b?.file?.why || 'missing')}).`);
  return b;
}
function weathersOf(v, name, all) {
  if (v === undefined || v === null) return all;
  if (low(v) === 'all') return Array.from({ length: 21 }, (_, i) => i);
  return [...new Set(listOf(v).map(k => within(k ?? NaN, 0, WEATHERS - 1, `${name}: a weather`, true)))];
}
function hoursOf(v, name) {
  if (v === undefined || v === null || low(v) === 'all') return HOURS.map((_, i) => i);
  return [...new Set(listOf(v).map(h => {
    const i = HOURS.indexOf(h);
    if (i < 0) throw new AiError(`${name}: the game keeps the colors of the hours ${HOURS.join(', ')}, and mixes them in between.`);
    return i;
  }))];
}
// A value of the AI as the table keeps it. how: 'add' and 'times' take any number
function skyValue(f, v, name, how) {
  const free = how !== 'to', bad = () => new AiError(`${name}: ${f.key} is ${free ? `a number${f.n > 1 ? `, or ${f.n} of them` : ''}` : rangeOf(f)}.`);
  if (isColor(f) && typeof v === 'string' && how !== 'times') {
    const m = /^#?([0-9a-f]{6})$/i.exec(v.trim());
    if (!m) throw bad();
    const n = parseInt(m[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  if (f.n > 1) {
    const l = free && typeof v === 'number' ? Array(f.n).fill(v) : v;
    if (!Array.isArray(l) || l.length !== f.n || !l.every(k => Number.isFinite(k) && (free || (k >= (f.lo ?? 0) && k <= (f.hi ?? 255))))) throw bad();
    return l;
  }
  if (!Number.isFinite(v) || (!free && (v < (f.lo ?? 0) || v > (f.hi ?? 255)))) throw bad();
  return v;
}
COMMANDS.sky = {
  about: 'changes the colors of the sky, the light, the clouds, the fog and how far is seen, for each weather and hour of the game. See them with game_sky', only: 'sp',
  args: {
    weathers: ['any', 'the number of one, a list, or "all"'], hours: ['any', `the ones the game keeps: ${HOURS.join(', ')}; one, a list, or "all" (all)`],
    set: ['any', '{ field: value }, as { "skyTop": "#20304a", "farClip": 1200 }'],
    how: ['to|add|times', 'set gives the new value, or is added to what each hour has, or multiplies it, up to what the field takes (to)'],
    copy: ['any', '{ "weather": 3, "hour": 12 }: first takes all the colors of that one (without hour: each hour from the same hour)'],
    preset: ['dark_night|less_fog|warm_sunset', 'ready changes, at the hours each one is for. For more fog: set fogStart and farClip lower, or fix the weather 9 (San Fierro in fog) with set_world'], reset: ['any', 'true: back to the game, or the list of the fields that go back'],
  },
  more: () => 'Fields: ' + SKY_FIELDS.map(f => `${f.key} (${[SKY_IS[f.key], rangeOf(f)].filter(Boolean).join(': ')})`).join('; ') + '.',
  async run(c, a) {
    const name = 'sky', b = (await skyOf(name)).file.table, ws = weathersOf(a.weathers, name, null), hs = hoursOf(a.hours, name), how = a.how || 'to';
    if (!ws) throw new AiError('sky: say weathers: a number, a list, or "all".');
    if (a.set === undefined && !a.copy && !a.preset && !a.reset) throw new AiError('sky: say set, copy, preset or reset.');
    let table = skyTable(b, c.p.timecyc);
    if (a.reset) {
      const fields = a.reset === true ? null : listOf(a.reset).map(k => { if (!Object.hasOwn(FIELD, k)) throw noField(k); return k; });
      for (const w of ws) for (const h of hs) if (fields) for (const k of fields) {
        table = resetField(table, b, w, h, k);
        if (k === 'filter1' || k === 'filter2') table = resetField(table, b, w, h, k === 'filter1' ? 'alpha1' : 'alpha2');
      } else table = resetCells(table, b, w, h);
    }
    if (a.copy) {
      const from = keysOf(a.copy, ['weather', 'hour'], 'sky: copy'), w = within(from.weather, 0, WEATHERS - 1, 'sky: weather of copy', true) ?? null,
        one = from.hour === undefined ? null : hoursOf(from.hour, name)[0], was = table;
      for (const to of ws) {
        if (one === null && hs.length === 8 && w !== null) { table = copyWeather(table, w, to); continue; }
        for (const h of hs) { const src = was[w ?? to][one ?? h]; table = table.map((row, i) => (i === to ? row.map((cell, k) => (k === h ? structuredClone(src) : cell)) : row)); }
      }
    }
    if (a.preset) {
      if (a.hours !== undefined && low(a.hours) !== 'all') throw new AiError('sky: a preset knows its own hours: say it without hours.');
      if (low(a.weathers) === 'all') table = PRESET[a.preset](table, null); else for (const w of ws) table = PRESET[a.preset](table, w);
    }
    if (a.set !== undefined) {
      const set = Object.entries(keysOf(a.set, SKY_FIELDS.map(f => f.key), 'sky: set')).map(([k, v]) => [FIELD[k], skyValue(FIELD[k], v, name, how)]);
      for (const w of ws) for (const h of hs) for (const [f, v] of set) {
        const was = table[w][h][f.key], mix = (x, y) => (how === 'add' ? x + y : how === 'times' ? x * y : y);
        table = setField(table, w, h, f.key, f.n > 1 ? was.map((x, i) => mix(x, v[i])) : mix(was, v));
      }
    }
    c.p.timecyc = diffsOf(b, table);
    c.note(`hours of weathers that are not as in the game: ${skyCount(c.p.timecyc)}.`);
    return [];
  },
};
const noField = (k) => new AiError(`sky: there is no field ${JSON.stringify(k)}. They are: ${SKY_FIELDS.map(f => f.key).join(', ')}.`);

ACTIONS.game_sky = {
  about: 'the fixed weather and hour of the mod, the weathers of the game by number, and the colors of the sky the project changed or the ones of some weathers and hours', only: 'sp',
  look: true,
  args: { weathers: ['any', 'the values of these: a number or a list'], hours: ['any', 'at these hours (all)'], fields: ['any', 'only these fields'] },
  async run(a) {
    const p = seen(), out = [`Now ${worldText(p.world)}`], b = await skyBase(), base = b?.file?.table;
    if (!base) return out.concat('The timecyc.dat of the game could not be read.').join('\n');
    const table = skyTable(base, p.timecyc), show = (f, v) => (isColor(f) ? hex(v) : f.n > 1 ? JSON.stringify(v.map(k => +num(k))) : num(v));
    if (b.mod) out.push(`The colors come from the timecyc.dat of the mod ${quoted(b.mod)}.`);
    if (a.weathers !== undefined) {
      const fields = a.fields === undefined ? SKY_FIELDS : listOf(a.fields).map(k => { if (!Object.hasOwn(FIELD, k)) throw noField(k); return FIELD[k]; });
      for (const w of weathersOf(a.weathers, 'game_sky')) for (const h of hoursOf(a.hours, 'game_sky')) {
        const own = p.timecyc?.[w]?.[HOURS[h]];
        out.push(`${weatherText(w)}, ${HOURS[h]}:00: ` + fields.map(f => `${f.key} ${show(f, table[w][h][f.key])}${own && f.key in own ? ` (game: ${show(f, base[w][h][f.key])})` : ''}`).join(', '));
      }
      return out.join('\n');
    }
    out.push('Weathers: ' + Array.from({ length: WEATHERS }, (_, i) => weatherText(i)).join('; ') + '. Rows of 21 and 22 are not hours: they are the colors of the light zones and of the rooms.');
    const changed = Object.entries(p.timecyc || {}).flatMap(([w, hours]) => Object.entries(hours).map(([h, cell]) => `${w} at ${h}:00 (${Object.keys(cell).join(', ')})`));
    out.push(changed.length ? `Changed by the project (${changed.length}): ${changed.slice(0, 40).join('; ')}${changed.length > 40 ? '; ...' : ''}.` : 'The project changes no colors of the sky.');
    const files = timecycFilesOf();
    if (files.length) out.push(`Other files with colors, for from_mod: ${files.map(f => f.path).join('; ')}.`);
    return out.join('\n');
  },
};

// ------------------------------------------------------------------------------------------------ the radar
// The squares of the arguments: numbers, "changed" (the ones the project changes), "all", or the ones a place touches
function squaresOf(v, inputs) {
  if (low(v) === 'all') return Array.from({ length: TILES }, (_, n) => n);
  if (low(v) === 'changed') return [...inputs.tiles.keys()];
  if (Array.isArray(v) && v.some(k => typeof k !== 'number')) {
    const l = v.every(q => Array.isArray(q)) ? v : null;
    if (!l) throw new AiError('radar: squares is a list of numbers (0 to 143), "changed", "all", or places [[x, y], ...].');
    return [...new Set(l.map(([x, y]) => squareAt(x, y)))];
  }
  return [...new Set(listOf(v).map(n => within(n, 0, TILES - 1, 'radar: a square', true)))];
}
const squareAt = (x, y) => {
  for (let n = 0; n < TILES; n++) {
    const b = tileBox(n);
    if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) return n;
  } throw new AiError(`radar: [${x}, ${y}] is outside the map of the radar (3000 m to each side).`);
};
COMMANDS.radar = {
  about: 'the radar and the map of the pause menu of the mod: draws on them what the project builds, takes away, its new streets and water, in squares of 500 m', only: 'sp',
  args: {
    on: ['yes', 'the mod makes again the squares the project changes'], over: ['game|mod', 'draws over the radar of the game, or over the one of another radar mod (game)'],
    smallest: ['whole', `m: smaller things are not drawn, ${MIN_PIECE.lo} to ${MIN_PIECE.hi} (${MIN_PIECE.def})`], photo_size: ['whole', `pixels of a photo: ${PHOTO_SIZES.join(', ')}`],
    squares: ['any', 'the squares that "use" is for: numbers 0 to 143 (0 is the northwest corner, 12 in each row), places [[x, y], ...], "changed" or "all"'],
    use: ['drawn|keep|photo|picture', 'drawn: made by the editor, in the style of the game. keep: never made again. photo: the map of the editor seen from above. picture: the one of the mod of "mod", or of "file"'],
    mod: ['text', 'the folder of a radar mod of the game (game_radar lists them)'],
    file: ['any', `or one file or several: a picture for all the squares together (the whole map: squares "all"), or radar files (.txd, .img, .zip). ${FILE_ABOUT}`], draw_over: ['yes', 'picture: the changes are drawn over it (true)'],
  },
  async run(c, a) {
    const r = makeRadar(c.p.radar), job = c.job;
    if (!Object.keys(a).length) throw new AiError('radar: say what changes.');
    if (a.on !== undefined) r.on = a.on;
    if (a.over) { if (a.over === 'mod' && !radarMods().length) throw new AiError('radar: no mod of the game changes the radar.'); r.base = a.over; }
    if (a.smallest !== undefined) r.min = within(a.smallest, MIN_PIECE.lo, MIN_PIECE.hi, 'radar: smallest', true);
    if (a.photo_size !== undefined) { if (!PHOTO_SIZES.includes(a.photo_size)) throw new AiError(`radar: photo_size is one of ${PHOTO_SIZES.join(', ')}.`); r.photo = a.photo_size; }
    if (!a.use !== (a.squares === undefined)) throw new AiError('radar: squares and use go together.');
    if (a.use) {
      const inputs = await radarInputs(c.p), list = squaresOf(a.squares, inputs);
      if (!list.length) throw new AiError('radar: the project changes no square.');
      if (a.use === 'drawn') for (const n of list) delete r.tiles[n];
      else if (a.use === 'keep') for (const n of list) r.tiles[n] = { use: 'keep' };
      else if (a.use === 'picture') {
        if (!a.mod === !a.file) throw new AiError('radar: a picture comes from mod or from file (one of them).');
        const mods = radarMods(), m = a.file ? { mod: 'the file' } : mods.find(x => low(x.mod) === low(a.mod));
        if (!m) throw new AiError(mods.length ? `radar: mod is one of ${mods.map(x => quoted(x.mod)).join(', ')}.` : 'radar: no mod of the game changes the radar. A picture of the user comes with file.');
        const pics = a.file ? await picturesOf(listOf(a.file), list, c) : await modRadarTiles(m.mod), mine = list.filter(n => pics.has(n));
        if (!mine.length) throw new AiError(`radar: ${a.file ? m.mod : quoted(m.mod)} has none of these squares.`);
        for (const n of mine) r.tiles[n] = { use: 'image', pic: keepPicture(pics.get(n), 'png'), over: a.draw_over ?? true };
        if (mine.length < list.length) c.note(`${list.length - mine.length} squares are not in ${a.file ? 'the file' : 'this mod'}, and stay as they were.`);
      } else await photos(c, r, list, inputs, job);
    }
    c.p.radar = r;
    const inputs = await radarInputs(c.p), made = tilesToMake(c.p, inputs);
    c.note(r.on || Object.keys(r.tiles).length ? `the mod makes again ${say(made.length, 'square', 'squares')}${made.length ? `: ${made.slice(0, 20).join(', ')}${made.length > 20 ? ', ...' : ''}` : ''}.${!r.on && inputs.tiles.size ? ' The radar is off: what the project builds is not drawn (on: true).' : ''}` : 'the radar stays as in the game.');
    return [];
  },
};
// The squares in the files of the user: Map n -> picture. A picture without the number of a square covers all the ones asked
async function picturesOf(paths, squares, c) {
  const files = await userFiles('radar', paths.map(path => ({ path: String(path), kind: 'radar' })), c.job);
  const got = await readRadarFiles(await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))), out = new Map(got.tiles);
  if (got.loose.length > 1) throw new AiError('radar: only one of the pictures may be without the number of its square in the name (radar05.png).');
  if (got.loose.length) for (const [n, pic] of spreadPicture(got.loose[0].pic, squares)) if (!out.has(n)) out.set(n, pic);
  if (!out.size) throw new AiError('radar: there is no picture of the radar in the file.');
  return out;
}
// What a photo of a square shows of the project (with what stands a little out of it)
function around(p, n) {
  const b = tileBox(n), near = (q) => q.x > b.x0 - 100 && q.x < b.x1 + 100 && q.y > b.y0 - 100 && q.y < b.y1 + 100;
  return JSON.stringify([p.objects.filter(near), p.removed.filter(near), p.waters.filter(w => {
    const q = waterBox(w);
    return q.x1 > b.x0 && q.x0 < b.x1 && q.y1 > b.y0 && q.y0 < b.y1;
  }), p.customModels.length, p.retex]);
}
// A photo shows the map on the screen, where the draft is not: only the squares it does not change
async function photos(c, r, list, inputs, job) {
  if (list.length > 16) throw new AiError('radar: up to 16 photos at a time.');
  const stale = list.filter(n => around(c.p, n) !== around(app.project, n));
  if (stale.length) throw new AiError(`radar: the draft changes the squares ${stale.join(', ')}, and a photo shows only what is in the project. Show the proposal first, and take the photo after the user accepts it.`);
  let stop = false;
  const off = job.onStop(() => { stop = true; });
  try {
    for (const [i, n] of list.entries()) {
      job.say(t('Radar: quadrado {0} de {1}', i + 1, list.length));
      const pic = await photoOfTile(n, r.photo, () => stop);
      job.check();
      if (!pic) throw new AiError('radar: the photo could not be taken.');
      r.tiles[n] = { use: 'photo', pic: keepPicture(pic, 'webp'), sign: photoSign(c.p, n, inputs) };
    }
  } finally { off(); }
}
const countsText = (c) => (c ? [c.built && `${c.built} built or moved`, c.gone && `${c.gone} taken away or moved`, c.roads && `${c.roads} stretches of street`, c.water && `${c.water} pieces of water`].filter(Boolean).join(', ') : '');
ACTIONS.game_radar = {
  about: 'how the mod makes the radar and the map of the menu: its options, the squares the project changes, and the radar mods of the game', only: 'sp', look: true, args: {},
  async run() {
    const p = seen(), r = radarOf(p), inputs = await radarInputs(p), mods = radarMods(), USE = { photo: 'a photo', image: 'a picture', keep: 'kept as it is' };
    const box = (n) => {
      const b = tileBox(n);
      return `${n} (${tileName(n)}, x ${b.x0} to ${b.x1}, y ${b.y0} to ${b.y1})`;
    }, all = [...new Set([...inputs.tiles.keys(), ...Object.keys(r.tiles).map(Number)])].sort((u, v) => u - v);
    return [`Radar ${r.on ? 'on: the mod makes again the squares the project changes' : 'off: as in the game'}. Drawn over ${r.base === 'mod' ? 'the one of another mod' : 'the one of the game'}; smallest thing ${r.min} m; photos of ${r.photo} pixels.`,
      all.length ? 'Squares:' : 'The project changes no square.', ...all.map(n => {
        const s = r.tiles[n], old = s?.use === 'photo' && s.sign && s.sign !== photoSign(p, n, inputs);
        return `  ${box(n)}: ${[countsText(inputs.tiles.get(n)), s ? USE[s.use] + (s.use === 'image' && s.over ? ' with the changes over it' : '') + (old ? ', from before the last changes there' : '') : 'drawn by the editor'].filter(Boolean).join('; ')}`;
      }),
      mods.length ? `Radar mods of the game: ${mods.map(m => `${quoted(m.mod)} (${say(m.tiles.length, 'square', 'squares')})`).join(', ')}.` : 'No mod of the game changes the radar.'].join('\n');
  },
};

// ------------------------------------------------------------------------------------------------ the zones
const ZONE = { name: 'zone', effects: 'cull', sound: 'auzo', light: 'tcyc' }, ZWORD = { zone: 'name', cull: 'effects', auzo: 'sound', tcyc: 'light' };
const EFFECT_IS = { closeCam: 'the camera comes close', stairsCam: 'the camera for stairs', noRain: 'no rain', military: 'military zone, with 4 stars', airResistance: 'air resistance' };
const POP = POP_TYPES.map(low), gangOf = (k) => GANGS.slice(0, 8).findIndex(g => fold(g) === fold(k) || (fold(k).length > 3 && fold(g).includes(fold(k))));
async function zonesOf(name) { const b = await zonesBase(); if (!b?.entries?.length) throw new AiError(`${name}: the zones of the game could not be read.`); return b; }
const ROOM = { nav: 'zones of name', info: 'zones with people', attr: 'zones of effects', tunnel: 'tunnels', mirror: 'mirrors', tcyc: 'zones of light', audioBox: 'zones of sound', audioSphere: 'spheres of sound' };
const canSee = (e) => (e.kind === 'zone' ? e.type === 0 || e.type === 1 : e.kind !== 'cull' || !e.mirror);
const zonePlace = (e) => {
  const o = outlineOf(e), xs = o.map(q => q[0]), ys = o.map(q => q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
function zoneLine(b, z, e) {
  const [z1, z2] = heightsOf(e), s = zonePlace(e), out = [`${e.id} ${ZWORD[e.kind]}${e.added ? ' (new)' : e.edited ? ' (changed)' : ''}`];
  if (e.kind === 'zone') {
    const pop = Z.popOf(b, z, e.name), gangs = pop.gangs.slice(0, 8).map((n, i) => n && `${GANGS[i]} ${n}`).filter(Boolean);
    out.push(`${quoted(Z.nameOf(b, z, e.label))} (${e.name}/${e.label})`, `people ${POP[pop.type]}${pop.own ? ' (changed)' : ''}${pop.dealer ? `, dealers ${pop.dealer}` : ''}${gangs.length ? `, gangs ${gangs.join(', ')}` : ''}`);
  } else if (e.kind === 'cull') {
    const { w, l, rot } = Z.cullShape(e);
    out.push(EFFECTS.filter(f => e.flags & f.bit).map(f => f.key).join(', ') || 'no effect', `middle [${num(e.cx)}, ${num(e.cy)}], ${num(w, 1)} x ${num(l, 1)} m${Math.abs(rot % 90) > 0.05 ? `, turned ${num(rot, 1)}` : ''}`);
  }
  else if (e.kind === 'auzo') out.push(`sound ${e.sound} (${e.name})${e.on ? '' : ', off until a script turns it on'}${e.sphere ? `, sphere of ${num(e.r)} m` : ''}`);
  else {
    const { weather, hour } = lightRow(e.extra);
    out.push(`colors of weather ${weather}, hour ${HOURS[hour]}, strength ${e.strength}%, soft edge ${num(e.falloff)} m${e.farClip ? `, sees ${num(e.farClip)} m` : ''}${e.lod !== 1 ? `, models ${num(e.lod)}x farther` : ''}`);
  }
  return `${out.join(', ')}, x ${num(s.x0)} to ${num(s.x1)}, y ${num(s.y0)} to ${num(s.y1)}, z ${num(z1)} to ${num(z2)}`;
}
ACTIONS.game_zones = {
  about: 'lists the zones of the game: the ones with a name on the screen (and their people, gangs and dealers), with effects, a background sound or a light', only: 'sp', look: true,
  args: { kind: ['name|effects|sound|light', ''], at: ['xy', 'the ones a place is in'], radius: ['number', 'or that come this near it, m'], area: ['area', 'or that touch an area'],
    find: ['text', 'part of the name'], changed: ['yes', 'only what the project changed, made or took away'],
    traffic: ['text', `the people and cars by hour of a kind of zone (${POP.join(', ')})`] },
  async run(a) {
    const b = await zonesOf('game_zones'), p = seen(), z = p.gameZones, all = Z.effectiveZones(b, z), out = [];
    if (a.traffic) return cycleText(b, z, typeOf(a.traffic, 'game_zones: traffic'));
    let list = all.filter(e => canSee(e) && (!a.kind || e.kind === ZONE[a.kind]));
    if (a.changed) list = list.filter(e => e.edited || e.added || (e.kind === 'zone' && (z?.texts?.[String(e.label).toUpperCase()] || z?.pop?.[String(e.name).toUpperCase()])));
    if (a.find) list = list.filter(e => [e.name, e.label, e.kind === 'zone' ? GAME_LANGS.map(l => Z.nameOf(b, z, e.label, l.key)).join(' ') : ''].some(s => low(s).includes(low(a.find))));
    if (a.at || a.area || (!a.find && !a.changed)) {
      const pl = placeOf(a, 'game_zones', 0), r = pl.area ? 0 : pl.r,
        q = pl.area ? { x0: pl.x - pl.r, x1: pl.x + pl.r, y0: pl.y - pl.r, y1: pl.y + pl.r } : { x0: pl.x - r, x1: pl.x + r, y0: pl.y - r, y1: pl.y + r };
      list = list.filter(e => {
        const s = zonePlace(e), [z1, z2] = heightsOf(e);
        return s.x1 >= q.x0 && s.x0 <= q.x1 && s.y1 >= q.y0 && s.y0 <= q.y1 && (pl.z === null || (pl.z >= z1 - 1 && pl.z <= z2 + 1));
      });
      const here = !pl.area && !pl.r && Z.navAt(all, pl.x, pl.y, pl.z);
      if (here) out.push(`The name on the screen there is ${quoted(Z.nameOf(b, z, here.label))} (${here.id}): the smallest zone counts.`);
    }
    const size = (e) => { const s = zonePlace(e); return s.x1 - s.x0 + s.y1 - s.y0; };
    list.sort((u, v) => size(u) - size(v));
    out.push(`Zones: ${list.length}.`, ...list.slice(0, 50).map(e => '  ' + zoneLine(b, z, e)), ...(list.length > 50 ? [`  and ${list.length - 50} more`] : []));
    const gone = Z.goneZones(b, z);
    if (gone.length) out.push(`Taken away by the project: ${gone.slice(0, 30).map(e => `${Z.zoneKey(e)}${e.kind === 'zone' ? ` ${quoted(Z.nameOf(b, null, e.label))}` : ''}`).join(', ')}.`);
    if (Object.keys(z?.cycle || {}).length) out.push(`The project changes the people and cars by hour of: ${[...new Set(Object.keys(z.cycle).map(r => POP[Math.floor(+r / (2 * POP_SLOTS))]))].join(', ')}.`);
    const mods = modsWithZones();
    if (mods.length) out.push(`Mods of the game with zones, for from_mod: ${mods.map(m => quoted(m.mod)).join(', ')}.`);
    if (a.kind === 'sound') out.push(`Sounds the game has: ${[...soundsOf(b)].map(([id, n]) => `${id} ${n}`).join(', ')}.`);
    return out.join('\n');
  },
};
const soundsOf = (b) => {
  const m = new Map();
  for (const e of b.entries) if (e.kind === 'auzo' && !m.has(e.sound)) m.set(e.sound, e.name);
  return new Map([...m].sort((u, v) => u[0] - v[0]));
};
const typeOf = (v, what) => {
  const i = Number.isInteger(v) ? v : POP.findIndex(k => fold(k) === fold(v));
  if (!(i >= 0 && i < POP.length)) throw new AiError(`${what} is one of ${POP.join(', ')}.`);
  return i;
};

COMMANDS.set_zone = {
  about: 'makes, changes, takes away or brings back a zone of the game: its name on the screen, its people and gangs, its effects, its background sound or its light. See them with game_zones',
  only: 'sp',
  args: {
    zone: ['any', 'the id of one, or a list; without it, a new one is made'], kind: ['name|effects|sound|light', 'of a new one'], from: ['xy', 'a corner of its rectangle'],
    to: ['xy', 'the corner across'], z: ['any', '[bottom, top]'], turn: ['number', 'degrees, of a zone of effects'],
    sphere: ['any', '{ "at": [x, y, z], "radius": m }, of a zone of sound'],
    name: ['any', 'the name on the screen, or one for each language { "en": "...", "es": "..." } (en, fr, de, it, es; up to 60 letters; "": the one of the game)'],
    own_name: ['yes', 'gives it a name of its own, when other zones have the same one'],
    people: ['any', `{ "type": one of ${POP.join(', ')}, "dealers": 0 to 255, "gangs": { "Ballas": 0 to 255 } }, or "reset"`],
    effects: ['any', `{ "noRain": true, ... }: ${Object.entries(EFFECT_IS).map(([k, s]) => `${k} (${s})`).join(', ')}`],
    sound: ['whole', 'its number (game_zones with kind sound lists them)'], on: ['yes', 'the sound plays from the start'],
    light: ['any', '{ "weather": 21 or 22, "hour": 0, 5, 6, 7, 12, 19, 20 or 22 (the row of colors of the sky), "strength": 0 to 100 %, "edge": m, "sees": m (0: no change), "models": 0 to 4 times farther }'],
    delete: ['yes', ''], restore: ['yes', 'as in the game again'],
  },
  async run(c, a) {
    const name = 'set_zone', b = await zonesOf(name), tag = modTag(app.project).str;
    let z = c.p.gameZones;
    if (!a.from !== !a.to) throw new AiError(`${name}: from and to go together.`);
    const now = () => Z.effectiveZones(b, z), ids = a.zone === undefined ? [] : listOf(a.zone).map(String), was = Z.zoneCounts(now());
    // (a mod with raised limits may already be over them)
    const keep = () => {
      c.p.gameZones = z;
      const n = Z.zoneCounts(now()), over = Z.overLimits(n).filter(k => n[k] > was[k]);
      if (over.length) throw new AiError(`${name}: the game has no room for one more: it takes ${over.map(k => `${LIMITS[k]} ${ROOM[k]}`).join(', ')}. Take another one away first.`);
    };
    if (a.restore) {
      if (!ids.length) throw new AiError(`${name}: say which zone goes back.`);
      for (const id of ids) {
        const e = b.entries.find(x => Z.zoneKey(x) === id);
        if (!e) throw new AiError(`${name}: ${id} is not a zone of the game${now().some(x => x.id === id) ? ' (it is new: delete takes it away)' : ''}.`);
        z = Z.restoreZone(z, id, b);
        if (e.kind === 'zone') { z = Z.resetPop(z, e.name); for (const { key } of GAME_LANGS) z = Z.setText(z, e.label, key, '', ''); }
      }
      keep(); c.note(`as in the game again: ${ids.join(', ')}.`); return [];
    }
    if (!ids.length) {
      if (!a.kind || (!a.from && !a.sphere)) throw new AiError(`${name}: a new zone needs kind, from and to. To change one say zone.`);
      const kind = ZONE[a.kind], all = now(), ball = a.sphere && ballOf(a.sphere);
      if (ball && kind !== 'auzo') throw new AiError(`${name}: only a zone of sound is a sphere.`);
      if (kind === 'zone' && !a.name) throw new AiError(`${name}: a zone of name needs its name.`);
      if (kind === 'auzo' && a.sound === undefined) throw new AiError(`${name}: say its sound.`);
      if (Z.noRoomFor(kind, all)) throw new AiError(`${name}: the game has no room for one more zone of this kind.`);
      const box = ball ? { x0: ball.x - ball.r, x1: ball.x + ball.r, y0: ball.y - ball.r, y1: ball.y + ball.r } : boxAround(a), x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2;
      await c.land.load([[x, y]], 3, c.job);
      const g = a.from?.[2] ?? c.land.at(x, y)?.z ?? 0,
        r = Z.placeZone(z, all, Z.newZone(kind, box.x0, box.y0, box.x1, box.y1, g), g, tag, kind === 'zone' ? String(typeof a.name !== 'object' ? a.name : a.name.en || Object.values(a.name)[0]).trim().slice(0, 60) : '');
      if (!r) throw new AiError(`${name}: there are no free labels for new zones.`);
      z = r.z; ids.push(r.uid);
    }
    for (const id of ids) {
      const get = () => now().find(e => e.id === id && canSee(e)), e = get();
      if (!e) throw new AiError(`${name}: there is no zone ${JSON.stringify(id)}. The ids come from game_zones.`);
      const needs = (kind, k) => { if (e.kind !== kind) throw new AiError(`${name}: ${k} is for zones of ${ZWORD[kind]}, and ${id} is of ${ZWORD[e.kind]}.`); };
      if (a.delete) {
        if (e.kind === 'cull' && e.flags & TUNNEL_BITS) throw new AiError(`${name}: a tunnel of the game stays.`);
        z = Z.removeZone(z, e, b);
        c.note(`${id} taken away.${e.kind === 'zone' ? ' Its place shows the name of the bigger zone around it.' : ''}`);
        continue;
      }
      const v = {};
      if (a.sphere) { needs('auzo', 'sphere'); const q = ballOf(a.sphere); Object.assign(v, { sphere: true, x: q.x, y: q.y, z: q.z, r: q.r }); }
      else if (a.from && a.zone !== undefined) {
        const q = boxAround(a);
        if (e.kind === 'cull') Object.assign(v, { cx: (q.x0 + q.x1) / 2, cy: (q.y0 + q.y1) / 2 }, Z.cullVectors({ w: q.x1 - q.x0, l: q.y1 - q.y0, rot: a.turn ?? 0 }));
        else Object.assign(v, { x1: q.x0, y1: q.y0, x2: q.x1, y2: q.y1 }, e.kind === 'auzo' && e.sphere ? { sphere: false, z1: Math.round(e.z - e.r), z2: Math.round(e.z + e.r) } : {});
      }
      if (a.turn !== undefined) { needs('cull', 'turn'); if (!v.ax && !v.ay) Object.assign(v, Z.cullVectors({ ...Z.cullShape(e), rot: a.turn })); }
      if (a.z !== undefined) {
        if (!Array.isArray(a.z) || a.z.length !== 2 || !a.z.every(Number.isFinite) || a.z[0] >= a.z[1]) throw new AiError(`${name}: z is [bottom, top].`);
        [v.z1, v.z2] = a.z;
        if (e.kind === 'cull') v.cz = (a.z[0] + a.z[1]) / 2;
      }
      if (a.effects !== undefined) {
        needs('cull', 'effects');
        if (e.flags & TUNNEL_BITS) throw new AiError(`${name}: a tunnel of the game stays as it is.`);
        v.flags = e.flags;
        // (a new one comes with one effect already: only the ones said count)
        if (e.added && a.zone === undefined) v.flags = 0;
        for (const [k, yes] of Object.entries(keysOf(a.effects, Object.keys(EFFECT_IS), `${name}: effects`))) {
          const { bit } = Z.knownEffects.find(f => f.key === k);
          v.flags = (yes ? v.flags | bit : v.flags & ~bit) & 0xFFFF;
        }
        if (!v.flags) c.note(`without any effect the game does not count ${id}.`);
      }
      if (a.sound !== undefined) {
        needs('auzo', 'sound');
        const s = soundsOf(b);
        if (!s.has(a.sound)) throw new AiError(`${name}: sound is one of ${[...s].map(([k, n]) => `${k} ${n}`).join(', ')}.`);
        v.sound = a.sound;
      }
      if (a.on !== undefined) { needs('auzo', 'on'); v.on = a.on; }
      if (e.kind === 'auzo' && a.name !== undefined) v.name = Z.zoneSoundName(a.name) || e.name;
      if (a.light !== undefined) {
        needs('tcyc', 'light');
        const l = keysOf(a.light, ['weather', 'hour', 'strength', 'edge', 'sees', 'models'], `${name}: light`), was = lightRow(e.extra);
        if (l.weather !== undefined || l.hour !== undefined) {
          const w = within(l.weather, 21, 22, `${name}: weather of light`, true) ?? was.weather, h = l.hour === undefined ? was.hour : hoursOf(l.hour, name)[0];
          v.extra = Array.from({ length: 16 }, (_, i) => i).find(i => { const r = lightRow(i); return r.weather === w && r.hour === h; });
        }
        for (const [k, to, hi] of [['strength', 'strength', 100], ['edge', 'falloff', 3000], ['sees', 'farClip', 5000], ['models', 'lod', 4]]) if (l[k] !== undefined) v[to] = within(l[k], 0, hi, `${name}: ${k}`);
      }
      if (Object.keys(v).length) z = Z.setZone(z, e, v);
      if (e.kind === 'zone') {
        if (a.own_name) { const own = Z.ownName(b, z, now(), get(), tag); if (!own) throw new AiError(`${name}: there are no free labels for new zones.`); z = own; }
        if (a.name !== undefined) {
          const label = get().label, key = String(label).toUpperCase(), texts = typeof a.name === 'string' ? { en: a.name } : keysOf(a.name, GAME_LANGS.map(l => l.key), `${name}: name`);
          for (const [l, s] of Object.entries(texts)) {
            if (String(s).length > 60) throw new AiError(`${name}: a name has up to 60 letters.`);
            z = Z.setText(z, label, l, s, b.names.get(key)?.[l] || '');
          }
          const same = now().filter(x => x.kind === 'zone' && x.id !== id && String(x.label).toUpperCase() === key && canSee(x)).length;
          if (same) c.note(`${say(same, 'other zone has', 'other zones have')} the same name, and it changed there too (own_name gives this one its own).`);
        }
        if (a.people !== undefined) z = peopleOf(b, z, e, a.people, name, c);
      } else if (a.people !== undefined || a.own_name || (a.name !== undefined && e.kind !== 'auzo')) needs('zone', a.people !== undefined ? 'people' : 'name');
      const line = get();
      if (line && ids.length < 6) c.note(zoneLine(b, z, line));
    }
    keep();
    return [];
  },
};
function boxAround({ from: p, to: q }) {
  const b = { x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), y0: Math.min(p[1], q[1]), y1: Math.max(p[1], q[1]) };
  if (b.x1 - b.x0 < 1 || b.y1 - b.y0 < 1) throw new AiError('set_zone: this rectangle is too small.');
  return b;
}
function ballOf(v) {
  const s = keysOf(v, ['at', 'radius'], 'set_zone: sphere');
  if (!Array.isArray(s.at) || s.at.length !== 3 || !(s.radius >= 1)) throw new AiError('set_zone: sphere is { "at": [x, y, z], "radius": m }.');
  return { x: s.at[0], y: s.at[1], z: s.at[2], r: s.radius };
}
function peopleOf(b, z, e, v, name, c) {
  if (v === 'reset') return Z.resetPop(z, e.name);
  const o = keysOf(v, ['type', 'dealers', 'gangs'], `${name}: people`);
  if (o.type !== undefined) z = Z.setPop(b, z, e.name, 'type', typeOf(o.type, `${name}: type`));
  if (o.dealers !== undefined) z = Z.setPop(b, z, e.name, 'dealer', within(o.dealers, 0, 255, `${name}: dealers`, true));
  if (o.gangs !== undefined && (!o.gangs || typeof o.gangs !== 'object')) throw new AiError(`${name}: gangs is { "Ballas": 40 }.`);
  for (const [g, n] of Object.entries(o.gangs || {})) {
    const i = gangOf(g);
    if (i < 0) throw new AiError(`${name}: ${JSON.stringify(g)} is not a gang. They are: ${GANGS.slice(0, 8).join(', ')}.`);
    z = Z.setPop(b, z, e.name, i, within(n, 0, 255, `${name}: ${GANGS[i]}`, true));
  }
  if (b.missions.has(String(e.name).toUpperCase())) c.note(`the missions of the game change the people of ${e.name} too.`);
  return z;
}

// The table of the people and cars by hour: rows of 2 hours, on weekdays (0) and weekends (1)
function cycleText(b, z, type) {
  if (!b.cycle?.ok) return 'The popcycle.dat of the game could not be read.';
  const tb = Z.cycleTable(b.cycle.table, z), C = POP_COLUMNS.length,
    out = [`${POP[type]}, by hour. Most people and cars around the player, then the share (%) of each group${b.cycleMod ? ` (from the mod ${quoted(b.cycleMod)})` : ''}:`];
  for (const day of [0, 1]) for (let s = 0; s < POP_SLOTS; s++) {
    const row = popRow(type, day, s);
    out.push(`  ${day ? 'weekend' : 'weekday'} ${s * 2}h: ` + POP_COLUMNS.map((k, i) => [k, tb[row * C + i]]).filter(([, v], i) => i < 2 || v).map(([k, v]) => `${k} ${v}`).join(', ') + (z?.cycle?.[row] ? ' (changed)' : ''));
  }
  return out.join('\n');
}
COMMANDS.zone_traffic = {
  about: 'how many people and cars there are, and of which groups, by the hour, in all the zones with a type of people (business, beach...). See it with game_zones traffic', only: 'sp',
  args: { types: ['any!', 'a type of people of set_zone, a list, or "all"'], days: ['weekdays|weekends|both', 'both'],
    hours: ['any', 'the hours it goes for, as [22, 0, 2] (each one is 2 hours, from an even one), or "all" (all)'],
    set: ['any', '{ "peds": 0 to 255, "cars": 0 to 255, "gang": 0 to 100 %, ... }'], reset: ['yes', 'as in the game'] },
  more: () => `In set: ${POP_COLUMNS.join(', ')}.`,
  async run(c, a) {
    const name = 'zone_traffic', b = await zonesOf(name);
    if (!b.cycle?.ok) throw new AiError(`${name}: the popcycle.dat of the game could not be read.`);
    const types = low(a.types) === 'all' ? POP.map((_, i) => i) : listOf(a.types).map(v => typeOf(v, `${name}: types`)), days = { weekdays: [0], weekends: [1] }[a.days] || [0, 1];
    const slots = a.hours === undefined || low(a.hours) === 'all' ? Array.from({ length: POP_SLOTS }, (_, i) => i) : [...new Set(listOf(a.hours).map(h => Math.floor(within(h, 0, 23, `${name}: an hour`, true) / 2)))];
    const rows = types.flatMap(ty => days.flatMap(d => slots.map(s => popRow(ty, d, s))));
    let z = c.p.gameZones;
    if (!a.set === !a.reset) throw new AiError(`${name}: say set or reset.`);
    if (a.reset) z = Z.resetCycle(z, rows);
    else for (const [k, v] of Object.entries(keysOf(a.set, POP_COLUMNS, `${name}: set`))) {
      const col = POP_COLUMNS.indexOf(k);
      z = Z.setCycle(b.cycle.table, z, rows, col, within(v, 0, col < 2 ? 255 : 100, `${name}: ${k}`, true));
    }
    c.p.gameZones = z;
    c.note(`rows changed: ${rows.length}.`);
    return [];
  },
};

// ------------------------------------------------------------------------------------------------ what other mods have
COMMANDS.from_mod = {
  about: 'brings into the project the colors of the sky or the game zones of another mod: of the game folder, or of a file of the user', only: 'sp',
  args: { what: ['sky|zones!', ''], mod: ['text', 'sky: the path of the file, as game_sky lists it. zones: the folder of the mod, as game_zones lists it'],
    file: ['any', `or one file or several of the user (sky: timecyc.dat; zones: .zon, .ipl, .dat, .cs, .zip). ${FILE_ABOUT}`] },
  async run(c, a) {
    if (!a.mod === !a.file || (a.file && !listOf(a.file).length)) throw new AiError('from_mod: say mod or file (one of them).');
    const own = a.file ? await userFiles('from_mod', listOf(a.file).map(path => ({ path: String(path), kind: a.what })), c.job) : null;
    if (a.what === 'sky' && own) {
      const b = await skyOf('from_mod'), file = readTimecycFile(decodeText(await own[0].arrayBuffer()));
      if (!file.ok) throw new AiError(`from_mod: ${own[0].name} does not serve (${skyWhy(file.why)}).`);
      c.p.timecyc = diffsOf(b.file.table, file.table);
      c.note(`the sky is the one of ${own[0].name}: ${skyCount(c.p.timecyc)} hours of weathers are not as in the game.${file.kind === 'day24' ? ' It is a file of 24 hours: only the 8 the game keeps came in.' : ''}`);
      return [];
    }
    if (a.what === 'sky') {
      const files = timecycFilesOf(), f = files.find(x => low(x.path) === low(a.mod)) || files.find(x => low(x.mod) === low(a.mod));
      if (!f) throw new AiError(files.length ? `from_mod: the files are ${files.map(x => x.path).join('; ')}.` : 'from_mod: the game has no other file of the colors of the sky.');
      const b = await skyOf('from_mod'), text = await app.gd.fs.rawText(f.path), file = text == null ? { ok: false, why: 'missing' } : readTimecycFile(text);
      if (!file.ok) throw new AiError(`from_mod: ${f.path} does not serve (${skyWhy(file.why)}).`);
      c.p.timecyc = diffsOf(b.file.table, file.table);
      c.note(`the sky is the one of ${f.path}: ${skyCount(c.p.timecyc)} hours of weathers are not as in the game.${file.kind === 'day24' ? ' It is a file of 24 hours: only the 8 the game keeps came in.' : ''}`);
      return [];
    }
    const mods = modsWithZones(), m = own ? { mod: own.map(f => f.name).join(', ') } : mods.find(x => low(x.mod) === low(a.mod));
    if (!m) throw new AiError(mods.length ? `from_mod: the mods with zones are ${mods.map(x => quoted(x.mod)).join(', ')}.` : 'from_mod: no mod of the game changes its zones.');
    const { files, missing } = own ? { files: await zoneFilesFrom(own), missing: [] } : await zoneFilesOf(m), r = zonesFromFiles(files, await zonesOf('from_mod')), n = Z.zonesCount(r.zones);
    if (!n) throw new AiError(`from_mod: ${quoted(m.mod)} changes no zone${own ? '' : ', or the editor shows them already (the mod is on the map)'}${r.refused.length ? ` (${r.refused.map(x => `${x.name}: ${zoneWhy(x.why)}`).join('; ')})` : ''}.`);
    c.p.gameZones = mergeGameZones(r.zones, c.p.gameZones);
    c.note(`changes of zones that came in: ${n}.${missing.length ? ` Not read: ${missing.join(', ')}.` : ''}${r.refused.length ? ` Not taken: ${r.refused.map(x => `${x.name} (${zoneWhy(x.why)})`).join('; ')}.` : ''}`);
    return [];
  },
};

// ------------------------------------------------------------------------------------------------ the data of the vehicles, the weapons and the models
// The fields of handling.cfg by their place in the line
const HAND = ['mass', 'turnMass', 'drag', 'centerX', 'centerY', 'centerZ', 'submerged', 'traction', 'tractionLoss', 'tractionBias', 'gears', 'maxSpeed', 'acceleration', 'inertia', 'drive', 'engine', 'brake', 'brakeBias', 'abs', 'steering',
  'suspension', 'damping', 'highSpeedDamping', 'upperLimit', 'lowerLimit', 'suspensionBias', 'antiDive', 'seat', 'damage', 'value', 'modelFlags', 'handlingFlags', 'frontLights',
  'rearLights', 'animGroup'];
const GUN = { 2: 'targetRange', 3: 'range', 8: 'clip', 9: 'damage', 14: 'skillNeeded', 15: 'accuracy', 16: 'moveSpeed' }, LEVEL = ['poor', 'standard', 'pro', 'cop'];
const table = async (read, name) => { const m = await read(); if (!m) throw new AiError(`${name}: this file of the game could not be read.`); return m; };
// The line of handling.cfg of a vehicle: by its name there, its number or its name in the game
function handlingOf(v, lines, name) {
  const key = String(v).trim().toUpperCase();
  if (lines.has(key)) return key;
  const id = Number.isInteger(v) ? v : Array.from({ length: 212 }, (_, i) => i + 400).find(i => fold(vehicleName(i)) === fold(v)),
    of = String(app.gd.models.get(id)?.handling || '').toUpperCase();
  if (!lines.has(of)) throw new AiError(`${name}: ${JSON.stringify(v)} has no handling. Use the name of a vehicle (Infernus), its number, or its line in handling.cfg.`);
  return of;
}
COMMANDS.handling = {
  about: 'changes how the vehicles of a model go, in all the game: speed, acceleration, brakes, grip, weight', only: 'sp',
  args: { vehicles: ['any!', 'the name or the number of a vehicle, or a list'], set: ['any', '{ "maxSpeed": 240, "acceleration": 30, ... } (game_data shows what each one has)'],
    times: ['any', 'or the values multiplied: { "maxSpeed": 1.2 }'], reset: ['yes', 'as in the game'] },
  more: () => `Fields: ${HAND.join(', ')}. drive is F, R or 4 (all wheels), engine P, D or E; the flags are hexadecimal.`,
  async run(c, a) {
    const name = 'handling', lines = await table(readHandling, name), keys = [...new Set(listOf(a.vehicles).map(v => handlingOf(v, lines, name)))];
    if (!a.set && !a.times && !a.reset) throw new AiError(`${name}: say set, times or reset.`);
    c.p.handling ||= {};
    const at = (k) => {
      const i = HAND.findIndex(h => low(h) === low(k));
      if (i < 0) throw new AiError(`${name}: there is no field ${JSON.stringify(k)}. They are: ${HAND.join(', ')}.`);
      return i;
    };
    for (const key of keys) {
      if (a.reset) delete c.p.handling[key];
      const now = c.p.handling[key] || lines.get(key), put = {};
      for (const [k, v] of Object.entries(a.times ? plainOf(a.times, `${name}: times`) : {})) {
        const i = at(k), was = parseFloat(now[i]);
        if (!Number.isFinite(v) || !Number.isFinite(was) || i === 30 || i === 31) throw new AiError(`${name}: ${k} is not multiplied.`);
        put[i] = handlingValue(i, +(was * v).toFixed(4));
      }
      for (const [k, v] of Object.entries(a.set ? plainOf(a.set, `${name}: set`) : {})) {
        const i = at(k), s = handlingValue(i, typeof v === 'boolean' ? +v : v);
        if (s === '') throw new AiError(`${name}: ${JSON.stringify(v)} does not serve for ${k}.${i === 14 ? ' It is F, R or 4.' : i === 15 ? ' It is P, D or E.' : i === 30 || i === 31 ? ' It is hexadecimal.' : ' It is a number.'}`);
        put[i] = s;
      }
      setLine(c.p.handling, lines, key, put);
      const line = c.p.handling[key];
      c.note(line ? `${key}: ${line.map((v, i) => (v !== lines.get(key)[i] ? `${HAND[i]} ${lines.get(key)[i]} > ${v}` : '')).filter(Boolean).join(', ')}` : `${key} is as in the game.`);
    }
    return [];
  },
};
const plainOf = (o, what) => { if (!o || typeof o !== 'object' || Array.isArray(o)) throw new AiError(`${what} is { "field": value }.`); return o; };
function weaponsOf(v, levels, lines, name) {
  const names = [...new Set([...lines.keys()].map(k => k.split('|')[1]))], of = names.find(n => fold(n) === fold(v));
  if (!of) throw new AiError(`${name}: there is no weapon ${JSON.stringify(v)}. They are: ${names.join(', ')}.`);
  const all = weaponLevels(lines, [...lines.keys()].find(k => k.split('|')[1] === of));
  if (!levels) return all;
  const out = all.filter(k => k[0] !== '$' || LEVEL[+k.split('|')[2]] === levels);
  if (!out.length) throw new AiError(`${name}: ${of} has no level ${levels}. It has: ${all.map(k => LEVEL[+k.split('|')[2]]).join(', ')}.`);
  return out;
}
COMMANDS.weapon = {
  about: 'changes a weapon in all the game: damage, range, size of the clip, accuracy', only: 'sp',
  args: { weapon: ['text!', 'its name in weapon.dat, as PISTOL or M4 (game_data lists them)'], level: ['poor|standard|pro|cop', 'only at this skill of who shoots (all)'],
    set: ['any', `{ ... } of ${Object.values(GUN).join(', ')}; the ones of the hand have only targetRange and range`], reset: ['yes', 'as in the game'] },
  async run(c, a) {
    const name = 'weapon', lines = await table(readWeapons, name), keys = weaponsOf(a.weapon, a.level, lines, name);
    if (!a.set === !a.reset) throw new AiError(`${name}: say set or reset.`);
    c.p.weapons ||= {};
    for (const key of keys) {
      if (a.reset) { delete c.p.weapons[key]; continue; }
      const put = {}, fields = weaponFields(key);
      for (const [k, v] of Object.entries(keysOf(a.set, fields.map(([i]) => GUN[i]), `${name}: set`))) {
        const [i, kind] = fields.find(([n]) => GUN[n] === k);
        if (!Number.isFinite(v) || v < 0 || v > 100000) throw new AiError(`${name}: ${k} is a number, 0 or more.`);
        put[i] = weaponValue(kind, v);
      }
      setLine(c.p.weapons, lines, key, put);
    }
    c.note(`${keys.map(k => weaponText(k, lines, c.p.weapons)).join('; ')}.`);
    return [];
  },
};
const weaponText = (k, lines, own) => {
  const [p, n, l] = k.split('|'), now = own?.[k] || lines.get(k), was = lines.get(k);
  return `${n}${p === '$' ? ` ${LEVEL[+l] || l}` : ''}: ${weaponFields(k).map(([i]) => `${GUN[i]} ${now[i]}${now[i] !== was[i] ? ` (game: ${was[i]})` : ''}`).join(', ')}`;
};

COMMANDS.view_distance = {
  about: 'from how far the objects of a model are seen, in all the map (one object alone: change, with seen)', only: 'sp',
  args: { models: ['models!', 'numbers of models'], distance: ['whole', `m, ${DRAW_DIST.lo} to ${DRAW_DIST.hi}`], reset: ['yes', 'as in the game'] },
  run(c, a) {
    if ((a.distance === undefined) === !a.reset) throw new AiError('view_distance: say distance or reset.');
    const d = within(a.distance, DRAW_DIST.lo, DRAW_DIST.hi, 'view_distance: distance', true);
    c.p.drawDist ||= {};
    for (const id of listOf(a.models)) {
      const def = app.gd.models.get(id);
      if (!a.reset && !takesDrawDist(def)) throw new AiError(`view_distance: ${id} is not a plain object of the map${def ? ` (it is of ${def.type})` : ''}: only those take it.`);
      if (a.reset || d === Math.round(def.drawDist)) delete c.p.drawDist[id]; else c.p.drawDist[id] = d;
      c.note(`${id} ${modelName(app.gd, id)}: ${c.p.drawDist[id] ? `${def.drawDist} > ${d} m` : 'as in the game'}.`);
    }
    return [];
  },
};
COMMANDS.replace_texture = {
  about: 'puts one texture in the place of another in everything of the game that has it, in all the map (the parts of one object: paint)', only: 'sp',
  args: { texture: ['text!', 'the one that goes, "txd/name" of find_textures'], with: ['text', 'the one that comes in, "txd/name"'], reset: ['yes', 'back to the one of the game'] },
  async run(c, a) {
    const name = 'replace_texture', cut = (s) => {
      const i = String(s).indexOf('/');
      return i < 0 ? [String(s), ''] : [s.slice(0, i), s.slice(i + 1)];
    }, [txd, tex] = cut(a.texture), same = (r) => low(r.txd) === low(txd) && low(r.name) === low(tex);
    if (!a.with === !a.reset) throw new AiError(`${name}: say with or reset.`);
    if (a.reset) {
      const i = c.p.retex.findIndex(same);
      if (i < 0) throw new AiError(`${name}: the project does not replace ${a.texture}. game_data lists the ones it does.`);
      c.p.retex.splice(i, 1);
      c.note(`${a.texture} is as in the game.`);
      return [];
    }
    const lib = await texturesReady(c.job), find = (s) => {
      const f = lib.find(...cut(s));
      if (!f) throw new AiError(`${name}: there is no texture ${JSON.stringify(s)}. Take one from find_textures, as "txd/name".`);
      return f;
    };
    const from = find(a.texture), to = find(a.with);
    if (from.txd === to.txd && from.name === to.name) throw new AiError(`${name}: they are the same texture.`);
    putRetex(c.p.retex, from.txd, from.name, to.txd, to.name);
    c.note(`${from.txd}/${from.name} > ${to.txd}/${to.name}.`);
    return [];
  },
};
ACTIONS.game_data = {
  about: 'the values of the handling of vehicles and of the weapons, and what the project changes in the data of the game (also view distances and replaced textures)', only: 'sp',
  look: true,
  args: { vehicles: ['any', 'the handling of these: a name, a number or a list'], weapons: ['any', 'a name, a list, or "all" for the names'] },
  async run(a) {
    const p = seen(), out = [], lines = await table(readHandling, 'game_data'), guns = await table(readWeapons, 'game_data');
    for (const v of listOf(a.vehicles)) {
      const k = handlingOf(v, lines, 'game_data'), was = lines.get(k), now = p.handling?.[k] || was;
      out.push(`${k}: ${now.map((x, i) => `${HAND[i]} ${x}${x !== was[i] ? ` (game: ${was[i]})` : ''}`).join(', ')}`);
    }
    if (low(a.weapons) === 'all') out.push(`Weapons: ${[...new Set([...guns.keys()].map(k => k.split('|')[1]))].join(', ')}.`);
    else for (const v of listOf(a.weapons)) out.push(...weaponsOf(v, null, guns, 'game_data').map(k => weaponText(k, guns, p.weapons)));
    if (!a.vehicles && !a.weapons) out.push(`Handling changed by the project: ${Object.entries(p.handling || {}).map(([k, l]) => `${k} (${l.map((v, i) => (v !== lines.get(k)?.[i] ? `${HAND[i]} ${v}` : '')).filter(Boolean).join(', ')})`).join('; ') || 'none'}.`);
    if (!a.vehicles && !a.weapons) out.push(`Weapons changed: ${Object.keys(p.weapons || {}).map(k => weaponText(k, guns, p.weapons)).join('; ') || 'none'}.`, `View distances changed: ${Object.entries(p.drawDist || {}).map(([id, d]) => `${id} ${modelName(app.gd, +id)} ${d} m`).join(', ') || 'none'}.`,
      `Textures replaced in the whole map: ${(p.retex || []).map(r => `${r.txd}/${r.name} > ${r.srcTxd}/${r.srcName}`).join('; ') || 'none'}.`);
    return out.join('\n');
  },
};

// ------------------------------------------------------------------------------------------------ the mods of the game
const modFor = (v, name) => {
  const m = (modScan()?.mods || []).find(x => low(x.folder) === low(v));
  if (!m) throw new AiError(`${name}: there is no mod ${JSON.stringify(v)} in the modloader folder. game_mods lists them.`);
  return m;
};
ACTIONS.game_mods = {
  about: 'lists the other mods of the game (Modloader) with what each one changes and what conflicts with the project, and the map files of the game', only: 'sp', look: true,
  args: { map_files: ['all|mods|hidden', 'lists the map files (.ipl) instead: all, the ones of mods, or the ones hidden in the editor'],
    find: ['text', 'part of a name, of a place or of a mod'] },
  run(a) {
    const s = modScan(), q = low(a.find);
    if (a.map_files) {
      const l = mapFiles(q, a.map_files), hidden = app.streamer.hiddenIpls;
      return [`Map files: ${l.length}.`, ...l.slice(0, 80).map(f => {
        const of = modsOfFile(f);
        return `  ${f.name}${hidden.has(f.name) ? ' (hidden)' : ''}: ${f.place}, ${say(f.count, 'object', 'objects')}${of.length ? `, of ${of.join(', ')}` : ''}`;
      }), ...(l.length > 80 ? [`  and ${l.length - 80} more: use find`] : [])].join('\n');
    }
    if (!s?.folder) return 'The game has no modloader folder.';
    const mods = s.mods.filter(m => !q || low(m.folder).includes(q));
    return [`Mods of the game: ${mods.length}.${s.plugin ? '' : ' The Modloader is not installed in the game: without it, it loads none.'}`, ...mods.map((m) => {
      const f = modFacts(m);
      return `  ${m.folder}: ${f.text || 'no file the editor knows'}; ${f.off || (!f.onMap ? 'nothing to show on the map' : f.on ? 'shown on the map' : 'hidden in the editor')}; priority ${m.priority}${beatsEditor(m) ? ', comes after the mods of the editor' : ''}${f.notes.length ? `. ${f.notes.slice(0, 4).join(' ')}` : ''}`;
    })].join('\n');
  },
};
ACTIONS.show_mods = {
  about: 'which mods and map files of the game are seen on the map of the editor (in the game nothing changes)', only: 'sp',
  args: { show: ['any', 'the folders of the mods to show, or "all"'], hide: ['any', 'to hide, or "all"'], read_again: ['yes', 'reads the mods of the game folder again'],
    map_file: ['text', 'the name of a map file, of game_mods map_files'],
    do: ['show|hide|only|go_to|select', 'with map_file: only: the others are hidden; go_to: takes the camera there; select: selects its objects'],
    show_all_files: ['yes', 'no map file stays hidden'] },
  async run(a, job) {
    const name = 'show_mods', out = [], all = () => (modScan()?.mods || []).filter(m => !m.off && m.files.length), can = all(), pick = (v) => (low(v) === 'all' ? can : listOf(v).map(x => {
      const m = modFor(x, name);
      if (!can.includes(m)) throw new AiError(`${name}: ${m.folder} is off in the game, or changes nothing on the map.`);
      return m;
    })).map(m => m.folder);
    if (!a.do !== !a.map_file) throw new AiError(`${name}: map_file and do go together.`);
    const show = a.show === undefined ? [] : pick(a.show), hide = a.hide === undefined ? [] : pick(a.hide);
    if (a.read_again) readModsAgain();
    if (show.length) showMods(show, true);
    if (hide.length) showMods(hide, false);
    if (show.length || hide.length || a.read_again) {
      if (!await until(() => !modsBusy(), job, 120000)) throw new AiError(`${name}: the map is still being read again.`);
      out.push(`On the map: ${all().filter(m => modIsShown(m.folder)).map(m => m.folder).join(', ') || 'no mod'}.`);
    }
    if (a.show_all_files) { fileAction('all'); out.push('All the map files are shown.'); }
    if (a.map_file) {
      const f = low(a.map_file).replace(/\.ipl$/, ''), hidden = app.streamer.hiddenIpls;
      if (!app.gd.iplFiles.get(f)?.count) throw new AiError(`${name}: there is no map file ${JSON.stringify(a.map_file)}. game_mods with map_files lists them.`);
      if (a.do === 'show' || a.do === 'hide') { if (hidden.has(f) !== (a.do === 'hide')) fileAction('toggle', f); }
      else if (a.do !== 'only' || hidden.has(f) || hidden.size !== app.gd.iplFiles.size - 1) fileAction(a.do === 'go_to' ? 'go' : a.do, f);
      out.push(`${f}: ${a.do} done.`);
    }
    if (!out.length) throw new AiError(`${name}: say show, hide, read_again, map_file or show_all_files.`);
    return out.join('\n');
  },
};
ACTIONS.mods_last = {
  about: 'makes the mods of this editor win over other mods in the game: writes their priority in modloader.ini', only: 'sp',
  args: { mods: ['any!', 'the folders of the mods that win now'] },
  ask: (a) => (listOf(a.mods).map(x => modFor(x, 'mods_last')).some(beatsEditor) ? t('A IA quer que os mods deste editor valham mais que os outros mods do jogo. O editor escreve a prioridade deles no arquivo modloader.ini.') : ''),
  async run(a) {
    const mods = listOf(a.mods).map(x => modFor(x, 'mods_last'));
    if (!mods.some(beatsEditor)) return 'The mods of the editor already win over these.';
    if (!await putEditorLast(mods, true)) throw new AiError('mods_last: it was not changed: that mod already has the highest priority there is, or modloader.ini could not be written.');
    return 'Done: in the game, the mods of the editor win over these now.';
  },
};
