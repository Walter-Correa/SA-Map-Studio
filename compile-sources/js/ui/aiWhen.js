// SPDX-License-Identifier: MPL-2.0
// What happens in each situation the AI and the user may meet, as the user wants it: the part "O que fazer quando…" of the panel of the control by AI. What each
// choice does is in js/ai/around.js, keep.js and draft.js, and in ui/aiPanel.js.
import { esc } from './common.js';
import { t } from './i18n.js';
import { WHEN, when } from '../ai/around.js';

const ROWS = {
  test: [() => t('Você testar no editor ou abrir o jogo com a IA trabalhando'), { go: () => t('A IA continua montando'), wait: () => t('A IA espera o fim do teste') }],
  both: [() => t('Você e a IA mudarem o mesmo item'), { me: () => t('Fica como você deixou'), ai: () => t('Fica como a IA fez') }],
  ready: [() => t('A proposta ficar pronta'), { open: () => t('Abrir este painel'), bar: () => t('Só avisar em cima do mapa') }],
  quiet: [() => t('A IA ficar 5 minutos sem dar sinal'), { warn: () => t('Avisar'), cancel: () => t('Cancelar o pedido') }],
  leave: [() => t('Fechar o projeto ou o editor com algo da IA sem resposta'), { keep: () => t('Guardar para a próxima vez'), drop: () => t('Descartar') }],
  close: [() => t('Fechar o editor ou desligar a IA com uma conversa aberta'), { shut: () => t('Fechar a conversa também'), stay: () => t('Deixar a conversa aberta') }],
};
export const whenHtml = () => Object.entries(ROWS).map(([k, [label, names]]) => `<label class="ai-when"><span>${esc(label())}</span><select data-when="${k}">${WHEN[k].map(v => `<option value="${v}"${when[k] === v ? ' selected' : ''}>${esc(names[v]())}</option>`).join('')}</select></label>`).join('');
