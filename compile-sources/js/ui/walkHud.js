// SPDX-License-Identifier: MPL-2.0
// What the player has and sees in "Test in editor" (ui/walkTest.js), so what the project gives or takes can be checked: health, armour, money, wanted
// level and weapon at the top right, the radar with the icons of the map, the gang zones (Multiplayer) and where a race or a sequence leads, and the
// TextDraws and bars of the project with their effects (Multiplayer). It is the screen of the game in its own places (640 x 448, stretched to
// the window as the game does). A button of the bar hides it all.
import { app } from './common.js';
import { drawTextDraw, TD_SCREEN, TD_WIDTH, TD_HEIGHT } from '../editor/tdrender.js';
import { paintTextDraws, stopPainting, isAnimated } from './textdrawEditor.js';
import { WEAPONS } from '../world/spWeapons.js';
import { slotOf } from '../world/combat.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { gzColorToRgba } from '../world/gangzones.js';
import { getMapIconUrl } from '../world/mapicons.js';
import { t } from './i18n.js';
import { game } from '../editor/pawnText.js';
import { plainLetters } from '../formats/cleo.js';

const UX = TD_SCREEN.w / TD_WIDTH, UY = TD_SCREEN.h / TD_HEIGHT;
const RADAR = { x: 40, y: 344, w: 94, h: 76 };      // where the game draws it, in its 640 x 448
const CX = RADAR.x + RADAR.w / 2, CY = RADAR.y + RADAR.h / 2;
const AREA = { x: 10, y: 326, w: 144, h: 112 };    // the canvas of the radar: its ring, the icons at its edge and the height of an aircraft
const GRAY = 0xE1E1E1FF, BLUE = 0xACCBF1FF;
// Shots in the clip of each weapon (the game shows them apart)
const CLIP = { 22: 17, 23: 17, 24: 7, 25: 1, 26: 2, 27: 7, 28: 50, 29: 30, 30: 30, 31: 50, 32: 50, 33: 1, 34: 1, 37: 500, 38: 500, 41: 500, 42: 500, 43: 36 };
const RANGE = 180, RANGE_FAST = 350;               // m from the middle of the radar to its edge, on foot and in a fast vehicle
const MAP = 6000;                                  // m: the side of the picture of the map
const FULL = 100;                                  // health and armour
const LOW = 10, BLINK = 264;                       // health under which its bar blinks, and ms it is hidden and shown
const RADAR_EVERY = 0.05;                          // s between two drawings of the radar

let mapPic = null;
const icons = new Map();
function icon(type) {
  let img = icons.get(type);
  if (!img) { img = new Image(); img.src = getMapIconUrl(type); icons.set(type, img); }
  return img.complete && img.naturalWidth ? img : null;
}
// A picture of the HUD of the game (its hud.txd), and the same one in black
const sprites = new Map(), blacks = new Map();
export function sprite(name) {
  let img = sprites.get(name);
  if (!img) { img = new Image(); img.src = `/cache/sprites/hud/${name}.png`; sprites.set(name, img); }
  return img.complete && img.naturalWidth ? img : null;
}
function black(name) {
  const img = sprite(name);
  if (!img || blacks.has(name)) return blacks.get(name);
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillRect(0, 0, c.width, c.height);
  blacks.set(name, c);
  return c;
}

// A text of the editor on the screen of the game, written the way the exported scripts write it: plain letters, the fonts of the game have no
// accents (Multiplayer: in English for the other alphabets; Singleplayer: Cyrillic in Latin letters)
export const onScreen = (key) => plainLetters(app.project?.mode === 'sp' ? t(key) : game(key));

export class WalkHud {
  // api: see ui/walkTest.js (now, at, sp, marks()); screen: ui/walkScreen.js
  constructor(api, screen) {
    this.api = api;
    this.sp = api.sp;
    this.on = true;
    this.health = FULL; this.armour = 0; this.stars = 0; this.most = 6; this.proof = false;
    this.air = null;                                 // his breath (0 to 100), seen while he swims and until it is back
    this.money = api.sp ? 10000 : 0;               // (in Singleplayer things have a price: enough to buy some)
    this.guns = new Map(); this.clip = 0;          // weapon -> ammunition; what is in the clip of the one in his hand (ui/walkFight.js)
    this.gun = 0;                                  // the one in his hand
    this.gunPics = new Map(); this.pics = 0;       // model -> its picture (null: none yet)
    this.screen = screen;
    this.radar = screen.canvas('walk-radar', AREA.x / TD_WIDTH, AREA.y / TD_HEIGHT, AREA.w / TD_WIDTH, AREA.h / TD_HEIGHT);
    this.tds = api.sp ? null : screen.canvas('walk-tds');
    this.radarAt = -1; this.tdsDirty = true; this.tdsAt = 0; this.since = performance.now();
    this.moving = false;
    if (!mapPic) { mapPic = new Image(); mapPic.src = '/api/radarmap'; }
    this.projectChanged();
  }

  // ------------------------------------------------------------- what he has
  heal(n) { this.health = n > 0 ? Math.min(FULL, this.health + n) : FULL; }
  // true when it killed him
  hurt(n) {
    if (this.proof || this.health <= 0) return false;
    const a = Math.min(this.armour, n);
    this.armour -= a;
    this.health = Math.max(0, this.health - (n - a));
    return this.health <= 0;
  }
  setArmour(n) { this.armour = Math.max(0, Math.min(FULL, n)); }
  wanted(op, n) {
    if (op === 'max') this.most = n;
    this.stars = Math.max(0, Math.min(this.most, op === 'add' ? this.stars + n : op === 'sub' ? this.stars - n : op === 'max' ? this.stars : n));
  }
  give(id, ammo) {
    if (!(id > 0)) return;
    // (one weapon of each kind, as in the game: the new one takes the place of the other, with its ammo when it is a shotgun, a submachine gun or a rifle)
    const kind = slotOf(id);
    for (const [g, n] of this.guns) if (g !== id && slotOf(g) === kind) { this.guns.delete(g); if (kind > 2 && kind < 6) ammo = (ammo | 0) + n; }
    this.guns.set(id, Math.min(99999, (this.guns.get(id) || 0) + Math.max(1, ammo | 0)));
    this.gun = id;
  }
  pay(price) { if (price > 0 && this.money < price) return false; this.money -= price > 0 ? price : 0; return true; }
  reborn() { this.health = FULL; this.armour = 0; this.stars = 0; this.guns.clear(); this.gun = 0; this.proof = false; }

  // ------------------------------------------------------------- the top right corner, on the canvas of the texts
  // (with little health its bar comes and goes)
  get gone() { return this.health < LOW && performance.now() % (2 * BLINK) < BLINK; }
  key() { return this.on ? `${Math.ceil(this.health)},${this.gone},${Math.ceil(this.armour)},${this.air === null ? '' : Math.ceil(this.air)},${this.money},${this.stars},${this.gun},${this.guns.get(this.gun) || 0},${this.clip},${$time()},${this.pics}` : ''; }
  // The places, the sizes and the colours of the game (CHud), in its 640 x 448
  draw(ctx) {
    if (!this.on) return;
    const text = (s, x, y, lx, ly, color, font = 3, align = 3, outline = 2) => drawTextDraw(ctx, {
      text: s, x, y, font, letterSizeX: lx, letterSizeY: ly * 2, color, align, outline, proportional: 1, backgroundColor: 0x000000FF, textSizeX: 640, textSizeY: 640,
    });
    text($time(), 608, 22, 0.55, 1.1, GRAY);
    const bar = (y, v, color) => {
      const x = 546.1 * UX, w = 61.9 * UX, h = 9 * UY, b = 2 * UX;
      ctx.fillStyle = '#000'; ctx.fillRect(x, y * UY, w, h);
      ctx.fillStyle = color; ctx.globalAlpha = 0.4; ctx.fillRect(x + b, y * UY + b, w - 2 * b, h - 2 * b); ctx.globalAlpha = 1;
      ctx.fillRect(x + b, y * UY + b, (w - 2 * b) * v / FULL, h - 2 * b);
    };
    if (this.armour > 0) bar(45, this.armour, '#e1e1e1');
    if (this.air !== null) bar(56, this.air, '#acbde8');
    if (!this.gone) bar(67, this.health, '#b4191d');
    const m = Math.abs(Math.round(this.money));
    text(`${this.money < 0 ? '-' : ''}$${String(m).padStart(this.money < 0 ? 7 : 8, '0')}`, 608, 77, 0.55, 1.1, this.money < 0 ? 0xB4191DFF : 0x36682CFF);
    // the weapon in his hand: its picture and what is left of it (out of the clip and in it)
    const gun = this.gun && (WEAPONS.find(w => w.id === this.gun) || ALL_WEAPONS.find(w => w.weaponId === this.gun)), pic = gun ? this.gunPicture(gun) : sprite('fist');
    if (pic) ctx.drawImage(pic, 497 * UX, 20 * UY, 47 * UX, 58 * UY); else if (gun) text(t(gun.name), 541, 46, 0.24, 0.55, GRAY, 1, 3, 1);
    if (gun && !gun.melee && this.gun > 15) {
      const all = this.guns.get(this.gun) || 0, clip = CLIP[this.gun] || 0, now = Math.min(this.clip, all);
      text(clip > 1 && clip < 1000 ? `${Math.min(9999, all - now)}-${now}` : String(all), 520.5, 63, 0.3, 0.7, BLUE, 1, 2, 1);
    }
    if (this.stars > 0) for (let i = 0; i < this.stars; i++) text(']', 611 - 18 * i, 102, 0.605, 1.21, 0x906210FF, 0, 3, 1);
  }
  // The picture of a weapon is in its own textures
  gunPicture(gun) {
    const model = gun.id > 100 ? gun.id : gun.model, had = this.gunPics.get(model);
    if (had !== undefined) return had;
    this.gunPics.set(model, null);
    const def = app.gd.models.get(+model), make = (name) => app.texlib?.large(def.txd, name).catch(() => null);
    if (def?.txd) Promise.resolve(make(`${def.model}icon`)).then(async (url) => {
      if (!url) return;
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => {});
      URL.revokeObjectURL(url);
      if (img.naturalWidth) { this.gunPics.set(model, img); this.pics++; }
    });
    return null;
  }

  // ------------------------------------------------------------- the radar
  // view: { x, y (the middle), z, yaw (the camera), heading, speed (m/s), inside: in an interior, plane: how much it is tilted (null: not in one), high:
  // its height is shown }
  drawRadar(view, marks) {
    const c = this.radar, ctx = c.getContext('2d'), ux = c.width / AREA.w, uy = c.height / AREA.h;
    const range = view.plane != null ? 340 + 10 * Math.max(0, Math.min(1, (view.z / 200 - 0.3) / 0.6)) : view.car ? RANGE + (RANGE_FAST - RANGE) * Math.max(0, Math.min(1, (view.speed - 15) / 30)) : RANGE;
    const sin = Math.sin(view.yaw), cos = Math.cos(view.yaw), rx = RADAR.w / 2, ry = RADAR.h / 2, sx = rx / range, sy = ry / range;
    const units = () => ctx.setTransform(ux, 0, 0, uy, -AREA.x * ux, -AREA.y * uy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    units();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.beginPath(); ctx.ellipse(CX, CY, rx + 1, ry + 1, 0, 0, Math.PI * 2);
    if (!view.inside) { ctx.fillStyle = '#6e88a8'; ctx.fill(); }
    ctx.clip();
    // the map turns with the camera: what is ahead is at the top
    const at = (x, y) => { const dx = x - view.x, dy = y - view.y; return [CX + sx * (dx * sin - dy * cos), CY - sy * (dx * cos + dy * sin)]; };
    if (!view.inside && mapPic?.complete && mapPic.naturalWidth) {
      const k = MAP / mapPic.naturalWidth, [ex, ey] = at(-MAP / 2, MAP / 2);
      ctx.transform(sx * sin * k, -sy * cos * k, sx * cos * k, sy * sin * k, ex, ey);
      ctx.drawImage(mapPic, 0, 0);
      units();
    }
    if (!this.sp && !view.inside) for (const z of app.project.gangZones || []) {
      ctx.fillStyle = gzColorToRgba(z.color);
      ctx.beginPath();
      [[z.minx, z.miny], [z.maxx, z.miny], [z.maxx, z.maxy], [z.minx, z.maxy]].forEach(([x, y], i) => { const p = at(x, y); if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
      ctx.fill();
    }
    ctx.restore();
    const turned = (img, x, y, w, h, angle) => { ctx.save(); ctx.translate(x, y); ctx.scale(w / 8, h / 8); ctx.rotate(angle); const r = 8 * Math.SQRT1_2; ctx.drawImage(img, -r, -r, 2 * r, 2 * r); ctx.restore(); };
    const ring = view.plane != null && sprite('radarringplane');
    if (ring) turned(ring, CX, CY, 78, 59, view.plane);
    if (view.high) {
      ctx.fillStyle = 'rgba(10,10,10,.39)'; ctx.fillRect(20, RADAR.y, 10, RADAR.h);
      ctx.fillStyle = 'rgba(200,200,200,.78)'; ctx.fillRect(15, RADAR.y + RADAR.h - Math.max(0, Math.min(RADAR.h, RADAR.h * view.z / (view.z <= 200 ? 200 : 950))), 20, 1.2);
    }
    // the ring around it: a quarter of a disc, four times
    const disc = black('radardisc');
    if (disc) for (const [fx, fy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { ctx.save(); ctx.translate(CX, CY); ctx.scale(fx, fy); ctx.drawImage(disc, -51, -42, 51, 42); ctx.restore(); }
    else { ctx.lineWidth = 3.4; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.ellipse(CX, CY, rx + 1.2, ry + 1.2, 0, 0, Math.PI * 2); ctx.stroke(); }
    // what goes to the edge when it is far
    const spot = (x, y, edge) => {
      const p = at(x, y), d = Math.hypot((p[0] - CX) / rx, (p[1] - CY) / ry);
      return d <= 1 ? p : edge ? [CX + (p[0] - CX) / d, CY + (p[1] - CY) / d] : null;
    };
    const pic = (img, p) => ctx.drawImage(img, p[0] - 8, p[1] - 8, 16, 16), north = icon(4);
    if (north) pic(north, spot(view.x, view.y + range * Math.SQRT2, true));
    for (const m of marks) {
      const p = spot(m.x, m.y, m.edge);
      if (!p) continue;
      const img = m.icon ? icon(m.icon) : null;
      if (img) { pic(img, p); continue; }
      // (above him it points up, below him down)
      const dz = m.z == null || view.z == null ? 0 : m.z - view.z, shape = dz > 2 ? 1 : dz < -4 ? -1 : 0;
      for (const [r, color] of [[4.2, '#000'], [2.9, m.color || '#e8322e']]) {
        ctx.fillStyle = color; ctx.beginPath();
        if (shape) { ctx.moveTo(p[0] - r, p[1] + r * shape * 0.8); ctx.lineTo(p[0] + r, p[1] + r * shape * 0.8); ctx.lineTo(p[0], p[1] - r * shape); } else ctx.rect(p[0] - r * 0.8, p[1] - r * 0.8, r * 1.6, r * 1.6);
        ctx.fill();
      }
    }
    // him, the way he faces (up when the camera is behind him)
    const me = icon(2);
    if (me) turned(me, CX, CY, 8, 8, view.yaw - Math.PI / 2 - view.heading);
  }

  // ------------------------------------------------------------- every frame
  projectChanged() { this.tdsDirty = true; this.moving = !this.sp && (app.project.textDraws || []).some(isAnimated); }
  tick(view, marks) {
    if (!this.on) return;
    const now = this.api.now();
    if (now - this.radarAt >= RADAR_EVERY || now < this.radarAt) { this.radarAt = now; this.drawRadar(view, marks()); }
    if (this.tds && (this.tdsDirty || (this.moving && performance.now() - this.tdsAt > 40))) {
      this.tdsDirty = false; this.tdsAt = performance.now();
      if ((app.project.textDraws || []).length || this.painted) paintTextDraws(this.tds.getContext('2d'), this.since, () => { this.tdsDirty = true; }, this.screen.k);
      this.painted = (app.project.textDraws || []).length > 0;
    }
  }
  show(on) {
    this.on = on;
    for (const c of [this.tds, this.radar]) if (c) c.style.display = on ? '' : 'none';
    if (on) { this.radarAt = -1; this.tdsDirty = true; }
  }
  // The canvases have another size
  resized() { this.radarAt = -1; this.tdsDirty = true; }
  dispose() { stopPainting(); }
}
// The time of the map, as the clock of the game shows it
const two = (v) => String(v).padStart(2, '0');
const $time = () => (app.clock ? `${two(app.clock.hour)}:${two(app.clock.minute)}` : document.getElementById('viewTime')?.value || '12:00');
