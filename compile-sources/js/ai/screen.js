// SPDX-License-Identifier: MPL-2.0
// What is drawn on the screen of the player (TextDraws, Multiplayer), for the AI: texts, boxes, sprites, models, progress bars and their effects. A box, a sprite, a
// model and a bar are said by the rectangle they take on the screen, so that a menu is drawn as on paper: what the game adds around a box is counted here.
// look_textdraws shows the screen as the player sees it.
import { app } from '../ui/common.js';
import { drawHelps, gameScreen, paintTds } from '../ui/textdrawEditor.js';
import { ASPECTS, DEFAULT_ASPECT, HUD_ZONES } from '../ui/tdLayout.js';
import { TEXTDRAW_SPRITES } from '../data/sprites.js';
import { PB_LIMITS, copyData, makeTextDraw, maxPbBorder, pbMinSize } from '../editor/project.js';
import { copyUnder, exact, fitBoxToText, getTdAlign, getTextDrawBounds, isPlayerLayer, isTextFont, lineWidthOf, newBarName, orderTds, setLineWidth, setPbStyle, setTdAlign, setTdEffect, shiftTd, syncLinkedFx, tdName, tdType as typeOf } from '../editor/tdSets.js';
import { TD_HEIGHT, TD_SCREEN, TD_WIDTH, gtaFontsReady, layoutTextDraw, loadGtaFonts, textDrawTextWidth } from '../editor/tdrender.js';
import { TDFX_BY_ID, TDFX_EFFECTS, makeFx, newFx, tdfxAllowed, tdfxParams } from '../editor/tdfx.js';
import { AiError, until } from './link.js';
import { COMMANDS, checkArgs } from './commands.js';
import { ACTIONS } from './actions.js';
import { draftNow, seen } from './draft.js';
import { itemLine, quoted } from './query.js';
import { jpeg } from './picture.js';
import { RGBA, asJson, between, colorA, fieldsOf, nums, one, put, round, sayOf, sayRGBA, two, vehicleOf, whole, words, sayFields } from './fields.js';

const PX = TD_SCREEN.w / TD_WIDTH, PY = TD_SCREEN.h / TD_HEIGHT;     // pixels of the reference screen in a unit
const EDGE_X = 4 / PX, EDGE_Y = 4 / PY;                              // the game draws a box 4 pixels larger than its text on each side
const ready = async (job) => { loadGtaFonts(); if (!await until(gtaFontsReady, job, 15000)) throw new AiError('The fonts of the game did not load, and without them nothing on the screen can be measured. Try again.'); };

// ---------------------------------------------------------------------------------------------- the kinds
const TYPES = ['text', 'box', 'sprite', 'model', 'bar'];
const ALIGN = ['left', 'center', 'right'], DIRS = ['right', 'left', 'up', 'down'], STYLES = ['bar', 'ring', 'circle'], ORIENT = ['auto', 'horizontal', 'vertical'];
const oneOf = (key, list, from = 0) => two((v, w) => { const i = list.indexOf(v); if (i < 0) throw new AiError(`${w} is one of ${list.join(', ')}.`); return { [key]: i + from }; }, (o) => list[(o[key] ?? from) - from]);
const flag = (key) => two((v) => ({ [key]: v ? 1 : 0 }), (o) => !!o[key]);
const pair = (a, b, lo, hi) => two((v, w) => { const [x, y] = [].concat(v); if (!Array.isArray(v) || v.length !== 2) throw new AiError(`${w} is two numbers, [x, y].`); return { [a]: between(x, lo, hi, w), [b]: between(y, lo, hi, w) }; }, (o) => [round(o[a]), round(o[b])]);
const later = (key, get) => two((v) => ({ [key]: v }), get);         // (said now, worked out with the rest of the TextDraw in put_)
const isArea = (v) => Array.isArray(v) && v.length === 4 && v.every(Number.isFinite);

const CLICK = {
  clickable: ['yes', 'the player can click it (SelectTextDraw)', flag('selectable')],
  click_height: ['number', 'of a text or a box: how tall the place to click is (as it is drawn)', later('_click', (o) => (o.selectable && isTextFont(o) ? o[getTdAlign(o) === 2 ? 'textSizeX' : 'textSizeY'] : undefined))],
};
const letter = two((v, w) => { const [x, y] = Array.isArray(v) ? v : [v / 4, v]; if (!Number.isFinite(x) || !Number.isFinite(y)) throw new AiError(`${w} is [x, y], as [0.35, 1.4], or only y.`); return { letterSizeX: between(x, 0, 20, w), letterSizeY: between(y, -20, 40, w) }; }, (o) => [round(o.letterSizeX), round(o.letterSizeY)]);
const rgbaOff = (key) => two((v) => ({ [key]: v === 'none' ? 0 : RGBA(v) >>> 0 }), (o) => (o[key] ? sayRGBA(o[key]) : undefined));

// { word: [type, about, two ways] }: the words of each kind, besides the ones all of them have
const SPEC = {
  text: {
    text: ['text', 'what it says; "~n~" starts a line, and ~r~ ~g~ ~b~ ~y~ ~p~ ~w~ ~l~ (black) ~h~ (lighter) color what comes after', words('text', 1023)],
    font: ['whole', '(1) 0 gothic, 1 plain, 2 square capitals, 3 the logo of GTA', two((v, w) => ({ font: whole(v, 0, 3, w) }), (o) => o.font)],
    letter: ['any', '([0.35, 1.4]) size of the letters, [x, y], or only y, and x is a quarter of it', letter],
    align: ['left|center|right', '(left) at is this side of the text', later('_align', (o) => ALIGN[getTdAlign(o) - 1])],
    width: ['number', 'the width of a line, where the text breaks into another one, and of the box (without it: up to the end of the screen, or the box as wide as the text). Not for align right', later('_width', (o) => widthSaid(o))],
    box: ['yes', 'a box behind the text', later('_box', (o) => !!o.useBox)], box_color: ['text', '("#00000080")', colorA('boxColor')],
    outline: ['yes', '', flag('outline')], shadow: ['yes', '', flag('shadow')], outline_color: ['text', 'of the outline or of the shadow (black)', colorA('backgroundColor')], proportional: ['yes', '(true) false: every letter as wide as the others', flag('proportional')],
    text_size: ['any', 'TextDrawTextSize as in the code, [x, y], in the place of width', later('_raw', () => undefined)],
  },
  box: { color: ['text', '("#00000080")', colorA('boxColor')] },
  sprite: { sprite: ['text', '"library:name" of a picture of the game, as find_sprites gives: "LD_SPAC:white" (a plain rectangle, also for thin lines), "hud:radar_ammugun"', two((v, w, c) => ({ text: spriteOf(v, w, c) }), (o) => o.text)] },
  model: {
    model: ['any', 'the model it shows: an object, a vehicle (number or name) or a skin', two((v, w) => ({ previewModel: modelOf(v, w) }), (o) => o.previewModel)],
    rot: ['any', '([-16, 0, -55]) [x, y, z] in degrees', two((v, w) => { if (!Array.isArray(v) || v.length !== 3) throw new AiError(`${w} is [x, y, z].`); return { previewRotX: v[0], previewRotY: v[1], previewRotZ: v[2] }; }, (o) => [o.previewRotX, o.previewRotY, o.previewRotZ])],
    zoom: ['number', '(1) smaller is nearer', nums('previewZoom', 0.01, 50)], vehicle_colors: ['any', '([1, 1]) numbers of the colors of a vehicle', pair('previewColor1', 'previewColor2', 0, 255)],
    back_color: ['text', '"#rrggbbaa" behind it, or "none"', two((v) => (v === 'none' ? { useBox: 0 } : { useBox: 1, boxColor: RGBA(v) }), (o) => (o.useBox ? sayRGBA(o.boxColor) : undefined))],
  },
  bar: {
    value: ['number', '(60)', nums('pbValue', -1e9, 1e9)], min: ['number', '(0)', nums('pbMin', -1e9, 1e9)], max: ['number', '(100)', nums('pbMax', -1e9, 1e9)],
    style: ['bar|ring|circle', '(bar) ring: segments around; circle: it grows', later('_style', (o) => STYLES[o.pbStyle | 0])], direction: ['right|left|up|down', '(right) of a bar', oneOf('pbDir', DIRS)],
    segments: ['whole', 'of a ring, 4 to 60 (24)', two((v, w) => ({ pbSegments: whole(v, 4, 60, w) }), (o) => o.pbSegments)], segment_scale: ['number', 'of a ring, 0.1 to 3 (1)', nums('pbSegmentScale', 0.1, 3)],
    border: ['number', '(1) 0: none, or 0.5 to 5', nums('pbBorder', 0, PB_LIMITS.borderMax)], border_color: ['text', 'or "none": black', rgbaOff('pbBorderColor')],
    gradient: ['any', 'the color follows the value: { "empty", "middle" (or "none"), "full", "inverted": false }, true or false', two((v, w) => part(v, w, 'pbGradient', GRADIENT), (o) => partSaid(o, 'pbGradient', GRADIENT))],
    label: ['any', 'a text over it: { "text": "{PERCENT}%" (also {VALUE}, {MAX}, {MIN}), "color" (or "bar": the one of the bar), "align", "font", "letter": [x, y] or "auto", "offset": [x, y], "direction": auto, horizontal or vertical }, true or false', two((v, w) => part(v, w, 'pbLabel', LABEL), (o) => partSaid(o, 'pbLabel', LABEL))],
    blink: ['any', '{ "every": ms, "for": ms (0: always), "color" (or "none": the one of the bar), "border_color" }, true or false', two((v, w) => part(v, w, 'pbBlink', BLINK), (o) => partSaid(o, 'pbBlink', BLINK))],
    fill_in: ['any', 'when it appears it goes from a value to its own: { "from": 0, "ms": 500 }, true or false', two((v, w) => part(v, w, 'pbLerp', FILL_IN), (o) => partSaid(o, 'pbLerp', FILL_IN))],
    auto_fill: ['any', 'fills up to this value and goes back, always: a number, true (up to max) or false', two((v, w) => (typeof v === 'number' ? { pbAutoFill: true, pbAutoFillMax: between(v, 0, 1e9, w) } : { pbAutoFill: !!v }), (o) => (o.pbAutoFill ? o.pbAutoFillMax : undefined))],
  },
};
const GRADIENT = { empty: ['text', '', rgbaOff('pbGradEmpty')], middle: ['text', '', rgbaOff('pbGradMid')], full: ['text', '', rgbaOff('pbGradFull')], inverted: ['yes', '', put('pbGradInverted')] };
const LABEL = {
  text: ['text', '', words('pbLabelText', 31)], color: ['text', '', two((v) => (v === 'bar' ? { pbLabelFollow: true } : { pbLabelFollow: false, pbLabelColor: RGBA(v) >>> 0 }), (o) => (o.pbLabelFollow ? 'bar' : sayRGBA(o.pbLabelColor)))],
  align: ['left|center|right', '', oneOf('pbLabelAlign', ALIGN, 1)], font: ['whole', '', two((v, w) => ({ pbLabelFont: whole(v, 0, 3, w) }), (o) => o.pbLabelFont)],
  letter: ['any', '', two((v, w) => { if (v === 'auto') return { pbLabelScaleX: 0, pbLabelScaleY: 0 }; const [x, y] = Array.isArray(v) ? v : [v / 4, v]; return { pbLabelScaleX: between(x, 0.01, 20, w), pbLabelScaleY: between(y, 0.01, 40, w) }; }, (o) => (o.pbLabelScaleX || o.pbLabelScaleY ? [o.pbLabelScaleX, o.pbLabelScaleY] : undefined))],
  offset: ['any', '', pair('pbLabelOffX', 'pbLabelOffY', -640, 640)], direction: [ORIENT.join('|'), '', oneOf('pbLabelOrient', ORIENT)],
};
const BLINK = { every: ['whole', '', two((v, w) => ({ pbBlinkInterval: whole(v, PB_LIMITS.blinkMin, PB_LIMITS.blinkMax, w) }), (o) => o.pbBlinkInterval)], for: ['whole', '', two((v, w) => ({ pbBlinkDuration: whole(v, 0, 86400000, w) }), (o) => o.pbBlinkDuration)], color: ['text', '', rgbaOff('pbBlinkColor')], border_color: ['text', '', rgbaOff('pbBlinkBorderColor')] };
const FILL_IN = { from: ['number', '', nums('pbLerpFrom', -1e9, 1e9)], ms: ['whole', '', two((v, w) => ({ pbLerpMs: whole(v, 0, 600000, w) }), (o) => o.pbLerpMs)] };
// A part of a bar with words of its own; true and false only turn it on and off. (no word of these needs to wait)
function part(v, where, key, spec) {
  if (typeof v !== 'object' || !v) return { [key]: v !== 'none' && !!v };
  checkArgs(where, spec, v);
  return Object.assign({ [key]: true }, ...Object.entries(v).filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => spec[k][2](x, `${where}: ${k}`)));
}
const partSaid = (o, key, spec) => (o[key] ? Object.fromEntries(Object.entries(spec).map(([k, s]) => [k, s[2].get(o)]).filter(([, v]) => v !== undefined)) : undefined);

const COMMON = {
  name: ['text', 'to find it again (the user sees it too)', words('name', 40)],
  group: ['text', 'letters, digits, "_" and "-", or "none": the ones of a group are chosen together', two((v, w) => { if (v !== 'none' && !/^[\w-]{1,40}$/.test(v)) throw new AiError(`${w} has only letters, digits, "_" and "-", up to 40.`); return { group: v === 'none' ? '' : v }; }, (o) => o.group || undefined)],
  player: ['yes', '(true) each player has their own (PlayerTextDraw); false: the same for all, always under the ones of the player', two((v) => ({ isPlayer: v }), (o) => !!o.isPlayer)],
  color: ['text', '"#rrggbb" or "#rrggbbaa", of the text, tint of the sprite, of the bar (white; a bar: red)', colorA('color')],
  effect: ['any', 'an animation (textdraw_effects lists them): { "type": "fadeIn", "duration": 800 }, its name, or "none"', later('_fx', (o) => (o.fx ? sayFx(o) : undefined))],
};
const PLACE = {
  at: ['any', '[x, y], its top left corner; of a text, the top of the side it is aligned to', later('_at', (o) => { const r = isTextFont(o) && typeOf(o) === 'text' ? o : getTextDrawBounds(o); return [exact(r.x), exact(r.y)]; })],
  size: ['any', '[width, height], as it is on the screen (a text: letter and width)', later('_size', (o) => { if (typeOf(o) === 'text') return undefined; const r = getTextDrawBounds(o); return [exact(r.w), exact(r.h)]; })],
  in: ['any', 'in the place of at: puts it in the middle of another one, by its name or id, or of [x, y, width, height]; a text goes to the side it is aligned to', later('_in', () => undefined)],
};
// The words of a kind. (a bar is always of the player and has no effect; the color of a box is another one)
function specOf(type) {
  const s = { ...PLACE, ...COMMON, ...SPEC[type], ...(type === 'bar' ? {} : CLICK) };
  if (type === 'model') delete s.color;
  if (type === 'bar') { delete s.player; delete s.effect; }
  if (type === 'text') delete s.size;
  if (type !== 'text' && type !== 'box') delete s.click_height;
  return s;
}
const BASE = {
  text: { text: '', align: 1, textSizeX: TD_WIDTH, textSizeY: TD_WIDTH, letterSizeX: 0.35, letterSizeY: 1.4, color: 0xFFFFFFFF },
  box: { text: '_', letterSizeX: 0, letterSizeY: 5, useBox: 1, textSizeX: 440, textSizeY: 0, boxColor: 0x00000080 },
  sprite: { text: 'hud:radardisc', font: 4, textSizeX: 64, textSizeY: 64, color: 0xFFFFFFFF },
  model: { text: 'Preview', font: 5, textSizeX: 110, textSizeY: 100, boxColor: 0x00000060, backgroundColor: 0 },
  bar: { type: 'progress', pbWidth: 120, pbHeight: 12, pbMax: 100, pbValue: 60, color: 0xFF1C1CFF | 0 },
};
const baseOf = (type) => makeTextDraw({ tdv: 2, name: '', x: 0, y: 0, ...BASE[type] });

function spriteOf(v, where, c) {
  const [lib, name] = String(v).split(':'), hit = TEXTDRAW_SPRITES.find(s => s.value.toLowerCase() === String(v).toLowerCase());
  if (hit) return hit.value;
  if (!name) throw new AiError(`${where}: write it as "library:name", as find_sprites gives.`);
  const near = TEXTDRAW_SPRITES.filter(s => s.lib.toLowerCase() === lib.toLowerCase());
  if (near.length) throw new AiError(`${where}: the library ${lib} has no ${JSON.stringify(name)}. It has: ${near.slice(0, 40).map(s => s.name).join(', ')}${near.length > 40 ? ', ... (find_sprites)' : ''}.`);
  c.note(`the library ${lib} is not one of the game that the editor knows: the picture only shows if the player has it`);
  return String(v);
}
function modelOf(v, where) {
  const id = Number.isInteger(v) ? v : vehicleOf(v, where);
  if (!app.gd.models.get(id)) throw new AiError(`${where}: there is no model ${id}.`);
  return id;
}
// What the width of a text is, when it is not the one it has without saying it
function widthSaid(o) {
  const a = getTdAlign(o), w = lineWidthOf(o);
  if (!isTextFont(o) || a === 3) return undefined;
  return o.useBox || (a === 1 ? o.textSizeX !== TD_WIDTH : o.textSizeY !== TD_WIDTH) ? exact(w) : undefined;
}

// ---------------------------------------------------------------------------------------------- effects
const CURVES = ['linear', 'in', 'out', 'in_out', 'bounce'], WAYS = ['right', 'left', 'both'], BURSTS = ['sphere', 'fan', 'rocket', 'ring', 'fountain'], ENUM = { ease: CURVES, dir: WAYS, fw: BURSTS };
const FX_SAYS = {
  blink: 'blinks, or goes to another color', typewriter: 'the letters come one by one', fadeIn: 'appears little by little', fadeOut: 'disappears little by little', fadeColor: 'goes from a color to another', scale: 'the letters grow or shrink', pulse: 'the letters grow and shrink, again and again',
  slide: 'slides from its place to another', count: 'a number that goes from a value to another', scramble: 'random letters that become the text', bounce: 'goes around an area and bounces on its sides', bounceCircle: 'the same in a circle', orbit: 'goes around a point', shake: 'shakes', neon: 'a neon lamp that fails',
  waveDrift: 'floats gently', fill: 'a box that fills (on a text, the editor makes the box under it, and the text counts 0 to 100%)', firework: 'goes off as a firework', glitch: 'letters that fail', spin3D: 'the model spins', hover3D: 'the model sways', shimmer: 'a light passes over the letters', rainbow: 'the colors of the rainbow',
  slotMachine: 'letters that spin until the text', pendulum: 'swings from a point', gravityDrop: 'falls and bounces', vortex: 'comes in a spiral', letterbox: 'black cinema bars at the top and at the bottom (on a text, the editor makes both, and the text fades in)', sonarPing: 'waves around a point', waveSweep: 'a wave of color over the letters',
  letterRain: 'the letters fall into place', scannerSweep: 'a laser that reads the text', electricArc: 'a short circuit', splitFlap: 'the board of an airport', hologram: 'a hologram that fails', shockwaveSlam: 'falls on the screen with a shock', waveMotion: 'the letters go up and down in a wave', hopLetter: 'the letters hop one by one',
};
const fxNames = (o) => TDFX_EFFECTS.filter(e => !o || tdfxAllowed(e, o)).map(e => e.id);
// The effect said, with its values checked: { type, params }, or null for none
function effectOf(v, o, where, c) {
  if (v === 'none' || v === false) return null;
  const { type, ...more } = typeof v === 'string' ? { type: v } : v, e = TDFX_EFFECTS.find(x => x.id.toLowerCase() === String(type).toLowerCase());
  if (!e || !tdfxAllowed(e, o)) throw new AiError(`${where}: ${e ? `${e.id} is not for this kind (${e.fonts === 'model' ? 'only for models' : 'only for texts'})` : `there is no effect ${JSON.stringify(type)}`}. It takes: ${fxNames(o).join(', ')}.`);
  const all = tdfxParams(e), out = {};
  for (const [k, x] of Object.entries(more)) {
    const p = all.find(q => q.k.toLowerCase() === k.toLowerCase()), w = `${where}: ${k}`;
    if (!p) throw new AiError(`${w}: ${e.id} takes ${all.map(q => q.k).join(', ')}.`);
    if (ENUM[p.type]) { const i = ENUM[p.type].indexOf(x); if (i < 0) throw new AiError(`${w} is one of ${ENUM[p.type].join(', ')}.`); out[p.k] = i; } else if (p.type === 'bool') out[p.k] = !!x;
    else if (p.type === 'color') out[p.k] = x === 'none' ? 0 : RGBA(x) >>> 0;
    else if (p.type === 'td') { out[p.k] = one('u', 'textDraws')(x, w, c).u; if (c.p.find(out[p.k]).isPlayer !== o.isPlayer) throw new AiError(`${w}: both are of the player, or both for all.`); } else if (p.type === 'int' || p.type === 'float') out[p.k] = (p.type === 'int' ? whole : between)(x, p.min, p.max, w);
    else { if (String(x).length > 255) throw new AiError(`${w} has up to 255 letters.`); out[p.k] = String(x); }
  }
  if (e.motion) c.note(`${e.id} moves the TextDraw, which only open.mp does: the code for a SA-MP server leaves the effect out`);
  return { type: e.id, params: out };
}
function sayFx(o) {
  const e = TDFX_BY_ID[o.fx.type], base = newFx(o.fx.type, o), out = { type: e.id };
  for (const p of tdfxParams(e)) if (o.fx[p.k] !== base[p.k]) out[p.k] = ENUM[p.type] ? ENUM[p.type][o.fx[p.k]] : p.type === 'color' ? (o.fx[p.k] ? sayRGBA(o.fx[p.k]) : 'none') : o.fx[p.k];
  return out;
}
// The places an effect goes to are on the screen: they go along with what moves
const SPOTS_X = ['targetX', 'centerX', 'pivotX'], SPOTS_Y = ['targetY', 'centerY', 'pivotY', 'startY'];
function moveAll(o, dx, dy) {
  shiftTd(o, dx, dy);
  if (!o.fx) return;
  for (const k of [...SPOTS_X, ...(o.fx.type === 'fill' && getTdAlign(o) !== 2 ? ['startWidth', 'targetWidth'] : [])]) if (k in o.fx) o.fx[k] = exact(o.fx[k] + dx);
  for (const k of SPOTS_Y) if (k in o.fx) o.fx[k] = exact(o.fx[k] + dy);
}

// ---------------------------------------------------------------------------------------------- one TextDraw, from what was said
const xy = (v, where) => { const q = Array.isArray(v) ? v : v && typeof v === 'object' ? [v.x, v.y] : []; if (q.length !== 2 || !q.every(Number.isFinite)) throw new AiError(`${where} is two numbers, [x, y], on a screen of ${TD_WIDTH} by ${TD_HEIGHT}.`); return q; };
function areaOf(c, v, where) {
  if (isArea(v)) return { x: v[0], y: v[1], w: v[2], h: v[3] };
  if (v === 'screen') return { x: 0, y: 0, w: TD_WIDTH, h: TD_HEIGHT };
  return getTextDrawBounds(c.p.find(one('u', 'textDraws')(v, where, c).u));
}
// The letters alone, without the box
const lettersOf = (o) => getTextDrawBounds({ ...o, useBox: 0 });

// A box as the rectangle it draws: the game adds 4 pixels on each side, and its height comes from the letter size
function setBox(o, r, where) {
  if (r.w < 2 * EDGE_X + 0.1 || r.h < 2 * EDGE_Y) throw new AiError(`${where}: the smallest box is 2.8 by 3.4. For a thin line use a sprite, "LD_SPAC:white".`);
  setTdAlign(o, 1);
  Object.assign(o, { x: exact(r.x + EDGE_X), y: exact(r.y + EDGE_Y), textSizeX: exact(r.x + r.w - EDGE_X), letterSizeX: 0, letterSizeY: Math.max(0, round((r.h * PY - 8) / (9 * PY), 4)) });
}

async function dress(o, said, where, c, fresh) {
  const type = typeOf(o), spec = specOf(type);
  if (said.type !== undefined && said.type !== type) throw new AiError(`${where}: a ${type} does not become a ${said.type}. Delete it and add the other one.`);
  const { type: _t, ...rest } = said;
  for (const k of Object.keys(rest)) if (!spec[k]) { const has = TYPES.filter(x => specOf(x)[k]); if (has.length) throw new AiError(`${where}: a ${type} has no ${k} (${has.join(', ')}). It has: ${Object.keys(spec).join(', ')}.`); }
  const { _at, _size, _in, _align, _width, _box, _raw, _click, _style, _fx, ...f } = await fieldsOf(spec, rest, where, c), was = getTextDrawBounds(o), most = o.pbMax;
  // (a box as wide as its text stays so when the text changes)
  const fits = type === 'text' && o.useBox && Math.abs(lineWidthOf(o) - textDrawTextWidth(o)) < 2, wide = type === 'text' && !fresh && o.useBox && !fits && getTdAlign(o) !== 3 ? lineWidthOf(o) : 0;
  Object.assign(o, f);
  if (type === 'text') {
    if (f.text !== undefined && !f.text.trim()) throw new AiError(`${where}: text is empty.`);
    if (_align !== undefined) { setTdAlign(o, ALIGN.indexOf(_align) + 1); if (wide > 0) setLineWidth(o, wide); }      // (a box with a width of its own keeps it)
    if (_box !== undefined) o.useBox = _box ? 1 : 0;
    const a = getTdAlign(o);
    if (_width !== undefined && _raw !== undefined) throw new AiError(`${where}: say width or text_size.`);
    if (_width !== undefined && a === 3) throw new AiError(`${where}: the game has no width for a text aligned right.`);
    if (o.useBox && a === 3) c.note(`${where}: the box of a text aligned right goes from the left edge of the screen to it. For another box, make a box and put the text over it`);
    if (_width !== undefined) { between(_width, 1, TD_WIDTH, `${where}: width`); if (a === 2) o.textSizeY = _width; else o.textSizeX = exact(o.x + _width); } else if (_raw !== undefined) [o.textSizeX, o.textSizeY] = xy(_raw, `${where}: text_size`);
    else if (o.useBox ? _box || fits || fresh : false) fitBoxToText(o);
    if (_at !== undefined) { const [x, y] = xy(_at, `${where}: at`); if (fresh) shiftTd(o, x, y); else moveAll(o, x - o.x, y - o.y); if (_raw !== undefined) [o.textSizeX, o.textSizeY] = xy(_raw, where); }
    // (a new text goes up to the end of the screen, wherever it begins)
    if (_width === undefined && _raw === undefined && !o.useBox && (fresh || _box === false)) setLineWidth(o, TD_WIDTH);
    if (_in !== undefined) {
      const r = areaOf(c, _in, `${where}: in`), l = lettersOf(o), pad = Math.min(6, r.w / 10), x = a === 2 ? r.x + r.w / 2 - (l.x + l.w / 2) : a === 3 ? r.x + r.w - pad - (l.x + l.w) : r.x + pad - l.x;
      moveAll(o, exact(x), exact(r.y + (r.h - l.h) / 2 - l.y));
      if (_width === undefined && !o.useBox && l.w > r.w) c.note(`${where}: the text is ${num1(l.w)} wide, and the place it was put in is ${num1(r.w)}: make the letters smaller or say width`);
    }
  } else {
    if (type === 'bar') {
      if (_style !== undefined) setPbStyle(o, STYLES.indexOf(_style));
      if (fresh && f.pbValue === undefined) o.pbValue = round(o.pbMin + 0.6 * (o.pbMax - o.pbMin));
      if (f.pbAutoFillMax === undefined && (o.pbAutoFillMax === most || o.pbAutoFillMax > o.pbMax)) o.pbAutoFillMax = o.pbMax;
      if (o.pbAutoFillMax > o.pbMax) throw new AiError(`${where}: auto_fill goes up to max, ${o.pbMax}.`);
      if (o.pbMin >= o.pbMax) throw new AiError(`${where}: min is under max.`);
      if (o.pbValue < o.pbMin || o.pbValue > o.pbMax) throw new AiError(`${where}: value goes from min to max, ${o.pbMin} to ${o.pbMax}.`);
    }
    const now = type === 'bar' ? { ...was, w: o.pbWidth, h: o.pbHeight } : was, size = _size === undefined ? [now.w, now.h] : xy(_size, `${where}: size`), min = type === 'bar' ? pbMinSize(o.pbStyle) : { w: 0.1, h: 0.1 };
    if (size[0] < min.w || size[1] < min.h) throw new AiError(`${where}: size is ${min.w} by ${min.h} or more.`);
    const r = { x: now.x, y: now.y, w: size[0], h: size[1] };
    if (_in !== undefined) { const q = areaOf(c, _in, `${where}: in`); r.x = q.x + (q.w - r.w) / 2; r.y = q.y + (q.h - r.h) / 2; } else if (_at !== undefined) [r.x, r.y] = xy(_at, `${where}: at`);
    if (fresh && type === 'box' && _size === undefined) throw new AiError(`${where}: say size, [width, height].`);
    if (_at !== undefined || _in !== undefined || _size !== undefined) {
      if (o.fx && !fresh) moveAll(o, exact(r.x - now.x), exact(r.y - now.y));
      if (type === 'box') setBox(o, r, where); else Object.assign(o, { x: exact(r.x), y: exact(r.y) }, type === 'bar' ? { pbWidth: exact(r.w), pbHeight: exact(r.h) } : { textSizeX: exact(r.w), textSizeY: exact(r.h) });
    }
    if (type === 'bar') {
      const wide = maxPbBorder(o.pbWidth, o.pbHeight);
      if (f.pbBorder && (f.pbBorder < PB_LIMITS.borderMin || f.pbBorder > wide)) throw new AiError(`${where}: border is 0, or ${PB_LIMITS.borderMin} to ${wide} in a bar of this size.`);
    }
  }
  if (fresh && _at === undefined && _in === undefined) throw new AiError(`${where}: say at, [x, y], or in.`);
  // (the place to click is the one of TextDrawTextSize: without a height the game takes no click)
  if (o.selectable && isTextFont(o) && (_click !== undefined || f.selectable || f.letterSizeY !== undefined || _size !== undefined || f.text !== undefined)) o[getTdAlign(o) === 2 ? 'textSizeX' : 'textSizeY'] = _click !== undefined ? between(_click, 1, TD_HEIGHT, `${where}: click_height`) : exact(getTextDrawBounds(o).h);
  const fx = _fx === undefined ? undefined : effectOf(_fx, o, `${where}: effect`, c);
  return { o: { ...makeTextDraw(copyData(o)), uid: o.uid }, fx };
}

// Puts the effects in, which may bring TextDraws of their own to the list, or take them away. Gives the uids that came
function putEffects(list, todo) {
  const had = new Set(list.map(o => o.uid));
  for (const [o, fx] of todo) {
    if (fx === undefined) continue;
    if (fx && o.fx?.type === fx.type) {
      o.fx = makeFx({ ...o.fx, ...fx.params }, o);
      for (const k of Object.keys(fx.params)) syncLinkedFx(list, o, k);
    } else setTdEffect(list, o, fx?.type || '', fx?.params);
  }
  return list.filter(o => !had.has(o.uid)).map(o => o.uid);
}
// Changes the list of TextDraws of the draft in one step: fn works on the list and on copies of nothing else. Gives the uids of what it touched
function onList(c, label, touched, fn) {
  const all = c.p.textDraws.map(o => o.uid);
  let out = [];
  // (the ones that change place only because another one came or left are not told: see equal() in draft.js)
  c.p.transact(label, all, () => {
    const list = c.p.textDraws.slice();
    out = fn(list) || [];
    c.p.textDraws = orderTds(list);
    return out.filter(u => !all.includes(u));
  });
  return [...new Set([...touched, ...out])];
}
const num1 = (v) => Math.round(v * 10) / 10;
const rectText = (o) => { const r = getTextDrawBounds(o); return [r.x, r.y, r.w, r.h].map(num1).join(', '); };
export const sayTd = (o) => ({ type: typeOf(o), ...sayFields(specOf(typeOf(o)), o, { ...baseOf(typeOf(o)), x: NaN, y: NaN }), ...(o.locked ? { locked: true } : {}) });

// The TextDraws said: ids, names, groups, a name given with "as", or "all"
function tdsOf(c, v, where, locked = false) {
  const { p } = c, l = [].concat(asJson(v, where));
  const uids = [...new Set(l.flatMap(k => (k === 'all' ? p.textDraws.map(o => o.uid) : !p.find(k) && !c.draft.names.has(k) && p.textDraws.some(o => o.group === k || o.name === k) ? p.textDraws.filter(o => o.group === k || o.name === k).map(o => o.uid) : c.pick(k, { screen: true }))))].filter(u => p.kindOf(u) === 'textDraws');
  if (!uids.length) throw new AiError(`${where}: there is no TextDraw there.`);
  const shut = locked ? [] : uids.filter(u => p.find(u).locked && c.draft.live.find(u)?.locked);
  if (shut.length) throw new AiError(`${where}: the user locked ${shut.slice(0, 6).join(', ')} in the TextDraw editor. Leave them as they are, or unlock them with arrange_textdraws if the user asks for it.`);
  return uids;
}

// What does not look right on the screen, for the AI to correct
function checkScreen(c, uids) {
  const say = (list, text) => { if (list.length) c.note(`${text}: ${list.slice(0, 8).join('; ')}${list.length > 8 ? '; ...' : ''}`); };
  const out = [], broken = [], hud = [], who = (o) => `${o.uid} ${quoted(tdName(o), 40)}`;
  for (const u of uids) {
    const o = c.p.find(u);
    if (!o || o.fx?.type === 'letterbox') continue;
    const r = getTextDrawBounds(o), full = r.w * r.h > 0.5 * TD_WIDTH * TD_HEIGHT;
    if (r.y >= TD_HEIGHT || r.y + r.h <= 0) continue;                 // (the bars of the cinema wait out of the screen; the diagnosis tells the others)
    if (!full && (r.x < -1 || r.y < -1 || r.x + r.w > TD_WIDTH + 1 || r.y + r.h > TD_HEIGHT + 1)) out.push(`${who(o)} at ${rectText(o)}`);
    if (typeOf(o) === 'text') { const n = layoutTextDraw(o).lines.length, want = 1 + (o.text.match(/~n~/gi) || []).length; if (n > want) broken.push(`${who(o)} in ${n} lines`); }
    if (!full) for (const z of HUD_ZONES) if (Math.min(r.x + r.w, z.x + z.w) - Math.max(r.x, z.x) > 2 && Math.min(r.y + r.h, z.y + z.h) - Math.max(r.y, z.y) > 2) hud.push(`${who(o)} over the ${z.id === 'radar' ? 'radar' : 'weapon, health and money'} (${z.x}, ${z.y}, ${z.w}, ${z.h})`);
  }
  say(out, 'partly out of the screen'); say(broken, 'the text does not fit in its width and breaks'); say(hud, 'covers a part of the screen of the game');
}

// ---------------------------------------------------------------------------------------------- the commands
const typeText = (type) => { const s = specOf(type); for (const k of [...Object.keys(PLACE), ...Object.keys(COMMON), ...Object.keys(CLICK)]) if (s[k] === (PLACE[k] || COMMON[k] || CLICK[k])) delete s[k]; return `${type}: ${sayOf(s)}`; };
const kindsText = async () => `The words of each type, besides the ones above:\n  ` + TYPES.map(typeText).join('\n  ');
const LAYER = ['front', 'back', 'forward', 'backward'];

Object.assign(COMMANDS, {
  add_textdraws: {
    about: 'draws on the screen of the player: texts, boxes, pictures of the game, models that turn and progress bars, for a HUD, a menu, a logo. The first one is under, the last one on top. look_textdraws shows it', only: 'mp', more: kindsText,
    args: {
      list: ['list!', `[{ "type": "box", "name": "back", "at": [220, 140], "size": [200, 160], "color": "#101820d0" }, { "type": "text", "text": "SHOP", "in": "back", "align": "center", "letter": 2, "font": 2 }, ...], up to 100. The screen is ${TD_WIDTH} by ${TD_HEIGHT}, [0, 0] at the top left, whatever the size of the window (at 16:9 a unit is 1.24 times wider than tall). Each one has a type (${TYPES.join(', ')}) and takes: ${sayOf({ ...PLACE, ...COMMON, ...CLICK })}`],
      group: ['text', 'a group for all of them: change_textdraws and arrange_textdraws take its name'], player: ['yes', '(true) false: the same ones for every player'],
      under: ['text', 'an id or a name: these go right under it (on top of all when not said)'],
    },
    async run(c, a) {
      if (a.list.length > 100) throw new AiError('up to 100 in one command.');
      await ready(c.job);
      const made = [], names = new Map();
      // (one may stand in another of the same command)
      const at = { ...c, p: Object.assign(Object.create(c.p), { textDraws: c.p.textDraws.slice(), find: (u) => made.find(m => m.o.uid === u)?.o || c.p.find(u), kindOf: (u) => (made.some(m => m.o.uid === u) ? 'textDraws' : c.p.kindOf(u)) }) };
      for (const [i, one_] of a.list.entries()) {
        const said = { ...(a.group !== undefined ? { group: a.group } : {}), ...(a.player !== undefined && one_.type !== 'bar' ? { player: a.player } : {}), ...one_ }, where = `TextDraw ${i + 1}${said.name ? ` (${said.name})` : ''}`;
        if (!TYPES.includes(said.type)) throw new AiError(`${where}: type is one of ${TYPES.join(', ')}.`);
        for (const [k, need] of [['text', 'text'], ['sprite', 'sprite'], ['model', 'model']]) if (said.type === k && said[need] === undefined) throw new AiError(`${where}: say ${need}.`);
        if (said.name && names.has(said.name)) throw new AiError(`${where}: another one of this command has this name.`);
        const got = await dress(baseOf(said.type), said, where, at, true);
        if (said.type === 'bar' && !got.o.name) got.o.name = newBarName(at.p.textDraws);
        names.set(got.o.name, 1); made.push(got); at.p.textDraws.push(got.o);
      }
      const under = a.under === undefined ? null : one('u', 'textDraws')(a.under, 'under', c).u;
      const uids = onList(c, 'add_textdraws', [], (list) => {
        list.splice(under ? list.findIndex(o => o.uid === under) : list.length, 0, ...made.map(m => m.o));
        return [...made.map(m => m.o.uid), ...putEffects(list, made.map(m => [m.o, m.fx]))];
      });
      checkScreen(c, uids);
      return uids;
    },
  },

  change_textdraws: {
    about: 'changes TextDraws: the text, the colors, the size, the place, the value of a bar, the effect', only: 'mp', more: kindsText,
    args: { items: ['any!', 'ids, names, the name of a group or "all"'], set: ['any!', '{ ... } with what changes, in the words of add_textdraws. at, in and name are for one only'] },
    async run(c, a) {
      await ready(c.job);
      const uids = tdsOf(c, a.items, 'change_textdraws'), set = asJson(a.set, 'change_textdraws: set');
      if (!set || typeof set !== 'object' || Array.isArray(set) || !Object.keys(set).length) throw new AiError('set is { "color": "#ffcc00" }, for example.');
      if (uids.length > 1) for (const k of ['at', 'in', 'name']) if (set[k] !== undefined) throw new AiError(`${k} is for one TextDraw, and these are ${uids.length}. arrange_textdraws moves many.`);
      const fresh = new Map();
      for (const u of uids) { const o = copyData(c.p.find(u)); fresh.set(u, await dress(o, { ...set }, `${u} (${typeOf(o)})`, c, false)); }
      const out = onList(c, 'change_textdraws', uids, (list) => {
        list.forEach((o, i) => { if (fresh.has(o.uid)) list[i] = fresh.get(o.uid).o; });
        const text = [...fresh.values()].map(m => [m.o, m.fx]);
        return putEffects(list, text);
      });
      checkScreen(c, out);
      return out;
    },
  },

  arrange_textdraws: {
    about: 'puts TextDraws in line, moves them, spaces them evenly, copies them, puts them over or under others, groups and locks them', only: 'mp',
    args: {
      items: ['any!', 'ids, names, the name of a group or "all"'], as_one: ['yes', 'the ones said move as one block (a whole menu to the middle of the screen)'],
      align: ['left|center|right|top|middle|bottom|both', 'center: across; middle: from top to bottom; both: the two'], to: ['any', 'what it aligns to: "screen", another one, or [x, y, width, height] (without it: the block they make; as_one or a single one: the screen)'],
      margin: ['number', '(0) with align to a side: units from it'], move: ['any', '[dx, dy]'], space: ['across|down', 'one after the other, in the order they are on the screen'], gap: ['number', 'with space: units between them (without it: even between the first and the last)'],
      copy: ['any', '{ "times": 3, "step": [0, 24] }: copies of them, each one this far from the last'], order: [LAYER.join('|'), 'over all, under all, or one step'], under: ['text', 'right under this one'], over: ['text', 'right over this one'],
      group: ['text', 'puts them in a group, or "none"'], lock: ['yes', 'locked, the user does not move them by mistake on the screen'],
    },
    async run(c, a) {
      await ready(c.job);
      const { items: _i, as_one: whole_, to, margin = 0, gap, ...does } = a, where = 'arrange_textdraws';
      if (!Object.values(does).some(v => v !== undefined && v !== null)) throw new AiError('say align, move, space, copy, order, under, over, group or lock.');
      const uids = tdsOf(c, a.items, where, a.lock === false), dish = uids.map(u => copyData(c.p.find(u))), rect = (l) => { const r = l.map(getTextDrawBounds), x = Math.min(...r.map(k => k.x)), y = Math.min(...r.map(k => k.y)); return { x, y, w: Math.max(...r.map(k => k.x + k.w)) - x, h: Math.max(...r.map(k => k.y + k.h)) - y }; };
      const group = a.group === undefined ? null : await fieldsOf({ group: COMMON.group }, { group: a.group }, where, c);
      const units = whole_ ? [dish] : dish.map(o => [o]), shift = (l, dx, dy) => { for (const o of l) moveAll(o, exact(dx), exact(dy)); };
      if (a.move !== undefined) { const [dx, dy] = xy(a.move, 'move'); shift(dish, dx, dy); }
      if (a.space !== undefined) {
        if (units.length < 2) throw new AiError('space takes two or more.');
        const [k, s] = a.space === 'across' ? ['x', 'w'] : ['y', 'h'], l = units.map(q => [q, rect(q)]).sort((m, n) => m[1][k] - n[1][k]), last = l.at(-1)[1];
        const free = gap ?? (last[k] + last[s] - l[0][1][k] - l.reduce((n, q) => n + q[1][s], 0)) / (l.length - 1);
        if (gap === undefined && free < 0) throw new AiError(`there is no room for them between the first and the last (${num1(-free)} missing for each one). Say gap.`);
        let next = l[0][1][k];
        for (const [q, r] of l) { const d = next - r[k]; shift(q, k === 'x' ? d : 0, k === 'y' ? d : 0); next += r[s] + free; }
      }
      if (a.align !== undefined) {
        const box = to !== undefined ? areaOf(c, to, 'to') : units.length < 2 ? areaOf(c, 'screen') : rect(dish), is = (...l) => l.includes(a.align);
        for (const q of units) {
          const r = rect(q);
          shift(q, is('center', 'both') ? box.x + (box.w - r.w) / 2 - r.x : is('left') ? box.x + margin - r.x : is('right') ? box.x + box.w - margin - r.w - r.x : 0, is('middle', 'both') ? box.y + (box.h - r.h) / 2 - r.y : is('top') ? box.y + margin - r.y : is('bottom') ? box.y + box.h - margin - r.h - r.y : 0);
        }
      }
      for (const o of dish) { if (group) Object.assign(o, group); if (a.lock !== undefined) o.locked = a.lock; }
      const copies = [];
      if (a.copy !== undefined) {
        const v = asJson(a.copy, 'copy'), times = whole(v?.times ?? 1, 1, 50, 'copy: times');
        if (times * dish.length > 200) throw new AiError('up to 200 copies in one command.');
        const step = v?.step === undefined ? null : xy(v.step, 'copy: step'), of = new Map(dish.map(o => [o.group, o.group])), ids = new Set(c.p.textDraws.map(o => o.group));
        for (let n = 1; n <= times; n++) {
          // (a group copied is another group, and a set of an effect points to its own copy)
          const twins = new Map(), tag = new Map([...of.keys()].filter(Boolean).map(g => { let k = 2; while (ids.has(`${g.slice(0, 36)}_${k}`)) k++; ids.add(`${g.slice(0, 36)}_${k}`); return [g, `${g.slice(0, 36)}_${k}`]; }));
          for (const o of dish) { const q = step || dish.length > 1 ? makeTextDraw({ ...copyData(o), uid: null, locked: false, group: tag.get(o.group) || '' }) : copyUnder(copies.at(-1) || o); if (step) moveAll(q, step[0] * n, step[1] * n); if (q.type === 'progress') q.name = newBarName([...c.p.textDraws, ...copies]); twins.set(o.uid, q); copies.push(q); }
          for (const q of twins.values()) if (q.fx?.bottomBarTD) q.fx.bottomBarTD = twins.get(q.fx.bottomBarTD)?.uid || '';
        }
        if (!step && dish.length > 1) throw new AiError('copy: say step, [dx, dy].');
      }
      const side = a.under ?? a.over, other = side === undefined ? null : one('u', 'textDraws')(side, a.under !== undefined ? 'under' : 'over', c).u;
      if (other && uids.includes(other)) throw new AiError('under and over take another one, not one of the items.');
      const out = onList(c, where, uids, (list) => {
        const now = new Map(dish.map(o => [o.uid, { ...makeTextDraw(copyData(o)), uid: o.uid }]));
        list.forEach((o, i) => { if (now.has(o.uid)) list[i] = now.get(o.uid); });
        const mine = list.filter(o => now.has(o.uid)), rest = list.filter(o => !now.has(o.uid));
        if (other || a.order === 'front' || a.order === 'back') {
          if (other && mine.some(o => isPlayerLayer(o) !== isPlayerLayer(c.p.find(other)))) throw new AiError('the ones of the player (and the bars) are always over the ones for all: change player first.');
          rest.splice(other ? rest.findIndex(o => o.uid === other) + (a.over !== undefined ? 1 : 0) : a.order === 'back' ? 0 : rest.length, 0, ...mine);
          list.splice(0, list.length, ...rest);
        } else if (a.order) {
          const up = a.order === 'forward', l = up ? [...list].reverse() : list;
          for (let i = 1; i < l.length; i++) if (now.has(l[i].uid) && !now.has(l[i - 1].uid) && isPlayerLayer(l[i]) === isPlayerLayer(l[i - 1])) [l[i - 1], l[i]] = [l[i], l[i - 1]];
          if (up) list.splice(0, list.length, ...l.reverse());
        }
        // (the copies go right over what they are copies of)
        if (copies.length) list.splice(Math.max(...list.map((o, i) => (now.has(o.uid) ? i : -1))) + 1, 0, ...copies);
        return copies.map(o => o.uid);
      });
      if (a.align !== undefined || a.move !== undefined || a.space !== undefined || copies.length) checkScreen(c, out);
      return out;
    },
  },
});

// ---------------------------------------------------------------------------------------------- to see it
const SHEET = { w: 104, h: 118, cols: 8 };
const pictures = new Map();                       // address -> its picture (the last ones asked)
async function pictureOf(url) {
  if (!pictures.has(url)) {
    if (pictures.size > 120) pictures.delete(pictures.keys().next().value);
    pictures.set(url, fetch(url).then(r => (r.ok ? r.blob() : null)).then(b => b && createImageBitmap(b)).catch(() => null));
  }
  return pictures.get(url);
}

Object.assign(ACTIONS, {
  textdraw_helps: {
    about: 'what helps the user draw in the TextDraw window: guide lines, margin, magnet, rulers and the shape of the screen. Without arguments, says how they are', only: 'mp', look: true,
    args: {
      guides_x: ['any', `the x of all the vertical guide lines, 0 to ${TD_WIDTH}; [] for none`], guides_y: ['any', `the y of the horizontal ones, 0 to ${TD_HEIGHT}`], margin: ['whole', 'units left free along the sides of the screen, 0 to 200'],
      magnet: ['yes', 'what is dragged sticks to the lines and to the others'], rulers: ['yes', 'shows the rulers and the guides'], margins: ['yes', 'shows the margin and the places of the HUD of the game'],
      screen: [Object.keys(ASPECTS).join('|'), 'the shape of the screen in the window'],
    },
    run(a) {
      const line = (v, top, k) => { if (v === undefined || v === null) return undefined; const l = [].concat(v); if (l.length > 100 || !l.every(n => Number.isFinite(n) && n >= 0 && n <= top)) throw new AiError(`textdraw_helps: ${k} is a list of numbers from 0 to ${top}.`); return l; };
      if (a.margin !== undefined && !(a.margin >= 0 && a.margin <= 200)) throw new AiError('textdraw_helps: margin goes from 0 to 200.');
      const set = { x: line(a.guides_x, TD_WIDTH, 'guides_x'), y: line(a.guides_y, TD_HEIGHT, 'guides_y'), margin: a.margin, magnet: a.magnet, rulers: a.rulers, margins: a.margins, screen: a.screen };
      const s = drawHelps(app, Object.values(set).some(v => v !== undefined) ? set : null), on = (v) => (v ? 'on' : 'off');
      return `Guide lines: x ${s.x.join(', ') || 'none'}; y ${s.y.join(', ') || 'none'}. Margin ${s.margin}. Magnet ${on(s.magnet)}, rulers ${on(s.rulers)}, margins ${on(s.margins)}. Screen ${s.screen}.`;
    },
  },
  look_textdraws: {
    about: 'a picture of the screen of the player with the TextDraws of the project and of the draft, as in the game', only: 'mp', look: true,
    args: {
      items: ['any', 'only these: ids, names or the name of a group (all of them)'], numbers: ['yes', 'draws the outline and a number on each one, and lists them'], background: ['game|dark|light', '(game) what is behind them: a picture of the game with its radar and health, or a plain color'],
      area: ['any', '[x, y, width, height]: only this part of the screen, larger'], at_ms: ['whole', 'this many ms after they appear, with the effects running (without it: as they are, without effects)'], shape: [Object.keys(ASPECTS).join('|'), `(${DEFAULT_ASPECT}) of the window of the player`],
    },
    async run(a, job) {
      const p = seen();
      await ready(job);
      const c = { p, draft: draftNow() || { names: new Map(), live: p }, pick: (k) => { const u = draftNow()?.names.get(k) || (p.find(k) ? [k] : null); if (!u) throw new AiError(`look_textdraws: there is no TextDraw or group ${JSON.stringify(k)}.`); return u; } };
      const ids = a.items === undefined ? null : new Set(tdsOf(c, a.items, 'look_textdraws', true)), tds = orderTds(p.textDraws.filter(o => !ids || ids.has(o.uid)));
      if (!tds.length) return 'There are no TextDraws in the project or in the draft. add_textdraws makes them.';
      const area = a.area === undefined ? [0, 0, TD_WIDTH, TD_HEIGHT] : asJson(a.area, 'look_textdraws: area');
      if (!isArea(area) || area[2] < 5 || area[3] < 5) throw new AiError('look_textdraws: area is [x, y, width, height], 5 by 5 or more.');
      const s = ASPECTS[a.shape || DEFAULT_ASPECT], stretch = (s.w / s.h) * area[2] / TD_WIDTH / (area[3] / TD_HEIGHT), W = Math.round(stretch >= 1.6 ? 1024 : 640 * stretch), H = Math.round(W / stretch), canvas = new OffscreenCanvas(Math.max(64, W), Math.max(64, Math.min(1024, H)));
      const g = canvas.getContext('2d'), kx = canvas.width / area[2], ky = canvas.height / area[3], ox = area[0] * kx, oy = area[1] * ky, back = a.background || 'game', bg = back === 'game' ? gameScreen() : null;
      if (bg) await until(() => bg.complete, job, 8000);
      const paint = () => {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = back === 'light' ? '#c8d0d8' : '#0a0d14'; g.fillRect(0, 0, canvas.width, canvas.height);
        if (bg?.naturalWidth) g.drawImage(bg, -ox, -oy, TD_WIDTH * kx, TD_HEIGHT * ky);
        return paintTds(g, tds, { scale: [kx / PX, ky / PY, ox, oy], still: a.at_ms === undefined, since: performance.now() - between(a.at_ms ?? 0, 0, 600000, 'look_textdraws: at_ms') });
      };
      let got = paint();
      if (got.waiting) { await until(() => !(got = paint()).waiting, job, 20000); }
      const text = [`The screen of the player${a.area === undefined ? '' : `, from ${area[0]}, ${area[1]}, ${area[2]} by ${area[3]}`}, ${a.shape || DEFAULT_ASPECT}. ${tds.length} TextDraws.`], fx = tds.filter(o => o.fx).length;
      if (fx && a.at_ms === undefined) text.push(`${fx} of them have an effect, which is not in this picture: at_ms shows it.`);
      if (got.waiting) text.push(`${got.waiting} pictures did not load in time: ask again.`);
      if (got.missing.length) text.push(`Without a picture: ${[...new Set(got.missing)].slice(0, 10).join(', ')}.`);
      if (a.numbers) {
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.font = 'bold 13px "Segoe UI", sans-serif'; g.textBaseline = 'top';
        tds.forEach((o, i) => {
          const r = getTextDrawBounds(o), x = r.x * kx - ox, y = r.y * ky - oy;
          if (x >= canvas.width || y >= canvas.height || x + r.w * kx <= 0 || y + r.h * ky <= 0) return;      // (outside the part that was asked)
          const w = g.measureText(i + 1).width + 6, put_ = [Math.max(0, Math.min(canvas.width - w, x)), Math.max(0, Math.min(canvas.height - 16, y - 16))];
          g.strokeStyle = '#00e5ff'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, r.w * kx - 1, r.h * ky - 1);
          g.fillStyle = 'rgba(0, 0, 0, 0.75)'; g.fillRect(put_[0], put_[1], w, 16); g.fillStyle = '#00e5ff'; g.fillText(i + 1, put_[0] + 3, put_[1] + 1);
          text.push(`${i + 1}: ${itemLine(p, o.uid)}`);
        });
      }
      return { text: text.join('\n'), images: [await jpeg(canvas)] };
    },
  },
  find_sprites: {
    about: 'finds pictures of the game for a sprite of add_textdraws, and shows them', only: 'mp', look: true, args: { text: ['text', 'in the name or in the library ("arrow", "radar", "card", "white")'], library: ['text', 'only of this one'], limit: ['whole', '(32, up to 64)'], from: ['whole', '(1) begins at this one'] },
    async run(a) {
      const libs = new Map(), want = a.text?.toLowerCase(), most = between(a.limit ?? 32, 1, 64, 'find_sprites: limit'), from = between(a.from ?? 1, 1, 1e6, 'find_sprites: from') - 1;
      for (const s of TEXTDRAW_SPRITES) libs.set(s.lib, (libs.get(s.lib) || 0) + 1);
      const all = 'Libraries: ' + [...libs].map(([k, n]) => `${k} (${n})`).join(', ');
      if (!want && !a.library) return all + '.\nSay text or library.';
      const l = TEXTDRAW_SPRITES.filter(s => (!a.library || s.lib.toLowerCase() === a.library.toLowerCase()) && (!want || s.value.toLowerCase().includes(want))), show = l.slice(from, from + most);
      if (!show.length) return `There is no such sprite. ${all}.`;
      const cols = Math.min(SHEET.cols, show.length), canvas = new OffscreenCanvas(cols * SHEET.w, Math.ceil(show.length / cols) * SHEET.h), g = canvas.getContext('2d'), size = [];
      g.fillStyle = '#4a5560'; g.fillRect(0, 0, canvas.width, canvas.height);
      g.font = '11px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
      const pics = await Promise.all(show.map(s => pictureOf(s.thumb || `/cache/sprites/${s.lib.toLowerCase()}/${s.name.toLowerCase()}.png`)));
      show.forEach((s, i) => {
        const x = (i % cols) * SHEET.w, y = Math.floor(i / cols) * SHEET.h, pic = pics[i], k = pic ? Math.min(88 / pic.width, 88 / pic.height, 4) : 0;
        if (pic) g.drawImage(pic, x + (SHEET.w - pic.width * k) / 2, y + 4 + (88 - pic.height * k) / 2, pic.width * k, pic.height * k);
        g.fillStyle = '#ffffff'; g.fillText(`${from + i + 1} ${s.name}`, x + SHEET.w / 2, y + 96, SHEET.w - 4);
        size.push(`${from + i + 1} ${s.value}${pic ? ` ${pic.width}x${pic.height}` : ''}`);
      });
      return { text: `${l.length} sprites${l.length > show.length ? `, these are ${from + 1} to ${from + show.length}` : ''}, with the pixels of each one:\n${size.join(', ')}`, images: [await jpeg(canvas)] };
    },
  },
  textdraw_effects: {
    about: 'lists the effects (animations) a TextDraw takes, and with names what each one takes', only: 'mp', look: true, args: { names: ['any', 'one or a list: all that they take'] },
    run(a) {
      if (a.names === undefined) return TDFX_EFFECTS.map(e => `${e.id}${e.fonts === 'any' ? '' : e.fonts === 'model' ? ' (models)' : ' (texts and boxes)'}${e.motion ? ' (open.mp)' : ''}: ${FX_SAYS[e.id]}`).join('\n') + '\n(open.mp): it moves the TextDraw, and the code for SA-MP leaves it out. A bar has no effects: it has blink, fill_in and auto_fill.';
      return [].concat(asJson(a.names, 'textdraw_effects: names')).map(n => {
        const e = TDFX_EFFECTS.find(x => x.id.toLowerCase() === String(n).toLowerCase());
        if (!e) throw new AiError(`textdraw_effects: there is no ${JSON.stringify(n)}. They are: ${fxNames().join(', ')}.`);
        return `${e.id}: ${FX_SAYS[e.id]}. ` + tdfxParams(e).map(q => `${q.k} (${ENUM[q.type] ? `${ENUM[q.type][q.def]}; ${ENUM[q.type].join(', ')}` : q.type === 'td' ? 'another TextDraw' : q.type === 'text' ? 'a text; without it, the one it has' : q.type === 'tag' ? `text ${JSON.stringify(q.def)}` : typeof q.def === 'function' ? 'from the TextDraw' : q.type === 'color' ? (q.def ? sayRGBA(q.def) : 'none') : q.def}${q.min !== undefined ? `; ${q.min} to ${q.max}` : ''})`).join(', ');
      }).join('\n') + '\nTimes are in ms. loop: it begins again at the end.';
    },
  },
});
