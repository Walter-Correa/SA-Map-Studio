// SPDX-License-Identifier: MPL-2.0
// What is done to TextDraws besides their fields: how they move, where their lines break, the order they are drawn in, and the sets an effect makes (the cinema
// bars, the box that fills). Used by the TextDraw window and by the commands of the AI: each one works on the list or on the TextDraw it is given.
import { clampPbStyle, makeTextDraw, pbMinSize } from './project.js';
import { letterboxBar, letterboxBottomSize, letterboxTopSize, makeFx, newFx } from './tdfx.js';
import { TD_HEIGHT, TD_WIDTH, textDrawRect, textDrawTextWidth } from './tdrender.js';

export const getTdAlign = (td) => td.align ?? td.alignment ?? 1;
export const isBoxOnly = (td) => td.isBox || td.text === '_' || !td.text || String(td.text).trim() === '';
export const isTextFont = (td) => td.type !== 'progress' && td.font !== 4 && td.font !== 5;
// What it is for who looks at it, and what it is called: its name, or what it says
export const tdType = (td) => (td.type === 'progress' ? 'bar' : td.font === 5 ? 'model' : td.font === 4 ? 'sprite' : td.useBox && isBoxOnly(td) ? 'box' : 'text');
export const tdName = (td) => (td.name && td.name !== 'Textdraw0' ? td.name : td.font === 5 ? `#${td.previewModel}` : isBoxOnly(td) ? '' : String(td.text));
export const exact = (v) => Math.round(v * 100) / 100;
export const newTdGroupId = () => 'tg' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
// "Keep proportions": the letters keep the standard shape, Y four times X (open.mp's advice; the game halves the
// TextDraw Y, so on screen it is the 1:2 of the game's own HUD texts)
export const LETTER_RATIO = 4;

// Occupied rectangle in 640x448 units
export function getTextDrawBounds(td) {
  if (td.type !== 'progress' && (td.font === 4 || td.font === 5)) return { x: td.x, y: td.y, w: td.textSizeX > 0 ? td.textSizeX : 80, h: td.textSizeY > 0 ? td.textSizeY : 80 };
  return textDrawRect(td);
}

// ---------- Moving and the width of the lines ----------
// TextSize X is the absolute end of the line (and of the box) of a left-aligned text, so it goes along when the text moves
export const sizeFollowsX = (td) => isTextFont(td) && (getTdAlign(td) === 1 || (Boolean(td.useBox) && getTdAlign(td) === 3));
export function shiftTd(td, mx, my) {
  if (mx) {
    if (sizeFollowsX(td)) td.textSizeX = exact((Number(td.textSizeX) || 0) + mx);
    td.x = exact((Number(td.x) || 0) + mx);
  }
  if (my) td.y = exact((Number(td.y) || 0) + my);
}
// Width at which the game breaks the lines of a text, with or without a box (CFont wrap): TextSize X minus x on the left,
// TextSize Y in the centre and x on the right (SA-MP sets no right wrap)
export function lineWidthOf(td) {
  const a = getTdAlign(td), x = Number(td.x) || 0;
  return a === 2 ? Number(td.textSizeY) || 0 : a === 3 ? x : (Number(td.textSizeX) || 0) - x;
}
export function setLineWidth(td, w) {
  const a = getTdAlign(td), x = Number(td.x) || 0;
  // wider than the screen only as far as the text itself goes
  const fit = (v, max, textEnd) => Math.ceil((v > max ? Math.min(v, Math.max(max, Math.ceil(textEnd))) : v) * 100) / 100;
  if (a === 2) td.textSizeY = fit(w, TD_WIDTH, textDrawTextWidth(td));
  else if (a === 1) td.textSizeX = fit(x + w, TD_WIDTH, x + textDrawTextWidth(td));
}
// Line width of a text without a box, where a width of 0 or less (every word on its own line) counts as the whole screen
export function usableLineWidth(td) {
  const w = lineWidthOf(td);
  if (w > 0) return w;
  return getTdAlign(td) === 2 ? TD_WIDTH : Math.max(TD_WIDTH - (Number(td.x) || 0), textDrawTextWidth(td));
}
// The box as wide as the text (aligned right the game ignores the size: it goes from the left edge of the screen to the text)
export function fitBoxToText(td, align = getTdAlign(td)) {
  const w = Math.ceil(textDrawTextWidth(td));
  if (align === 2) td.textSizeY = w; else if (align === 1) td.textSizeX = Math.round(td.x + w);
}
// Another alignment. Without a box, TextSize still says where the game breaks the lines: the new alignment gets the same line width, so
// the text keeps its lines (a new text is centred with TextSize X 0, which on the left broke every word)
export function setTdAlign(td, align) {
  const same = getTdAlign(td) === align, keep = !same && !td.useBox && isTextFont(td) ? usableLineWidth(td) : null;
  if (!same && td.useBox && isTextFont(td)) fitBoxToText(td, align);
  td.align = td.alignment = align;
  if (keep !== null) setLineWidth(td, keep);
}
// The copy sits outside the original, against the bottom edge (or the top, if it does not fit on screen)
// and in the same column (same X), as in the game the TextDraw occupies the textDrawRect rectangle
export function copyUnder(td) {
  const r = textDrawRect(td), gap = 2;
  let dy = r.h + gap;
  if (r.y + r.h + gap + r.h > TD_HEIGHT && r.y - gap - r.h >= 0) dy = -(r.h + gap);
  return makeTextDraw({ ...td, uid: null, x: td.x, y: exact(td.y + dy), locked: false, group: '' });
}
// Another model of a progress bar: a bar lies down and the others stand, and each one has its own minimum size in the include
export function setPbStyle(td, style) {
  const before = td.pbStyle | 0;
  td.pbStyle = clampPbStyle(style);
  if (before === 0 && td.pbStyle !== 0 && td.pbHeight < td.pbWidth * 0.6) { td.pbWidth = 40; td.pbHeight = 50; }
  if (td.pbStyle === 0 && before !== 0 && td.pbHeight > td.pbWidth * 0.6) { td.pbWidth = 120; td.pbHeight = 12; }
  if (!td.pbSegments) td.pbSegments = 24;
  const min = pbMinSize(td.pbStyle);
  td.pbWidth = Math.max(min.w, Number(td.pbWidth) || 0);
  td.pbHeight = Math.max(min.h, Number(td.pbHeight) || 0);
}
// The name of a new bar: progress_0, progress_1...
export function newBarName(tds) {
  const used = new Set(tds.filter(o => o.type === 'progress').map(o => o.name));
  let n = 0;
  while (used.has(`progress_${n}`)) n++;
  return `progress_${n}`;
}

// ---------- The order they are drawn in ----------
// SA-MP draws in ID order: what is created first sits underneath. Player TextDraws (and the bars, which are player ones) come after all
// the global ones, so they are always on top of them. The list keeps this order: globals first, then player ones, each group in creation order.
export const isPlayerLayer = (td) => Boolean(td?.isPlayer) || td?.type === 'progress';
export const orderTds = (tds) => [...tds.filter(o => !isPlayerLayer(o)), ...tds.filter(o => isPlayerLayer(o))];

// ---------- The sets an effect makes ----------
// Cinema bars like the demo: two new black full-width boxes (the top one runs LetterboxPlayerTextDraw and moves the
// bottom one) right before the chosen TextDraw in the list, and the chosen one fades in (FadeIn, the same time as the
// bars). Only a TextDraw that already is a full-width bar (an imported one) becomes the top bar itself.
const isLetterboxBar = (o) => Boolean(o && o.type !== 'progress' && o.useBox && o.text === '_' && !(Number(o.letterSizeX) > 0) && Number(o.x) === 0 && Number(o.textSizeX) >= 640);
function setupLetterbox(tds, td) {
  let top = td;
  if (!isLetterboxBar(td)) {
    const fx = td.fx;
    td.fx = makeFx({ type: 'fadeIn', duration: fx.duration, fadeBox: true, targetAlpha: 255 }, td);
    top = makeTextDraw({ tdv: 2, isPlayer: Boolean(td.isPlayer) });
    top.fx = { ...fx, bottomBarTD: '' };
    tds.splice(tds.indexOf(td), 0, top);
  }
  letterboxBar(top, true, top.fx.barHeight);
  let bottom = tds.find(o => o.uid === top.fx.bottomBarTD && o !== top && o.type !== 'progress');
  if (!bottom) {
    bottom = makeTextDraw({ tdv: 2, isPlayer: Boolean(top.isPlayer) });
    tds.splice(tds.indexOf(top) + 1, 0, bottom);
    top.fx.bottomBarTD = bottom.uid;
  }
  letterboxBar(bottom, false, top.fx.barHeight);
  return top;
}
// The cinema set of a TextDraw: top bar (letterbox), bottom bar and the text that fades in right after them
function letterboxSet(tds, td) {
  let i = tds.indexOf(td);
  if (td.fx?.type === 'fadeIn') i -= 2;
  else if (td.fx?.type !== 'letterbox') return null;
  const top = tds[i];
  if (!top || top.fx?.type !== 'letterbox') return null;
  const bottom = tds.find(o => o.uid === top.fx.bottomBarTD && o !== top) || null;
  const next = tds[i + (bottom && tds[i + 1] === bottom ? 2 : 1)];
  const text = next && next.fx?.type === 'fadeIn' && !isLetterboxBar(next) ? next : null;
  if (td.fx?.type === 'fadeIn' && text !== td) return null;
  return { top, bottom, text };
}
// Takes the cinema bars out when the effect of their set changes; returns the TextDraw that gets the new effect
function removeLetterbox(tds, td) {
  const set = letterboxSet(tds, td);
  if (!set) return td;
  const drop = (o) => { const k = o ? tds.indexOf(o) : -1; if (k >= 0) tds.splice(k, 1); };
  const shared = (o) => tds.some(x => x !== set.top && x.fx?.type === 'letterbox' && x.fx.bottomBarTD === o.uid);
  if (set.bottom && isLetterboxBar(set.bottom) && !set.bottom.fx && !shared(set.bottom)) drop(set.bottom);
  if (set.text) {
    // Bars made for a text: both go and the text loses the fade that came with them
    drop(set.top);
    set.text.fx = null;
    return set.text;
  }
  set.top.fx = null;
  return set.top;
}
// Box fill like the demo: the include resizes the box of the TextDraw it runs on, and on a text that box size is also
// where the text breaks into lines, so the demo fills a bar of its own ("_", aligned left, letter size X 0) under the
// text and counts 0 to 100 % on the text (CountPlayerTextDrawNumber) with the same time and curve.
const isFillBar = (o) => Boolean(o && o.type !== 'progress' && o.useBox && o.text === '_' && !(Number(o.letterSizeX) > 0) && getTdAlign(o) !== 2);
function setupFill(tds, text) {
  const fx = text.fx;
  const r = textDrawRect({ ...text, text: `${text.text} (100%)`, fx: null });
  const left = exact(r.x), right = exact(r.x + Math.max(20, r.w));
  const bar = makeTextDraw({
    tdv: 2, isPlayer: Boolean(text.isPlayer), text: '_', x: left, y: exact(r.y + r.h + 3), font: 1, letterSizeX: 0,
    letterSizeY: Math.max(0.25, exact((Number(text.letterSizeY) || 1.4) * 0.5)), textSizeX: left, textSizeY: 0,
    color: 0x2ECC7100, useBox: 1, boxColor: 0x2ECC71EE, align: 1, alignment: 1, shadow: 0, outline: 0, proportional: 1,
  });
  bar.fx = makeFx({ type: 'fill', startWidth: left, targetWidth: right, duration: fx.duration, easing: fx.easing, lineHeight: 0, loop: fx.loop }, bar);
  text.fx = makeFx({ type: 'count', startValue: 0, targetValue: 100, duration: fx.duration, prefix: `${text.text} (`, suffix: '%)', easing: fx.easing, loop: fx.loop }, text);
  tds.splice(tds.indexOf(text), 0, bar);
  return bar;
}
// The fill set (the bar made for a text and the count on the text right after it) leaves when either effect changes
function removeFillSet(tds, td) {
  const i = tds.indexOf(td);
  const bar = td.fx?.type === 'fill' ? td : td.fx?.type === 'count' ? tds[i - 1] : null;
  const text = bar && tds[tds.indexOf(bar) + 1];
  if (!bar || !isFillBar(bar) || bar.fx?.type !== 'fill' || !text || text.fx?.type !== 'count' || isBoxOnly(text)) return td;
  tds.splice(tds.indexOf(bar), 1);
  text.fx = null;
  return text;
}
// Another effect ('': none), with these parameters or the ones of the include. The old effect leaves completely: what was made for it in the
// list goes away with it, and the new effect goes to the text. Gives the TextDraw that stays chosen; the list may have changed
export function setTdEffect(tds, td, type, params = null) {
  const target = removeFillSet(tds, removeLetterbox(tds, td));
  target.fx = !type ? null : params ? makeFx({ ...params, type }, target) : newFx(type, target);
  if (target.fx?.type === 'letterbox') return setupLetterbox(tds, target);
  return target.fx?.type === 'fill' && !isBoxOnly(target) ? setupFill(tds, target) : target;
}

// The two TextDraws of a set made like the demo (fill bar + count text, cinema top bar + fading text) run together:
// time, curve and Repeat changed on one go to the other too
function linkedFx(tds, td) {
  const i = tds.indexOf(td);
  if (td.fx?.type === 'fill' && isFillBar(td)) { const n = tds[i + 1]; if (n?.fx?.type === 'count' && !isBoxOnly(n)) return n; }
  if (td.fx?.type === 'count') { const b = tds[i - 1]; if (b?.fx?.type === 'fill' && isFillBar(b)) return b; }
  const set = (td.fx?.type === 'letterbox' || td.fx?.type === 'fadeIn') ? letterboxSet(tds, td) : null;
  if (set?.text) return td === set.top ? set.text : set.top;
  return null;
}
export function syncLinkedFx(tds, td, key) {
  // (the height of the cinema bars comes from their letter size)
  if (td.fx?.type === 'letterbox' && key === 'barHeight') {
    td.letterSizeY = letterboxTopSize(td.fx.barHeight);
    const bottom = tds.find(o => o.uid === td.fx.bottomBarTD);
    if (bottom) bottom.letterSizeY = letterboxBottomSize(td.fx.barHeight);
  }
  if (!['duration', 'easing', 'loop'].includes(key)) return;
  const other = linkedFx(tds, td);
  if (!other || !(key in other.fx)) return;
  other.fx = makeFx({ ...other.fx, [key]: td.fx[key] }, other);
}
