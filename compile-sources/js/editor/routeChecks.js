// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the objects that move by stages (editor/moveRoute.js). Two stops in the same place one after the other, a way at speed zero,
// a big turn on more than one axis at once, a way so fast that it hits the players, a route that only an area starts and that no area calls,
// one that takes more objects along than the Singleplayer can,
// and the actions that move an object that does not move (or send it to a stop it does not have).
import { t } from '../ui/i18n.js';
import { registerCheck } from './diagnosis.js';
import { isRoute, routeStops, routeLegs, routeMode, normalizeRoute, MOVE_MIN, FAST, TURN_FAST, SPLIT_DEG, groupMembers } from './moveRoute.js';
import { ROUTE_KIDS_MAX } from '../formats/cleoRoutes.js';
import { actionInMode } from './areas.js';

const nameOf = (ctx, o) => o.comment || ctx.gd?.models.get(o.model)?.model || `#${o.model}`;
const num = (v) => (Math.round(v * 10) / 10).toLocaleString();
const at = (o) => ({ x: o.x, y: o.y, z: o.z });

registerCheck('routes', 'both', (ctx) => {
  const p = ctx.project, mode = ctx.mode, out = [];
  const movers = (p.objects || []).filter(o => o.move && !o.attach);
  // the actions of the areas, of the steps of the sequences (and, in the Singleplayer, of the checkpoints, pickups and menus) that move an object by stages
  const acts = [];
  for (const a of p.areas || []) for (const tg of a.triggers || []) for (const act of tg.actions || []) if (act.type === 'route' && actionInMode('route', mode)) acts.push({ act, owner: a, name: a.name });
  if (mode === 'sp') for (const k of ['checkpoints', 'pickups']) for (const it of p[k] || []) {
    for (const act of [it.action, ...(it.menu?.options || [])]) if (act?.type === 'route') acts.push({ act, owner: it, name: it.name || it.comment || '' });
  }
  // and the steps of the sequences (their actions at the start and at the end of a step)
  if (actionInMode('route', mode)) for (const sq of p.sequences || []) for (const st of sq.steps || []) for (const act of [...(st.onStart || []), ...(st.onEnd || [])]) if (act?.type === 'route') acts.push({ act, owner: sq, name: sq.name || '' });
  for (const o of movers) {
    const name = nameOf(ctx, o), legs = routeLegs(o, mode), st = routeStops(o, mode);
    if (isRoute(o) && st.length < 2) out.push({ level: 'warn', kind: 'one', uids: [o.uid], at: at(o), text: t('{0}: o movimento tem uma parada só e não sai do lugar.', name) });
    const same = legs.filter(l => l.dist < MOVE_MIN && l.angle < 0.01);
    if (same.length && isRoute(o)) {
      out.push({ level: 'warn', kind: 'same', uids: [o.uid], at: at(o),
        text: t('{0}: a parada {1} é igual à anterior, e o caminho entre elas não faz nada.', name, same[0].to + 1),
        fix: { label: t('Apagar as paradas repetidas'), run: (keep) => { if (keep && !keep.has(o.uid)) return; p.updateItems(t('Apagar as paradas repetidas'), [o.uid], (x) => {
          if (!isRoute(x)) return;
          const s = routeStops(x, mode), drop = new Set(routeLegs(x, mode).filter(l => l.dist < MOVE_MIN && l.angle < 0.01 && l.to > 0).map(l => l.to));
          x.move = normalizeRoute({ ...x.move, stops: x.move.stops.filter((_, k) => !drop.has(k) || s.length - drop.size < 2) });
        }); } } });
    }
    const zero = legs.find(l => (l.dist >= MOVE_MIN ? st[l.to].speed : st[l.to].turn) <= 0 && (l.dist >= MOVE_MIN || l.angle >= 0.01));
    if (zero) out.push({ level: 'warn', kind: 'zero', uids: [o.uid], at: at(o), text: t('{0}: o caminho até a parada {1} tem velocidade zero (no jogo ele quase não anda).', name, zero.to + 1) });
    const fast = legs.find(l => l.speed > FAST || (l.dist < MOVE_MIN && l.turn > TURN_FAST));
    if (fast) out.push({ level: 'warn', kind: 'fast', uids: [o.uid], at: at(o),
      text: fast.speed > FAST ? t('{0}: o caminho até a parada {1} vai a {2} m/s; um objeto rápido atravessa e empurra os jogadores no caminho.', name, fast.to + 1, num(fast.speed))
        : t('{0}: o caminho até a parada {1} gira a {2}°/s; um objeto que gira rápido empurra os jogadores em cima dele.', name, fast.to + 1, num(fast.turn)) });
    const big = legs.find(l => l.axes >= 2);
    if (big && mode === 'mp') out.push({ level: 'hint', kind: 'turn', uids: [o.uid], at: at(o),
      text: t('{0}: o caminho até a parada {1} gira mais de {2}° em mais de um eixo; o jogo gira cada eixo em linha reta, em passos. Para um giro mais limpo, ponha uma parada no meio.', name, big.to + 1, SPLIT_DEG) });
    if (routeMode(o, mode).start === 'trigger' && !acts.some(x => x.act.target === o.uid)) {
      out.push({ level: 'warn', kind: 'never', uids: [o.uid], at: at(o), text: t(mode === 'sp' ? '{0}: o movimento só começa por uma ação (de área, checkpoint ou pickup), e nenhuma ação o chama.' : '{0}: o movimento só começa por uma ação de área, e nenhuma área o chama.', name) });
    }
  }
  // the actions: the object is gone or does not move; the stop is not there
  const bad = acts.filter(({ act }) => { const o = p.find(act.target); return !o?.move || o.attach; });
  if (bad.length) out.push({ level: 'warn', kind: 'target', uids: [...new Set(bad.map(x => x.owner.uid))], text: t('Ações de movimento por etapas sem um objeto que se move ({0}): no jogo elas não fazem nada.', [...new Set(bad.map(x => x.name))].join(', ')) });
  const lost = acts.filter(({ act }) => { const o = p.find(act.target); return o?.move && !o.attach && act.routeOp === 'goto' && act.stop >= routeStops(o, mode).length; });
  if (lost.length) out.push({ level: 'warn', kind: 'stop', uids: [...new Set(lost.map(x => x.owner.uid))], text: t('Ações que mandam o objeto para uma parada que ele não tem ({0}).', [...new Set(lost.map(x => x.name))].join(', ')) });
  // in Singleplayer an object takes ROUTE_KIDS_MAX others along at most (see cleoRoutes.js): the rest stays
  if (mode === 'sp') for (const o of movers) {
    const n = groupMembers(p, o).length + p.objects.filter(x => x.attach?.to === o.uid).length;
    if (n > ROUTE_KIDS_MAX) out.push({ level: 'warn', kind: 'kids', uids: [o.uid], at: at(o), text: t('{0} leva {1} objetos junto, e no jogo só {2} vão com ele: os outros ficam no lugar.', nameOf(ctx, o), n, ROUTE_KIDS_MAX) });
  }
  // two routes of the same group that both take it: only the first one does
  const takers = new Map();
  for (const o of movers) if (isRoute(o) && o.move.group && o.group?.id) takers.set(o.group.id, [...(takers.get(o.group.id) || []), o]);
  for (const list of takers.values()) if (list.length > 1) out.push({ level: 'hint', kind: 'group', uids: list.map(o => o.uid), at: at(list[0]), text: t('Dois objetos do mesmo grupo levam o grupo junto: só o primeiro ({0}) leva.', nameOf(ctx, list[0])) });
  return out;
});
