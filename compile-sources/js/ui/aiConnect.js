// SPDX-License-Identifier: MPL-2.0
// The AI programs of this computer connected to the editor with one click, for the panel of the control by AI (ui/aiPanel.js): asks the server
// (ai_programs.py) which ones there are and if they know this editor, has it put in their lists, and says what is ready and what is missing.
import { esc, postJSON, toast, copyText } from './common.js';
import { t } from './i18n.js';

export const CLAUDE = 'claude-code';              // how Claude Code calls itself
export const GET_URL = 'https://claude.com/download';
// list: [{ id, title, link: 'yes' | 'other' (another copy of the editor) | 'no', open: can the editor begin a conversation in it?, app: is there the Claude app?,
// again: must it be opened again to see the editor? }]; busy: the one being connected; error: what did not work, of the program `of`
export const programs = { known: false, list: [], busy: '', error: '', detail: '', of: '' };

let told = () => {};
export function onPrograms(fn) { told = fn; }
export const programOf = (id) => programs.list.find(p => p.id === id);
export const linked = () => programs.list.filter(p => p.link === 'yes');

async function ask(what, id = '') {
  programs.busy = id; programs.error = '';
  if (what) told();
  const res = await postJSON('/api/ai/programs', { do: what, id }).catch(() => null);
  Object.assign(programs, { busy: '', known: true, of: id, error: res?.ok ? res.error || '' : 'failed', detail: res?.detail || '' }, res?.ok ? { list: res.list } : null);
  told();
  return !programs.error;
}
export const checkPrograms = () => (programs.busy ? null : ask(''));
export const connectProgram = (id) => (programs.busy ? false : ask('connect', id));
export async function disconnectProgram(id) { const name = programOf(id)?.title; if (!programs.busy && await ask('disconnect', id)) toast(t('{0} não vê mais o editor.', name)); }

// What the first message of a conversation says, for the AI to come to the chat of the editor
export const greeting = () => t('Quero montar no SA Map Studio. Converse comigo pelo chat do editor: leia lá o que eu pedi e responda por lá.');
export async function copyGreeting() { await copyText(greeting()); toast(t('Frase copiada. Cole numa conversa nova do seu programa de IA.')); }
// low: its window goes to the taskbar. Gives the number of the conversation, for endTalk (0: it did not open)
export const beginTalk = (id, low) => postJSON('/api/ai/programs', { do: 'talk', id, low, text: greeting() }).then(r => (r?.ok ? r.talk : 0), () => 0);
// Closes the window of a conversation the editor opened
export const endTalk = (talk) => postJSON('/api/ai/programs', { do: 'hush', talk }).then(r => !!r?.ok, () => false);
export async function openApp() {
  await copyGreeting();
  if (!(await postJSON('/api/ai/programs', { do: 'app' }).catch(() => null))?.ok) toast(t('Não consegui abrir o app Claude. Abra-o você mesmo.'), 'warn');
}

export const button = (b, label, cls = '', id = '') => `<button type="button" class="btn small${cls}" data-b="${b}"${id ? ` data-id="${id}"` : ''}>${esc(label)}</button>`;
// How a program is, with its button at the end of the line
export const line = (state, text, more = '') => `<div class="bp-info ai-dot ai-line" data-state="${state}"><span>${esc(text)}</span>${more}</div>`;
const nameOf = (id) => programOf(id)?.title || '';
const why = () => (!programs.error ? '' : `<p class="bp-note warn">${esc(programs.error === 'missing' ? t('Não encontrei esse programa de IA neste computador.') : programs.error === 'start' ? t('O programa que liga a IA ao editor não abriu. O antivírus pode ter bloqueado.')
  : t('Não consegui escrever na lista do {0}, e nada nela mudou. Copie a configuração, abaixo, e cole nele. {1}', nameOf(programs.of), programs.detail))}</p>`);
const missing = () => `<p class="bp-note">${esc(t('Não encontrei um programa de IA neste computador. Instale um, como o Claude Code, e volte aqui para conectar com um clique.'))}</p><div class="bp-actions">${button('get', t('Baixar o Claude Code'))}${button('again', t('Procurar de novo'))}</div>`;

// The buttons that turn the control by AI on: with a program connected, one; else one for each program found
export function startHtml() {
  const list = programs.list, ready = linked().length > 0;
  if (ready || !list.length) return `<div class="bp-actions">${button('on', t('Ligar'), ' primary')}</div>${programs.known && !list.length ? missing() : ''}`;
  return `<p class="bp-note">${esc(t('Um clique faz tudo: o editor entra na lista do seu programa de IA e permite que ele use o mapa.'))}</p>
    ${list.map((p, i) => `<div class="bp-actions">${button('join', t('Ligar com {0}', p.title), i ? '' : ' primary', p.id)}</div>`).join('')}
    <div class="bp-actions">${button('on', t('Ligar para outro programa'))}</div>`;
}

// What is ready and what is missing, one line for each program of this computer. rest: all of them, to connect and to disconnect, for the part of the panel
// that is closed; else what matters now: the connected ones, or all of them when there is none. talks: a conversation is open, and the open part of the panel
// says only that: the chat and the proposal need the room
export function stepsHtml(rest = false, talks = false) {
  const some = linked().length > 0 || !!programs.busy, list = programs.list.filter(p => !some || rest || p.link !== 'no' || p.id === programs.busy);
  if (rest ? !some && !talks : talks && !programs.busy && !programs.error) return '';
  return list.map(p => (programs.busy === p.id ? line('no', t('Conectando {0}…', p.title))
    : p.link === 'yes' ? line('yes', t('{0} conectado ao editor', p.title), rest ? button('leave', t('Desconectar'), '', p.id) : '')
      : p.link === 'other' ? line('no', t('{0} está ligado a outra cópia do editor', p.title), button('join', t('Usar esta'), '', p.id))
        : line('no', t('{0} ainda não conectado', p.title), button('join', t('Conectar'), linked().length ? '' : ' primary', p.id)))).join('')
    + (rest ? '' : (programs.known && !programs.list.length ? missing() : '') + why());
}
