// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the radar and the map of the pause menu (Singleplayer, editor/radar.js, the Radar and map tab of the World window).
// Another mod with the same squares (radarNN.txd) and a higher priority is told by the check of the files of the mods (editor/modChecks.js).
import { t } from '../ui/i18n.js';
import { registerCheck } from './diagnosis.js';
import { makeRadar, picOf } from './radar.js';
import { tileName } from '../formats/radarTiles.js';
import { inputsNow, photoSign } from '../ui/radarState.js';
import { openWorldTab } from '../ui/worldDialog.js';
import { openRadarAt } from '../ui/radarPanel.js';

const some = (list) => list.slice(0, 6).map(tileName).join(', ') + (list.length > 6 ? ' ' + t('e mais {0}', list.length - 6) : '');
const openAt = (n) => () => { openRadarAt(n); openWorldTab('radar'); };
const change = (project, label, fn) => { const r = makeRadar(project.radar); fn(r); project.radar = r; project.touch('radar', label); };

registerCheck('radar', 'sp', ({ project }) => {
  const r = makeRadar(project.radar), out = [];
  const inputs = inputsNow(project);                       // (null while the changes of the project are being found: the check comes back after)
  // the project changes squares of the radar, and the mod leaves the radar as it is
  if (!r.on && inputs?.tiles.size) {
    const list = [...inputs.tiles.keys()].filter(n => !r.tiles[n]).sort((a, b) => a - b);
    if (list.length) out.push({ level: 'hint', kind: 'off', uids: [], open: openAt(list[0]),
      text: t('O projeto muda quadrados do radar ({0}), mas a atualização do radar e do mapa do menu está desligada: no jogo, o radar e o mapa mostram o lugar sem as mudanças.', some(list)),
      fix: { label: t('Ligar a atualização do radar'), run: () => change(project, 'Radar: ligar a atualização', (x) => { x.on = true; }) } });
  }
  // photos taken before the last changes of their square
  if (inputs) {
    const old = Object.entries(r.tiles).filter(([n, s]) => s.use === 'photo' && s.sign && s.sign !== photoSign(project, +n, inputs)).map(([n]) => +n).sort((a, b) => a - b);
    if (old.length) out.push({ level: 'warn', kind: 'photo', uids: [], open: openAt(old[0]),
      text: t('O projeto mudou depois da foto destes quadrados do radar: {0}. Tire as fotos de novo para elas mostrarem o mapa como está.', some(old)) });
  }
  // squares whose picture is not in the project any more (a project file cut short): they go back to the style of the game
  const lost = Object.entries(r.tiles).filter(([, s]) => s.pic && !picOf(s.pic)).map(([n]) => +n).sort((a, b) => a - b);
  if (lost.length) out.push({ level: 'error', kind: 'lost', uids: [], open: openAt(lost[0]),
    text: t('A imagem destes quadrados do radar não está no projeto: {0}. O mod não leva esses quadrados.', some(lost)),
    fix: { label: t('Voltar esses quadrados ao estilo do jogo'), run: () => change(project, 'Radar: estilo do jogo', (x) => { for (const n of lost) delete x.tiles[n]; }) } });
  return out;
});
