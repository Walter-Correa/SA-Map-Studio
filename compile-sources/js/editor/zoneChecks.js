// SPDX-License-Identifier: MPL-2.0
// Map diagnosis of the game zones of a Singleplayer project (ui/gameZoneTool.js): the lists of the game the zones fill (the game has a fixed
// room for each), new name zones without a name, effect zones without an effect, zones of two names of the same size on the same place (the
// game takes the first one), population changed in zones the missions also change, zones changed in another version of the game files and
// the shares of popcycle.dat that do not add up to 100. Another mod with the same zone files is told by the check of the mods (modChecks.js).
import { registerCheck } from './diagnosis.js';
import { t } from '../ui/i18n.js';
import { zonesBase, zonesBaseNow, zonesNow } from '../ui/gameZoneState.js';
import { zoneCounts, zonesCount, zoneKey, cycleTable } from './gameZones.js';
import { LIMITS, POP_COLUMNS, navSize, boxOf } from '../formats/gameZones.js';

const NAMES = { nav: () => t('zonas de nome'), info: () => t('nomes de zona diferentes'), attr: () => t('zonas de efeito'), tunnel: () => t('zonas de túnel'),
  mirror: () => t('zonas de espelho'), tcyc: () => t('zonas de luz'), audioBox: () => t('zonas de som (caixas)'), audioSphere: () => t('zonas de som (esferas)') };
const middle = (e) => { if (e.kind === 'cull') return { x: e.cx, y: e.cy, z: e.cz }; const b = boxOf(e); return { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2, z: Math.max(b.z1, Math.min(b.z2, 20)) }; };
const overlap = (a, b) => { const p = boxOf(a), q = boxOf(b); return p.x1 < q.x2 && q.x1 < p.x2 && p.y1 < q.y2 && q.y1 < p.y2; };

registerCheck('game-zones', 'sp', ({ project }) => {
  const z = project.gameZones;
  if (!zonesCount(z)) return [];
  const base = zonesBaseNow();
  if (!base) { zonesBase(); return []; }
  const out = [], all = zonesNow(), counts = zoneCounts(all);
  for (const k of Object.keys(LIMITS)) {
    if (counts[k] > LIMITS[k]) out.push({ level: 'error', kind: 'limit', text: t('O projeto passa do limite de {0} do jogo: {1} de {2}. Apague ou reaproveite zonas do jogo que não usa.', NAMES[k](), counts[k], LIMITS[k]) });
  }
  const byKey = new Set(base.entries.map(zoneKey));
  const lost = Object.keys(z.edits || {}).filter(k => !byKey.has(k)).length;
  if (lost) out.push({ level: 'warn', kind: 'lost', text: t(lost === 1 ? '{0} zona do jogo mudada no projeto não está nos arquivos deste jogo (outra versão deles) e fica de fora do mod.'
    : '{0} zonas do jogo mudadas no projeto não estão nos arquivos deste jogo (outra versão deles) e ficam de fora do mod.', lost) });
  const mine = all.filter(e => e.added || e.edited);
  for (const e of mine) {
    if (e.kind === 'zone' && e.added && !z.texts?.[String(e.label).toUpperCase()] && !base.names.has(String(e.label).toUpperCase())) {
      out.push({ level: 'warn', kind: 'noname', at: middle(e), text: t('Uma zona de nome nova não tem nome: o jogo mostra o rótulo {0} no canto da tela.', e.label) });
    }
    if (e.kind === 'cull' && !(e.flags & 0xFFFF)) out.push({ level: 'warn', kind: 'noeffect', at: middle(e), text: t('Uma zona de efeito do projeto não tem nenhum efeito: o jogo a ignora.') });
    if (e.kind === 'zone' && (e.type === 0 || e.type === 1)) {
      const s = navSize(e), twin = all.find(o => o !== e && o.kind === 'zone' && (o.type === 0 || o.type === 1) && navSize(o) === s && overlap(o, e));
      if (twin) out.push({ level: 'hint', kind: 'twin', at: middle(e), text: t('Duas zonas de nome do mesmo tamanho se cruzam ({0} e {1}): onde as duas estão, vale a que o jogo lê primeiro.', e.name, twin.name) });
    }
  }
  const missions = Object.keys(z.pop || {}).filter(l => base.missions.has(l));
  if (missions.length) out.push({ level: 'hint', kind: 'missions', text: t('As missões do jogo também mudam a população destas zonas: {0}. O que o mod puser pode ser trocado por elas.', missions.slice(0, 8).join(', ') + (missions.length > 8 ? ` +${missions.length - 8}` : '')) });
  if (Object.keys(z.cycle || {}).length && base.cycle?.ok) {
    // (only where the project changed a share: a few rows of the original file do not add up either)
    const tb = cycleTable(base.cycle.table, z), og = base.cycle.table, C = POP_COLUMNS.length, bad = new Set();
    const sums = (t, r) => [[2, 3, 4, 5].reduce((n, c) => n + t[r * C + c], 0), Array.from({ length: 18 }, (_, i) => t[r * C + 6 + i]).reduce((a, b) => a + b, 0)];
    for (const row of Object.keys(z.cycle)) {
      const r = +row, [s1, g1] = sums(tb, r), [s0, g0] = sums(og, r);
      if ((s1 !== s0 && s1 !== 100) || (g1 !== g0 && g1 !== 100)) bad.add(r);
    }
    if (bad.size) out.push({ level: 'warn', kind: 'cycle', text: t(bad.size === 1 ? 'Em {0} horário do movimento por tipo de zona as partes não somam 100%: o jogo divide as pessoas errado.'
      : 'Em {0} horários do movimento por tipo de zona as partes não somam 100%: o jogo divide as pessoas errado.', bad.size) });
  }
  return out;
});
