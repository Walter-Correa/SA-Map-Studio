// SPDX-License-Identifier: MPL-2.0
// What happens in each situation the AI and the user may meet, as the user wants it: the part "O que fazer quando…" of the panel of the control by AI. What each
// choice does is in js/ai/around.js, keep.js and draft.js, and in ui/aiPanel.js. With them, how its tests in the game are (ui/gameTest.js).
import { esc } from './common.js';
import { t } from './i18n.js';
import { aiGame, MINUTES } from './gameTest.js';
import { WHEN, when } from '../ai/around.js';

const ROWS = {
  test: [() => t('Você testar no editor ou abrir o jogo com a IA trabalhando'), { go: () => t('A IA continua montando'), wait: () => t('A IA espera o fim do teste') }],
  both: [() => t('Você e a IA mudarem o mesmo item'), { me: () => t('Fica como você deixou'), ai: () => t('Fica como a IA fez') }],
  ready: [() => t('A proposta ficar pronta'), { open: () => t('Abrir este painel'), bar: () => t('Só avisar em cima do mapa') }],
  quiet: [() => t('A IA ficar 5 minutos sem dar sinal'), { warn: () => t('Avisar'), cancel: () => t('Cancelar o pedido') }],
  leave: [() => t('Fechar o projeto ou o editor com algo da IA sem resposta'), { keep: () => t('Guardar para a próxima vez'), drop: () => t('Descartar') }],
  close: [() => t('Fechar o editor ou desligar a IA com uma conversa aberta'), { shut: () => t('Fechar a conversa também'), stay: () => t('Deixar a conversa aberta') }],
  play: [() => t('Você abrir o GTA enquanto a IA testa nele'), { ask: () => t('Perguntar: assumir o jogo ou encerrar o teste'), end: () => t('Encerrar o teste da IA') }],
  edit: [() => t('Você mudar o mapa enquanto a IA testa no jogo'), { old: () => t('O teste segue com o mapa de antes'), new: () => t('As mudanças entram no jogo') }],
  full: [() => t('Você abrir outro jogo em tela cheia durante o teste da IA'), { wait: () => t('A IA espera você fechar'), go: () => t('A IA continua testando') }],
};
export const whenHtml = () => Object.entries(ROWS).map(([k, [label, names]]) => `<label class="ai-when"><span>${esc(label())}</span><select data-when="${k}">${WHEN[k].map(v => `<option value="${v}"${when[k] === v ? ' selected' : ''}>${esc(names[v]())}</option>`).join('')}</select></label>`).join('');
const pick = (k, label, list, now) => `<label class="ai-when"><span>${esc(label)}</span><select data-ai-game="${k}">${list.map(([v, name]) => `<option value="${v}"${String(v) === String(now) ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
export const aiGameHtml = () => `<p class="bp-note">${esc(t('Peça, por exemplo: "teste no jogo para mim". O GTA abre atrás das janelas, sem som, só para a IA.'))}</p>`
  + pick('minutes', t('Tempo máximo de um teste'), MINUTES.map(n => [n, t('{0} minutos', n)]), aiGame.minutes)
  + pick('mods', t('Os seus mods do Modloader'), [['out', t('Ficam de fora do teste')], ['in', t('Entram no teste')]], aiGame.mods)
  + pick('peek', t('Quando o jogo do teste abrir'), [['on', t('Mostrar o jogo no Espiar')], ['off', t('Só avisar em cima do mapa')]], aiGame.peek);
