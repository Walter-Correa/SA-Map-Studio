// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the sequences of objectives (editor/sequences.js). A sequence without steps, a step whose area, vehicle or pickup is gone (or was
// never chosen), two sequences with the same command or one the scripts already use (Multiplayer), a start marker never placed (Singleplayer). A click opens the sequence in the
// Sequences tab of the Areas tool.
import { t } from '../ui/i18n.js';
import { registerCheck } from './diagnosis.js';
import { stepMissing, cmdClash, cmdReserved } from './sequences.js';
import { openAreas } from '../ui/areaTool.js';
import { openSequence } from '../ui/seqPanel.js';

const opener = (uid, step = -1) => () => { openSequence(uid, step); openAreas('seq'); };
const names = (list) => list.map(s => s.name).join(', ');

registerCheck('sequences', 'both', ({ project: p, mode }) => {
  const list = p.sequences || [], out = [];
  if (!list.length) return out;
  const empty = list.filter(s => !s.steps.length);
  if (empty.length) out.push({ kind: 'empty', level: 'warn', uids: [], open: opener(empty[0].uid),
    text: t('Sequências sem passos ({0}): no jogo elas terminam logo ao começar.', names(empty)) });
  for (const what of ['area', 'vehicle', 'pickup']) {
    const bad = [];
    for (const s of list) s.steps.forEach((st, i) => { if (stepMissing(p, st) === what) bad.push([s, i]); });
    if (!bad.length) continue;
    const where = bad.slice(0, 6).map(([s, i]) => t('{0}, passo {1}', s.name, i + 1)).join('; ') + (bad.length > 6 ? ' ' + t('e mais {0}', bad.length - 6) : '');
    const text = what === 'area' ? t('Passos sem a área que eles usam (apagada ou não escolhida): {0}. No jogo o passo termina na hora.', where)
      : what === 'pickup' ? t('Passos sem o pickup que eles usam (apagado ou não escolhido): {0}. No jogo o passo termina na hora.', where)
      : t('Passos de veículo cujo veículo foi apagado: {0}. No jogo qualquer veículo serve.', where);
    out.push({ kind: what, level: 'error', uids: [], open: opener(bad[0][0].uid, bad[0][1]), text });
  }
  if (mode === 'mp') {
    const taken = cmdReserved(list), all = cmdClash(list);
    const clash = list.filter(s => all.has(s.uid) && !taken.has(s.uid)), reserved = list.filter(s => taken.has(s.uid));
    if (clash.length) out.push({ kind: 'cmd', level: 'error', uids: [], open: opener(clash[0].uid),
      text: t('Sequências com o mesmo comando ({0}): só a primeira começa.', names(clash)) });
    if (reserved.length) out.push({ kind: 'cmdTaken', level: 'error', uids: [], open: opener(reserved[0].uid),
      text: t('Sequências com um comando que os scripts do mapa ou o servidor de teste já usam ({0}): troque o comando.', names(reserved)) });
  } else {
    const nowhere = list.filter(s => !s.start.x && !s.start.y);
    if (nowhere.length) out.push({ kind: 'start', level: 'warn', uids: [], open: opener(nowhere[0].uid),
      text: t('Sequências com o marcador de início no meio do mapa (0, 0): {0}. Escolha no mapa onde elas começam.', names(nowhere)) });
  }
  return out;
});
