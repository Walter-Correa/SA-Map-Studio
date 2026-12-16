// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the water the project makes or changes (Singleplayer, editor/waterModel.js)
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { registerCheck } from './diagnosis.js';
import { EDGE, EXTENDED, SHALLOW_DEPTH, waterBox, resolveWater, countWater, overLimits, overWater, meanZ } from './waterModel.js';

const at = (w) => { const b = waterBox(w); return { x: b.x, y: b.y, z: b.z }; };
const issue = (level, kind, list, text) => (list.length ? [{ level, kind, uids: list.map(w => w.uid), at: at(list[0]), text }] : []);

registerCheck('water', 'sp', ({ project }) => {
  const file = app.vp?.water?.file, waters = project.waters || [];
  if (!file || !waters.length) return [];
  const { pieces, lost } = resolveWater(file, waters), used = countWater(pieces), over = overLimits(used, EXTENDED), byUid = new Map(waters.map(w => [w.uid, w])), out = [];
  if (over.length) out.push({ level: 'error', kind: 'limit', uids: [], at: at(waters.filter(w => !w.gone).pop() || waters[0]), text: t('Água demais no projeto: nem o script do mod consegue colocar tudo no jogo. Apague ou simplifique alguns lagos.') });
  // made over another water.dat (another game folder, or a mod that has its own)
  out.push(...issue('warn', 'changed', lost.filter(w => !w.gone), t('Águas do jogo mudadas no projeto que não existem no arquivo de água desta pasta do GTA: elas entram como água nova, e a original pode aparecer junto.')));
  out.push(...issue('warn', 'gone', lost.filter(w => w.gone), t('Águas do jogo apagadas no projeto que não existem no arquivo de água desta pasta do GTA: nada é apagado no lugar delas.')));
  // a deep water over another one: whoever is in the one below, up to where the game still finds the one above, is under that one
  const deep = [...new Set(overWater(pieces).filter(p => !p.shallow && p.uid).map(p => byUid.get(p.uid)))].filter(Boolean);
  out.push(...issue('hint', 'deep', deep, t('Água funda por cima de outra água mais baixa: embaixo dela o jogo acha que o jogador está mergulhado. Deixe a de cima como Rasa ({0} m).', SHALLOW_DEPTH)));
  const edge = waters.filter(w => w.type === 'piece' && !w.gone && Math.abs(meanZ(w.v)) > 0.05 && w.v.some(p => Math.abs(p.x) >= EDGE || Math.abs(p.y) >= EDGE));
  out.push(...issue('hint', 'edge', edge, t('Água na borda do mapa com outro nível: nos cantos da borda o jogo sempre usa o nível do mar (0), e ela fica inclinada.')));
  return out;
});
