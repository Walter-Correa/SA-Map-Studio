// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the streets the project makes or changes for the traffic of the game (Singleplayer, editor/trafficNet.js)
import { registerCheck, projectCols } from './diagnosis.js';
import { t } from '../ui/i18n.js';
import { trafficCount } from './trafficNet.js';
import { trafficNet, foreignTraffic } from '../ui/trafficPanel.js';
import { requestDiagnosis } from '../ui/diagnosis.js';
import { MAX_LANE_RECORDS } from '../formats/pathNodes.js';

const MAX = 6;                                    // issues of each kind that are listed
const LONG = 250;                                 // m: the length of a stretch goes up to 255 in the files
const OFF = 1, REACH = 30;                        // m: how far from the ground a point may be, and how far the ground is looked for
const FOREIGN = () => t('As ruas deste projeto foram feitas sobre outros arquivos de trânsito (de outro mod). Elas não podem ser mudadas nem exportadas aqui.');

// The network with the project on it, or null while it is read (the checks run again then)
let net = null, asked = null;
function netOf(p) {
  if (!trafficCount(p.traffic)) return null;
  if (net && net.diff === p.traffic && asked === net.files) return net;
  trafficNet().then((n) => { const fresh = net !== n || asked !== n.files; net = n; asked = n.files; if (fresh) requestDiagnosis(); }, () => {});
  return net?.diff === p.traffic ? net : null;
}
const mine = (n) => Object.entries(n.diff.nodes).filter(([id, v]) => v && (n.isNew(id) || 'x' in v || 'y' in v || 'z' in v)).map(([id]) => n.node(id)).filter(Boolean);
const list = (points, level, kind, text, more = () => ({})) => points.slice(0, MAX).map(p => ({ level, kind, text, uids: [], at: { x: p.x, y: p.y, z: p.z }, node: p.id, ...more(p) }));

registerCheck('traffic', 'sp', (ctx) => {
  const n = netOf(ctx.project), out = [];
  if (!n) return out;
  if (foreignTraffic(ctx.project, n)) return [{ level: 'error', kind: 'foreign', text: FOREIGN() }];
  n.laneCounts().forEach((c, a) => {
    if (c <= MAX_LANE_RECORDS || c <= n.files[a].lanes.length) return;
    out.push({ level: 'error', kind: 'full', at: { x: (a % 8) * 750 - 2625, y: Math.floor(a / 8) * 750 - 2625, z: 50 }, text: t('Ruas demais nesta região do mapa: ela tem {0} trechos e o jogo aceita {1}. Tire ruas daqui.', c, MAX_LANE_RECORDS) });
  });
  const fresh = Object.keys(n.diff.nodes).map(id => n.node(id)).filter(x => x && n.isNew(x.id)), seen = new Set(), apart = [], alone = [];
  for (const p of fresh) {
    if (!n.linksOf(p.id).length) { alone.push(p); seen.add(p.id); continue; }
    if (seen.has(p.id)) continue;
    const ids = [p.id];                                                        // as far as a point of the game
    let joined = false;
    seen.add(p.id);
    for (let i = 0; i < ids.length; i++) for (const l of n.linksOf(ids[i])) {
      const to = n.from(l, ids[i]).to;
      if (!n.isNew(to)) joined = true; else if (!seen.has(to)) { seen.add(to); ids.push(to); }
    }
    if (!joined && p.type !== 'ped') apart.push(p);
  }
  out.push(...list(alone, 'warn', 'alone', t('Ponto de trânsito sozinho: sem ligação com outro, ninguém passa por ele. Ligue ou exclua.')));
  out.push(...list(apart, 'hint', 'apart', t('Esta rua não liga nas ruas do jogo: só os carros que aparecem nela andam por ela. Em uma ilha isso é normal.')));
  const roads = fresh.filter(p => p.type === 'car' && n.linksOf(p.id).length);
  out.push(...list(roads.filter(p => n.linksOf(p.id).every(l => !n.from(l, p.id).go)), 'warn', 'trap', t('Rua de mão única que termina aqui: os carros chegam e não têm para onde ir. Ligue em outra rua ou faça mão dupla.')));
  out.push(...list(roads.filter(p => n.linksOf(p.id).length === 1 && n.from(n.linksOf(p.id)[0], p.id).go), 'hint', 'end', t('Rua sem saída: os carros dão a volta aqui. Se ela devia continuar, ligue esta ponta em outra rua.')));
  const long = Object.keys(n.diff.links).map(k => n.link(k)).filter(l => { const a = l && n.node(l.a), b = l && n.node(l.b); return l && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > LONG; });
  out.push(...list(long.map(l => n.node(l.a)), 'warn', 'long', t('Trecho de rua comprido demais (mais de {0} m): insira pontos no meio.', LONG)));
  return out;
});

// Points in the air or under the ground. The ground of the map and of the project's objects are their collision, as the game has them
registerCheck('traffic-ground', 'sp', (ctx) => {
  const n = netOf(ctx.project), { ground, project } = ctx;
  if (!n || !ground || foreignTraffic(project, n)) return [];
  const cols = projectCols(ctx), off = [], none = [];
  for (const p of mine(n)) {
    if (p.type === 'boat') continue;
    const objs = cols.near(p.x, p.y), zs = objs && ground.surfacesAt(p.x, p.y, p.z + REACH, p.z - REACH, objs, ground.streamer.hiddenOwn);
    if (!zs) continue;
    zs.push(...cols.rays(p.x, p.y, p.z + REACH, p.z - REACH));
    const z = zs.reduce((a, b) => (a === null || Math.abs(b - p.z) < Math.abs(a - p.z) ? b : a), null);
    if (z === null) none.push(p); else if (Math.abs(z - p.z) > OFF) off.push({ ...p, to: z });
  }
  const fix = { label: t('Pôr na superfície'), run: () => {
    const now = off.filter(p => n.node(p.id));
    if (!now.length || n.diff !== project.traffic) return false;
    for (const p of now) n.patchNode(p.id, { z: p.to });
    project.touch('traffic', t('Pôr na superfície'));
    return true;
  } };
  return [
    ...list(off, 'warn', 'off', t('Ponto de trânsito fora da superfície: os carros e as pessoas aparecem no ar ou embaixo da rua.'), () => ({ fix })),
    ...list(none, 'warn', 'none', t('Ponto de trânsito sem superfície por perto: aqui não há rua nem terreno.')),
  ];
}, { slow: true });
