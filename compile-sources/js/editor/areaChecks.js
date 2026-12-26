// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the areas and the limits of the world (editor/areas.js). What they point to that is gone, a teleport into a wall, two areas in
// the same place whose actions fight, limits that leave the start out, polygons whose sides cross.
import { t } from '../ui/i18n.js';
import { registerCheck, projectCols, BURIED_UP, BURIED_FEET, BURIED_TOP, BURIED_BOTTOM } from './diagnosis.js';
import { areaCrosses, areaMiddle, actionInMode } from './areas.js';
import { isGate } from './gates.js';
import { projectCenter } from './pwn.js';

const names = (list) => list.map(x => x.name).join(', ');
const at = (a) => { const m = areaMiddle(a); return { x: m.x, y: m.y, z: m.z }; };
// Every action of the project that the areas, the checkpoints, the pickups (and their menus) and the steps of the sequences run: { owner (uid), act, area (or null) }
function allActions(p, mode) {
  const out = [];
  for (const a of p.areas || []) for (const tg of a.triggers || []) for (const act of tg.actions || []) if (actionInMode(act.type, mode)) out.push({ owner: a.uid, act, area: a, when: tg.when });
  for (const k of ['checkpoints', 'pickups']) for (const it of p[k] || []) for (const act of [it.action, ...(it.menu?.options || [])]) if (act) out.push({ owner: it.uid, act, area: null });
  for (const s of p.sequences || []) for (const st of s.steps) for (const act of [...st.onStart, ...st.onEnd]) if (actionInMode(act.type, mode)) out.push({ owner: s.uid, act, area: null });
  return out;
}

// What an area points to and is gone: the item it follows (Multiplayer), the gate of an action (in the Singleplayer only a gate moves), the items
// it shows or hides, the limit it sets
registerCheck('area-targets', 'both', (ctx) => {
  const p = ctx.project, mp = ctx.mode === 'mp', out = [];
  const has = (uid) => !!p.find?.(uid);
  const lostAttach = mp ? (p.areas || []).filter(a => a.attach?.to && !has(a.attach.to)) : [];
  if (lostAttach.length) {
    out.push({ kind: 'attach', level: 'warn', uids: lostAttach.map(a => a.uid), at: at(lostAttach[0]),
      text: t('Áreas presas a um item que foi apagado ({0}): no jogo elas ficam paradas.', names(lostAttach)),
      fix: { label: t('Soltar as áreas'), run: (keep) => p.updateItems(t('Soltar as áreas'), lostAttach.map(a => a.uid).filter(u => !keep || keep.has(u)), (o) => { o.attach = null; }) } });
  }
  // the items shown only inside areas (Multiplayer) whose areas were deleted: in the game they show everywhere
  const lostIn = mp ? ['objects', 'pickups', 'checkpoints', 'mapIcons', 'labels', 'actors'].flatMap(k => (p[k] || []).filter(o => o.areas?.some(u => !has(u)))) : [];
  if (lostIn.length) {
    out.push({ kind: 'inside', level: 'warn', uids: lostIn.map(o => o.uid), at: { x: lostIn[0].x, y: lostIn[0].y, z: lostIn[0].z },
      text: t('Itens que só aparecem dentro de áreas que foram apagadas: {0}. No jogo eles aparecem em todo lugar.', lostIn.length),
      fix: { label: t('Tirar as áreas apagadas'), run: (keep) => p.updateItems(t('Tirar as áreas apagadas'), lostIn.map(o => o.uid).filter(u => !keep || keep.has(u)), (o) => { o.areas = (o.areas || []).filter(has); }) } });
  }
  const bounds = new Set((p.bounds || []).map(b => b.uid));
  const bad = new Map();
  for (const { owner, act } of allActions(p, ctx.mode)) {
    const gone = (act.type === 'gate' && act.target && (!has(act.target) || (!mp && !isGate(p.find(act.target)))))
      || (act.type === 'gate' && !act.target)
      || (mp && act.type === 'items' && (act.items || []).some(u => !has(u)))
      || (mp && act.type === 'boundsSet' && !bounds.has(act.bound));
    if (gone) bad.set(owner, true);
  }
  if (bad.size) {
    const uids = [...bad.keys()];
    out.push({ kind: 'action', level: 'warn', uids,
      text: t('Ações sem o que elas mudam (um portão, itens ou um limite do mundo que foram apagados, ou que não foram escolhidos): {0}. No jogo elas não fazem nada.', uids.length) });
  }
  return out;
});

// A teleport into a wall or under the ground: as the buried items (diagnosis.js), the place has a surface just above and nothing under the feet
registerCheck('area-teleport', 'both', (ctx) => {
  const ed = ctx.editor, ground = ctx.ground, p = ctx.project;
  if (!ed || !ground) return [];
  const list = allActions(p, ctx.mode).filter(x => x.act.type === 'teleport' && (x.act.x || x.act.y));
  if (!list.length) return [];
  const cols = projectCols(ctx), stuck = [];
  for (const x of list) {
    const { x: px, y: py, z: pz } = x.act;
    const objs = cols.near(px, py), top = Math.max(pz, 0) + BURIED_TOP, bottom = Math.min(pz, 0) + BURIED_BOTTOM;
    const zs = objs && ground.surfacesAt(px, py, top, bottom, objs, ground.streamer.hiddenOwn);
    if (!zs) continue;
    zs.push(...cols.rays(px, py, top, bottom));
    const above = zs.filter(z => z > pz + 0.3), under = zs.some(z => z >= pz - BURIED_FEET && z <= pz + 0.3), below = zs.some(z => z <= pz + 0.3);
    if (!under && (above.some(z => z <= pz + BURIED_UP) || (above.length && !below))) stuck.push(x);
  }
  if (!stuck.length) return [];
  const a = stuck[0].act;
  return [{ level: 'warn', uids: [...new Set(stuck.map(x => x.owner))], at: { x: a.x, y: a.y, z: a.z },
    text: t('Teleportes para dentro de uma parede ou embaixo do chão: {0}. No jogo o jogador fica preso ou cai.', stuck.length) }];
}, { slow: true });

// Two areas with the same shape in the same place whose actions of the same moment fight: one sets what the other sets otherwise
const same = (a, b) => a.shape === b.shape && ['x', 'y', 'z', 'r', 'h', 'sx', 'sy', 'rz'].every(k => Math.abs((+a[k] || 0) - (+b[k] || 0)) < 0.01)
  && (a.attach?.to || '') === (b.attach?.to || '') && (a.shape !== 'polygon' || JSON.stringify(a.points) === JSON.stringify(b.points));
// What an action leaves set: [what, how] (the toggle of a gate fights with any other order to the same gate, even another toggle)
function setsOf(act) {
  switch (act.type) {
    case 'speed': return [['speed', act.speed]];
    case 'proof': return [['proof', act.on]];
    case 'density': return [['density', `${act.cars}/${act.peds}`]];
    case 'wanted': return act.wantedOp === 'set' ? [['wanted', act.stars]] : [];
    case 'weather': return [['weather', act.weather]];
    case 'time': return [['time', `${act.hour}:${act.minute}`]];
    case 'skin': return [['skin', act.skin]];
    case 'teleport': return [['teleport', `${act.x}/${act.y}/${act.z}/${act.interior}/${act.world}`]];
    case 'camera': return [['camera', act.cam || `${act.x}/${act.y}/${act.z}`]];
    case 'gate': return act.target ? [[`gate:${act.target}`, act.gateOp === 'toggle' ? Symbol('toggle') : act.gateOp]] : [];
    case 'items': return (act.items || []).map(u => [`item:${u}`, act.on]);
    case 'boundsSet': return [['bounds', act.bound]];
    case 'boundsClear': return [['bounds', '']];
    default: return [];
  }
}
registerCheck('area-clash', 'both', (ctx) => {
  const areas = (ctx.project.areas || []).filter(a => a.triggers?.length), clash = new Set();
  const moments = (a) => {
    const m = new Map();
    for (const tg of a.triggers) {
      const key = tg.when + (tg.when === 'stay' || tg.when === 'while' ? tg.seconds : tg.when === 'key' ? (ctx.mode === 'mp' ? tg.key : tg.spKey) : '');
      if (!m.has(key)) m.set(key, []);
      for (const act of tg.actions) if (actionInMode(act.type, ctx.mode)) m.get(key).push(...setsOf(act));
    }
    return m;
  };
  for (let i = 0; i < areas.length; i++) for (let j = i + 1; j < areas.length; j++) {
    const a = areas[i], b = areas[j];
    if (!same(a, b)) continue;
    const ma = moments(a), mb = moments(b);
    const fights = [...ma].some(([key, list]) => (mb.get(key) || []).some(([w, v]) => list.some(([w2, v2]) => w === w2 && v !== v2)));
    if (fights) { clash.add(a); clash.add(b); }
  }
  if (!clash.size) return [];
  const list = [...clash];
  return [{ level: 'warn', uids: list.map(a => a.uid), at: at(list[0]),
    text: t('Áreas iguais no mesmo lugar com ações que brigam ({0}): no mesmo momento uma muda o que a outra muda de outro jeito, e no jogo vale a que rodar por último.', names(list)) }];
});

// The limits of the world (Multiplayer): the ones applied at the start that leave out the start of the test (or the map, when it is not a test),
// and the interiors, where SetPlayerWorldBounds does nothing
registerCheck('bounds-spawn', 'mp', (ctx) => {
  const p = ctx.project, out = [], onSpawn = (p.bounds || []).filter(b => b.onSpawn);
  const inside = (b, x, y) => Math.abs(x - b.x) <= b.sx / 2 && Math.abs(y - b.y) <= b.sy / 2;
  if (onSpawn.length) {
    const s = ctx.spawn;
    const items = (p.objects?.length || 0) + (p.vehicles?.length || 0) + (p.actors?.length || 0) + (p.pickups?.length || 0) + (p.labels?.length || 0) + (p.checkpoints?.length || 0) + (p.mapIcons?.length || 0);
    const where = s && Number.isFinite(s.x) ? s : items ? projectCenter(p) : null;
    const out1 = where ? onSpawn.filter(b => !inside(b, where.x, where.y)) : [];
    if (out1.length) out.push({ kind: 'spawn', level: 'warn', uids: out1.map(b => b.uid), at: { x: out1[0].x, y: out1[0].y, z: out1[0].z },
      text: s ? t('Limites do mundo aplicados ao nascer que deixam de fora o ponto de nascimento do teste ({0}): o jogador nasce fora e fica preso na borda.', names(out1))
        : t('Limites do mundo aplicados ao nascer que deixam de fora o meio do mapa ({0}): o jogador pode não chegar aos itens.', names(out1)) });
    if (s && s.interior > 0) out.push({ kind: 'interior', level: 'hint', uids: onSpawn.map(b => b.uid), text: t('O teste começa num interior: lá dentro os limites do mundo não valem.') });
  }
  const indoor = (p.areas || []).filter(a => a.interiors?.some(n => n > 0) && a.triggers?.some(tg => tg.actions.some(x => x.type === 'boundsSet')));
  if (indoor.length) out.push({ kind: 'interior-area', level: 'hint', uids: indoor.map(a => a.uid), at: at(indoor[0]),
    text: t('Áreas em interiores que aplicam limites do mundo ({0}): dentro de interiores os limites não valem.', names(indoor)) });
  return out;
});

// A polygon whose sides cross: the Streamer and the scripts see a shape other than the one on the map
registerCheck('area-polygon', 'both', (ctx) => {
  const list = (ctx.project.areas || []).filter(areaCrosses);
  return list.length ? [{ level: 'warn', uids: list.map(a => a.uid), at: at(list[0]),
    text: t('Áreas em polígono com lados que se cruzam ({0}): no jogo a área fica diferente do que o mapa mostra. Mude a ordem dos pontos.', names(list)) }] : [];
});
