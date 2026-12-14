// SPDX-License-Identifier: MPL-2.0
// Layout aids of the TextDraw editor: screen shapes, rulers, the game HUD area and the magnet (snapping to guides,
// margins and to the edges and centres of the other items). Everything here works in 640x448 units.
import { TD_WIDTH, TD_HEIGHT } from '../editor/tdrender.js';

export const RULER = 20;   // thickness of the rulers, in CSS pixels
export const SNAP_PX = 6;  // distance (CSS pixels) at which the magnet pulls
export const ZOOM_MAX = 32;

// Screen shapes. The SA-MP client stretches the 640x448 virtual screen over the whole window, whatever its shape:
// only the width of a unit changes, so the same TextDraw gets wider on a wider screen.
export const ASPECTS = {
  '4:3': { w: 4, h: 3, res: '1024 × 768' },
  '16:10': { w: 16, h: 10, res: '1680 × 1050' },
  '16:9': { w: 16, h: 9, res: '1920 × 1080' },
  '21:9': { w: 64, h: 27, res: '2560 × 1080' },
};
export const DEFAULT_ASPECT = '16:9';
// How many times wider than tall one unit is on that screen: (W / 640) / (H / 448); 1 would be square
export const unitStretch = (key) => { const a = ASPECTS[key] || ASPECTS[DEFAULT_ASPECT]; return (a.w / a.h) * TD_HEIGHT / TD_WIDTH; };

// Parts of the screen taken by the game HUD (measured on the game's own screen, in 640x448 units). The HUD is
// drawn in the same virtual units, so these places do not move with the shape of the screen.
export const HUD_ZONES = [
  { id: 'radar', label: 'RADAR', x: 28, y: 332, w: 86, h: 102 },
  { id: 'hud', label: 'HUD', x: 494, y: 18, w: 118, h: 118 },
];

// Steps of the ruler: a numbered mark every `major` units and small marks every `minor`
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200];
export function rulerSteps(pxPerUnit) {
  const major = STEPS.find(s => s * pxPerUnit >= 46) || 200;
  const minor = [major / 10, major / 5, major / 2, major].find(s => s >= 0.1 && s * pxPerUnit >= 6) || major;
  return { major, minor };
}

const fmt = (v) => String(Math.round(v * 100) / 100);

// Draws one ruler. o: { ctx, horizontal, x, y, len, from (unit at the start), ppu (CSS px per unit), dpr,
// guides: [values], band: [start, end] | null (the selection), mark: value | null (the mouse), colors }
export function drawRuler(o) {
  const { ctx, horizontal, x, y, len, from, ppu, dpr, colors } = o;
  const max = horizontal ? TD_WIDTH : TD_HEIGHT;
  const to = from + len / ppu;
  const pos = (v) => (v - from) * ppu;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.beginPath();
  if (horizontal) ctx.rect(x, y, len, RULER); else ctx.rect(x, y, RULER, len);
  ctx.clip();
  ctx.fillStyle = colors.bg;
  if (horizontal) ctx.fillRect(x, y, len, RULER); else ctx.fillRect(x, y, RULER, len);
  // the selection, as a band
  if (o.band) {
    const a = pos(o.band[0]), b = pos(o.band[1]);
    ctx.fillStyle = colors.band;
    if (horizontal) ctx.fillRect(x + a, y, b - a, RULER); else ctx.fillRect(x, y + a, RULER, b - a);
  }
  const { major, minor } = rulerSteps(ppu);
  ctx.strokeStyle = colors.tick;
  ctx.fillStyle = colors.text;
  ctx.lineWidth = 1;
  ctx.font = '10px "Segoe UI", sans-serif';
  ctx.textBaseline = 'top';
  ctx.beginPath();
  const start = Math.max(0, Math.floor(from / minor) * minor);
  for (let v = start; v <= Math.min(max, to) + 1e-6; v += minor) {
    const vv = Math.round(v * 1000) / 1000;
    const isMajor = Math.abs(vv / major - Math.round(vv / major)) < 1e-6;
    const half = !isMajor && Math.abs(vv / (major / 2) - Math.round(vv / (major / 2))) < 1e-6;
    const h = isMajor ? RULER - 4 : half ? 8 : 4;
    const p = Math.round(pos(vv)) + 0.5;
    if (horizontal) { ctx.moveTo(x + p, y + RULER); ctx.lineTo(x + p, y + RULER - h); }
    else { ctx.moveTo(x + RULER, y + p); ctx.lineTo(x + RULER - h, y + p); }
    if (isMajor) {
      if (horizontal) ctx.fillText(fmt(vv), x + p + 3, y + 2);
      else {
        ctx.save();
        ctx.translate(x + 2, y + p + 3);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(fmt(vv), 0, -RULER + 4);
        ctx.restore();
      }
    }
  }
  ctx.stroke();
  // outside the 640x448 screen
  ctx.fillStyle = colors.out;
  const s0 = pos(0), s1 = pos(max);
  if (horizontal) { if (s0 > 0) ctx.fillRect(x, y, s0, RULER); if (s1 < len) ctx.fillRect(x + s1, y, len - s1, RULER); }
  else { if (s0 > 0) ctx.fillRect(x, y, RULER, s0); if (s1 < len) ctx.fillRect(x, y + s1, RULER, len - s1); }
  // guides: a small triangle pointing to the screen
  ctx.fillStyle = colors.guide;
  for (const g of o.guides || []) {
    const p = pos(g);
    if (p < -6 || p > len + 6) continue;
    ctx.beginPath();
    if (horizontal) { ctx.moveTo(x + p - 5, y + RULER - 7); ctx.lineTo(x + p + 5, y + RULER - 7); ctx.lineTo(x + p, y + RULER); }
    else { ctx.moveTo(x + RULER - 7, y + p - 5); ctx.lineTo(x + RULER - 7, y + p + 5); ctx.lineTo(x + RULER, y + p); }
    ctx.fill();
  }
  // the mouse
  if (o.mark !== null && o.mark !== undefined) {
    const p = Math.round(pos(o.mark)) + 0.5;
    ctx.strokeStyle = colors.mark;
    ctx.beginPath();
    if (horizontal) { ctx.moveTo(x + p, y); ctx.lineTo(x + p, y + RULER); } else { ctx.moveTo(x, y + p); ctx.lineTo(x + RULER, y + p); }
    ctx.stroke();
  }
  ctx.strokeStyle = colors.edge;
  ctx.beginPath();
  if (horizontal) { ctx.moveTo(x, y + RULER - 0.5); ctx.lineTo(x + len, y + RULER - 0.5); }
  else { ctx.moveTo(x + RULER - 0.5, y); ctx.lineTo(x + RULER - 0.5, y + len); }
  ctx.stroke();
  ctx.restore();
}

// Lines that attract, along one axis ('x': vertical lines, 'y': horizontal lines).
// o: { axis, guides, margin (or null), hud (bool), others: [bounds] }
export function snapTargets(o) {
  const x = o.axis === 'x';
  const size = x ? TD_WIDTH : TD_HEIGHT;
  const list = [
    { v: 0, kind: 'screen' }, { v: size / 2, kind: 'screen' }, { v: size, kind: 'screen' },
  ];
  for (const g of o.guides || []) list.push({ v: g, kind: 'guide' });
  if (o.margin > 0) list.push({ v: o.margin, kind: 'margin' }, { v: size - o.margin, kind: 'margin' });
  if (o.hud) for (const z of HUD_ZONES) {
    if (x) list.push({ v: z.x, kind: 'hud' }, { v: z.x + z.w, kind: 'hud' });
    else list.push({ v: z.y, kind: 'hud' }, { v: z.y + z.h, kind: 'hud' });
  }
  for (const b of o.others || []) {
    const a = x ? b.x : b.y, len = x ? b.w : b.h;
    list.push({ v: a, kind: 'item', b }, { v: a + len / 2, kind: 'item', b }, { v: a + len, kind: 'item', b });
  }
  return list;
}

// Best pull for the points `cands` (edges and centre of what moves) towards the targets, within `limit` units.
// Returns { d, v } (how much to move and the line it lands on) or null.
export function bestSnap(cands, targets, limit) {
  let best = null;
  for (const c of cands) for (const tg of targets) {
    const d = tg.v - c;
    if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, v: tg.v, kind: tg.kind };
  }
  return best;
}

// Edges and centre of a rectangle along one axis
export const edgesOf = (b, axis) => (axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]);

// Rectangle around several
export function unionBounds(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of list) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
