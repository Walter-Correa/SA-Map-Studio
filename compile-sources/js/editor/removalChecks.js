// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the buildings of the map the project removes (many at once with ui/demolish.js): more lines than a player accepts in Multiplayer, and
// the places where the ground went away with the building. A great part of the buildings of the game have no ground under them.
import { t } from '../ui/i18n.js';
import { registerCheck, projectCols } from './diagnosis.js';
import { removalLines, REMOVE_MAX } from './removals.js';

registerCheck('removed-lines', 'mp', ({ project }) => {
  const n = removalLines(project).length, hint = project.joinRemovals ? '' : ' ' + t('Ligue "Remover modelos iguais por raio" na ferramenta Demolir.');
  return n > REMOVE_MAX ? [{ level: 'error', uids: [], text: t('Prédios removidos: {0} linhas de RemoveBuildingForPlayer, e cada jogador aceita até {1}. Os que passarem continuam no mapa.', n, REMOVE_MAX) + hint }] : [];
});

const SMALL = 12;                                 // m² of its box: what is smaller than this leaves no hole worth saying
const STEP = 0.3;                                 // of the places looked at under a building, how many must have nothing below
const BUDGET = { live: 80, other: 2500 };         // ms of one run: the rest is looked at in the next ones (ctx.again)
let known = new Map();                            // instance index -> { sig, hole }: what was found, while nothing near it changes

registerCheck('removed-ground', 'both', (ctx) => {
  const { project: p, ground, editor: ed } = ctx, st = ed?.streamer;
  if (!st || !ground || !p.removed.length) { known.clear(); return []; }
  const until = performance.now() + (BUDGET[ctx.purpose] || BUDGET.other), was = known, cols = projectCols(ctx), near = objectSigns(p), uids = [];
  let at = null, late = false;
  known = new Map();
  for (const r of p.removed) {
    let hole = false;
    for (const inst of st.instancesNear(r.x, r.y, r.z, Math.max(r.radius, 0.01), r.model)) {
      if (inst.isLod) continue;
      const col = ground.col(inst.def.model), b = col?.bounds;
      if (!b || (b[3] - b[0]) * (b[4] - b[1]) < SMALL || (!col.faces && !col.boxes)) continue;
      const around = ground.near(inst.x, inst.y);
      if (!around) continue;                                                           // (being read: the next run looks at it)
      const sig = around.reduce((h, i) => (st.hiddenOwn.has(i.index) ? (Math.imul(h, 31) + i.index) | 0 : h), near(inst.x, inst.y));
      let got = was.get(inst.index);
      if (got?.sig !== sig) {
        if (performance.now() > until) { late = true; continue; }
        const found = leavesHole(ed, ground, cols, inst, b);
        if (found === null) continue;
        got = { sig, hole: found };
      }
      known.set(inst.index, got);
      hole ||= got.hole;
    }
    if (hole) { uids.push(r.uid); at ||= { x: r.x, y: r.y, z: r.z }; }
  }
  if (late) ctx.again?.();
  return uids.length ? [{ level: 'warn', uids, at, text: t('O chão saiu junto com o prédio removido: ali o jogador cai para fora do mapa. Ponha um piso no lugar ou restaure o prédio.') }] : [];
}, { slow: true });

// A number that changes when an object of the project near a place changes (squares of 200 m)
function objectSigns(p) {
  const cells = new Map();
  for (const o of p.objects) {
    const k = Math.floor(o.x / 200) + ',' + Math.floor(o.y / 200);
    cells.set(k, (Math.imul(cells.get(k) || 7, 31) + Math.round((o.x + o.y * 3 + o.z * 7 + o.rz) * 10) + o.model) | 0);
  }
  return (x, y) => {
    let h = 17;
    const cx = Math.floor(x / 200), cy = Math.floor(y / 200);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) h = (Math.imul(h, 31) + (cells.get(i + ',' + j) || 0)) | 0;
    return h;
  };
}

// Where the removed building stood, is there nothing left to stand on (nor water to swim in)? null while a collision there is being read
function leavesHole(ed, ground, cols, inst, b) {
  const wide = Math.hypot(b[3] - b[0], b[4] - b[1]) / 2, n = wide > 50 ? 5 : 3;
  let inside = 0, holes = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    // (over its box turned with it, a bit inside the border)
    const at = ground.placeOf(inst, b[0] + (b[3] - b[0]) * (i + 0.5) / n, b[1] + (b[4] - b[1]) * (j + 0.5) / n, 0), own = ground.heightsOf(inst, at.x, at.y);
    if (!own.length) continue;
    const top = Math.min(...own) + 2.5, objs = cols.near(at.x, at.y), left = objs && ground.surfacesAt(at.x, at.y, top, top - 300, objs, ground.streamer.hiddenOwn);
    if (!left) return null;
    inside++;
    if (!left.length && !cols.rays(at.x, at.y, top, top - 300).length && (ed.vp.water?.levelUnder(at.x, at.y, top) ?? null) === null) holes++;
  }
  return inside > 0 && holes / inside >= STEP;
}
