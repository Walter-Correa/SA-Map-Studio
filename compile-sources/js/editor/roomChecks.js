// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the constructions of the room builder (Montar > Cômodos, ui/roomBuilder.js). Their plans (rooms without area, walls that
// cross, openings bigger than their walls, stairs with nowhere to go) and their pieces (a construction too big to be seen whole).
import { t } from '../ui/i18n.js';
import { registerCheck, STREAMER } from './diagnosis.js';
import * as RP from './roomPlan.js';

export const ISSUES = {
  'no-area': 'Cômodo sem área',
  'self-cross': 'Cômodo com paredes que se cruzam',
  overlap: 'Cômodos um sobre o outro',
  cross: 'Paredes que se cruzam',
  'open-lost': 'Abertura fora de uma parede',
  'open-big': 'Abertura maior que a parede',
  'open-tall': 'Abertura mais alta que a parede',
  'open-overlap': 'Aberturas uma sobre a outra',
  'stair-top': 'Escada no último andar (não tem para onde subir)',
  'stair-nowhere': 'Escada sem cômodo em cima',
  'stair-out': 'Escada fora dos cômodos',
  'corner-out': 'Canto agudo: as peças passam um pouco da quina por fora',
  'short-wall': 'Parede mais curta que a menor peça (1,61 m): a peça passa da ponta',
  'floor-gap': 'Piso ou teto com uma fresta que as peças não cobrem (canto agudo ou cômodo estreito)',
  'floor-over': 'Cômodo menor que a menor peça: o piso e o teto passam das paredes',
};
export const issueText = (kind) => t(ISSUES[kind] || kind);

// how bad each problem is: the plan cannot be built / a piece in the wrong place / a small flaw of the kit
const LEVEL = { 'no-area': 'error', 'self-cross': 'error', overlap: 'error', cross: 'error', 'open-lost': 'warn', 'open-big': 'warn', 'open-tall': 'warn',
  'open-overlap': 'warn', 'stair-top': 'warn', 'stair-nowhere': 'warn', 'stair-out': 'warn', 'corner-out': 'hint', 'short-wall': 'hint', 'floor-gap': 'warn', 'floor-over': 'hint' };

// (problems counted in spots of the floor or corners, not in things the user drew: no count)
const SPOTS = new Set(['floor-gap', 'floor-over', 'corner-out', 'short-wall']);

// The constructions of a project: [{ group, plan, uids }]
export function constructions(project) {
  const out = [], seen = new Set();
  for (const o of project.objects) {
    const g = o.group;
    if (g?.gen?.type !== 'rooms' || !g.gen.params?.plan || seen.has(g.id)) continue;
    seen.add(g.id);
    const plan = RP.normalizePlan(g.gen.params.plan);
    if (plan) out.push({ group: g, plan, uids: project.objects.filter(x => x.group?.id === g.id).map(x => x.uid) });
  }
  return out;
}

registerCheck('rooms', 'both', ({ project, mode, streamer }) => {
  const out = [];
  for (const c of constructions(project)) {
    const kinds = new Map();
    const add = (list) => { for (const is of list) kinds.set(is.kind, (kinds.get(is.kind) || 0) + 1); };
    add(RP.planIssues(c.plan));
    if (c.plan.mode === 'kit') add(RP.kitPieces(c.plan, () => true).issues);
    for (const [kind, n] of kinds) {
      out.push({ level: LEVEL[kind] || 'warn', kind, uids: c.uids,
        text: t('{0}: {1}', c.group.name, issueText(kind) + (n > 1 && !SPOTS.has(kind) ? ` (${n})` : '')) + '.' + (LEVEL[kind] === 'error' ? ' ' + t('Abra a planta (Editar a planta) e corrija.') : '') });
    }
    // more pieces than the Streamer shows at once: parts of the construction are not seen from inside it
    if (mode === 'mp' && streamer && c.uids.length > STREAMER.objectsVisible) {
      out.push({ level: 'warn', kind: 'pieces', uids: c.uids,
        text: t('{0}: {1} peças numa construção só, mais do que o Streamer mostra de uma vez ({2}). Use o modelo próprio (Peças, no Montar > Cômodos) ou divida a construção.', c.group.name, c.uids.length, STREAMER.objectsVisible) });
    }
  }
  return out;
}, { slow: true });
