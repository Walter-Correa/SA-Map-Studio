// SPDX-License-Identifier: MPL-2.0
// The problems "Test in editor" (ui/walkTest.js) finds on the way: where he got caught, fell into a gap or went through a thin wall or an object with no
// collision. Each one keeps where it happened and what it was with, so the list, during the test (ui/walkTools.js) and after it, says which item it is,
// what it goes with and where, and takes the camera or the person to the place or to where the item is now.
import * as THREE from 'three';
import { app, esc, fmt } from './common.js';
import { t } from './i18n.js';
import { zoneLabel } from '../editor/zones.js';
import { vehicleName } from '../world/vehicleNames.js';
import { ALL_WEAPONS } from '../world/weapons.js';
import { clockNow } from '../world/clock.js';

export const KIND = {
  stuck: () => t('Ficou preso'), gap: () => t('Caiu num vão'), thin: () => t('Atravessou uma parede fina'), ghost: () => t('Atravessou um objeto sem colisão'),
};
const KINDS = {
  objects: () => t('Objeto'), vehicles: () => t('Veículo'), actors: () => t('NPC'), pickups: () => t('Pickup'), checkpoints: () => t('Checkpoint'), labels: () => t('Texto 3D'),
  mapIcons: () => t('Ícone no mapa'), doors: () => t('Entrada'), areas: () => t('Área'),
};

// The name of an item for who tests: what the user wrote, the vehicle, the weapon or the model, and what it is when it has none of them
export function itemName(uid) {
  const o = app.project.find(uid);
  if (!o) return '';
  const own = String(o.name || o.comment || '').replace(/^\/\/\s*/, '').trim();
  if (own) return own;
  const kind = app.project.kindOf(uid), def = o.model !== undefined && app.gd.models.get(o.model);
  if (kind === 'vehicles') return vehicleName(o.model);
  const gun = def && ALL_WEAPONS.find(w => w.id === o.model);
  if (gun) return t(gun.name);
  return def?.model || (o.model !== undefined && o.model !== null ? String(o.model) : KINDS[kind]?.() || '');
}

// c: the collider it was with (world/walkCol.js), an item of the project or a building of the map; detail: a function that says more of it
export function makeIssue(kind, x, y, z, c, detail, at) {
  return { kind, x, y, z, detail, at, uid: c?.uid || null, inst: c?.inst || null };
}
// Where the item is now, or null when it is not there any more: { x, y, z, size }
const BOX = new THREE.Box3(), P = new THREE.Vector3();
export function issueSpot(i) {
  const node = i.uid && app.editor.nodes.get(i.uid);
  if (node) {
    BOX.setFromObject(node);
    if (BOX.isEmpty()) node.getWorldPosition(P); else BOX.getCenter(P);
    return { x: P.x, y: P.y, z: P.z, low: BOX.isEmpty() ? P.z : BOX.min.z, size: BOX.isEmpty() ? 1 : Math.max(BOX.max.x - BOX.min.x, BOX.max.y - BOX.min.y, BOX.max.z - BOX.min.z) };
  }
  if (i.inst) return { x: i.inst.x, y: i.inst.y, z: i.inst.z, low: i.inst.z, size: 6 };
  return null;
}
// The lines that say all about it: what more is known, the item, what it goes with, the place
export function issueLines(i) {
  const out = [], o = i.uid && app.project.find(i.uid), more = i.detail?.();
  if (more) out.push(more);
  if (o) {
    const kind = app.project.kindOf(i.uid), def = app.gd.models.get(o.model), name = itemName(i.uid);
    out.push([KINDS[kind]?.(), name, def && def.model !== name && t('modelo {0}', def.model), o.model !== undefined && `ID ${o.model}`].filter(Boolean).join(' · '));
    if (o.attach?.to && app.project.find(o.attach.to)) {
      const to = app.project.find(o.attach.to);
      out.push(t('Preso em: {0} ({1})', itemName(o.attach.to), [KINDS[app.project.kindOf(o.attach.to)]?.(), to.model !== undefined && `ID ${to.model}`].filter(Boolean).join(', ')));
    }
  } else if (i.inst) out.push([t('Construção do mapa'), i.inst.def.model, `ID ${i.inst.id ?? i.inst.def.id}`].join(' · '));
  out.push([`${fmt(i.x, 2)}, ${fmt(i.y, 2)}, ${fmt(i.z, 2)}`, zoneLabel(i.x, i.y, i.z)].filter(Boolean).join(' · '));
  return out;
}
// go: also the buttons that take the person there (during the test)
export function issueRow(i, n, go) {
  const btn = (act, icon, text, title) => `<button type="button" class="btn small" data-issue="${act}" data-n="${n}" title="${esc(title)}"><svg><use href="#${icon}"/></svg>${esc(text)}</button>`;
  const item = !!issueSpot(i);
  return `<li><div class="walk-issue"><b>${esc(KIND[i.kind]())}</b>${issueLines(i).map(l => `<span class="walk-detail no-i18n">${esc(l)}</span>`).join('')}
    <span class="walk-issue-acts">${btn('see', 'i-eye', t('Ver o local'), t('A câmera mostra onde aconteceu'))}${go ? btn('go', 'i-pin', t('Ir até o local'), t('Leva o jogador, ou a câmera livre, até onde aconteceu')) : ''}
    ${item ? btn('seeItem', 'i-cube', t('Ver o item'), t('A câmera mostra o item onde ele está agora')) + (go ? btn('goItem', 'i-pin', t('Ir até o item'), t('Leva o jogador, ou a câmera livre, até onde o item está agora')) : '') : ''}</span></div></li>`;
}
export const issuesText = (list) => list.map((i, n) => `${n + 1}. ${KIND[i.kind]()}\n${issueLines(i).map(l => `   ${l}`).join('\n')}`).join('\n');

// A ring at a place for a few seconds
let mark = null;
export function showMark(x, y, z) {
  if (!mark) {
    mark = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: 0xff3b5c, depthTest: false, transparent: true }));
    mark.renderOrder = 999;
    mark.raycast = () => {};
    mark.userData.noPick = mark.userData.inGame = true;               // (it shows with the marks of the editor hidden too)
  }
  mark.position.set(x, y, z + 0.15);
  app.vp.scene.add(mark);
  const born = mark.born = clockNow();
  const pulse = () => {
    if (!mark?.parent || mark.born !== born) return;
    const u = (clockNow() - born) / 1000;
    if (u > 6) { mark.parent.remove(mark); return; }
    const s = 1 + 0.25 * Math.sin(u * 6);
    mark.scale.set(s, s, s);
    app.vp.requestRender();
    requestAnimationFrame(pulse);
  };
  pulse();
}
export function hideMark() { if (mark) { mark.removeFromParent(); mark.geometry.dispose(); mark.material.dispose(); mark = null; } }
