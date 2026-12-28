// SPDX-License-Identifier: MPL-2.0
// The chat of the panel of the control by AI: what the user asks for is written here, from the first request to each change, and the AI answers here. The
// conversation itself is one of the AI program of the user, in their account; the editor opens it for them when there is none, and tells how it is going.
import { $, esc, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { tellWays } from './gameTest.js';
import { beginTalk, copyGreeting, endTalk, linked } from './aiConnect.js';
import { chat, hearer, noteChat, onChat, unheard, write } from '../ai/chat.js';
import { link } from '../ai/link.js';
import { waits } from '../ai/tools.js';
import { paused, setPause, when } from '../ai/around.js';

const OPENS = 40000;                              // ms a program has to come to the chat before the user is told to look at its window
const LONG = 60000, LOST = 300000;                // ms without a sign of the AI: the user is told for how long it thinks; and what to do if its window stopped
const LEAVES = 8000, OBEYS = 20000;               // ms it has to come back to the chat after a cancel: the one still thinking, and the one that was told
let el = null, begun = 0, opened = null, drawn = '', timer = 0, asked = '';
let patience = 0;                                 // when the user chose to wait more for an AI that gives no sign
let win = null, leaving = 0;                      // win: the conversation the editor opened last, { talk, title, session }; leaving: when the user cancelled, until the AI obeys
let on = { say: () => false, cancel: () => {}, changed: () => {}, busy: () => false, options: () => ({}), keep: () => {} };

// say(text): is it a change of a proposal, taken by who waits for it? cancel(): the user gives up what they asked for; changed(): the chat has news; busy(): is the AI at work? options(), keep(): what is kept
export function setupChat(given) { on = given; window.addEventListener('pagehide', putAway); onChat(() => { if (chat.hears || chat.sessions.size) came(); on.changed(); }); }
// The conversation opened from here came to the chat: the next time, its window goes straight to the taskbar
function came() { if (!begun) return; begun = 0; if (win) win.session = [...chat.sessions].pop(); const o = on.options(); if (!o.met.includes(opened.id)) { o.met.push(opened.id); on.keep(); } }

// The page is loaded again (the mode of the game changed): the conversation goes on where it was. The server is the same one, and so are the programs
const AWAY = 'samap.aiTalk';
let ended = new Set();                            // the ones of them whose turn was over
let before = null;                                // the sessions that were in the conversation
function putAway() { try { if (link.on && (win || chat.list.length)) sessionStorage.setItem(AWAY, JSON.stringify({ boot: link.boot, win, sessions: [...chat.sessions], over: [...chat.over], list: chat.list })); else sessionStorage.removeItem(AWAY); } catch { /* no storage: it begins again */ } }
export function takeUp() {
  let was = null;
  try { was = JSON.parse(sessionStorage.getItem(AWAY)); sessionStorage.removeItem(AWAY); } catch { /* the same */ }
  if (!was || was.boot !== link.boot || chat.list.length) return;
  win = was.win; before = new Set(was.sessions); ended = new Set(was.over);
  chat.list = was.list.map(m => ({ ...m, time: new Date(m.time) }));
  for (const s of link.programs.keys()) backAgain(s);
  renderChat();
}
// A program that was in the conversation is still there: it is on its way back to the chat
export function backAgain(session) { if (before?.delete(session)) { chat.sessions.add(session); if (ended.has(session)) chat.over.add(session); chat.seenAt = performance.now(); } }

// The window of the conversation the editor opened closes with it, if the user chose so
export function shutTalk() { if (win && when.close === 'shut') endTalk(win.talk); win = null; begun = 0; }
// Its program closed in the middle of the conversation
export function lostTalk(session, client) {
  noteChat(t('A conversa com o {0} foi fechada.', client?.title || client?.name || win?.title || '?'));
  if (win?.session === session) win = null;
}
// Minutes without a sign of the AI, when it is time to tell the user (0: it is not)
export function silent() { if (waits()) return 0; const q = performance.now() - Math.max(chat.gotAt, chat.seenAt, patience); return stateNow() === 'works' && chat.sessions.size && !on.busy() && !paused() && q > LOST ? Math.floor(quietFor() / 60000) : 0; }
export const beMorePatient = () => { patience = performance.now(); };

export function chatBox() {
  el = document.createElement('div');
  el.className = 'ai-chat';
  el.innerHTML = `<div class="ai-talk" role="log" aria-live="polite" hidden></div><div class="ai-ear"></div>
    <textarea rows="2" maxlength="4000"></textarea><div class="bp-actions"><select hidden></select><button type="button" class="btn small primary" data-send></button></div>`;
  const text = $('textarea', el);
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  text.addEventListener('input', () => { $('[data-send]', el).disabled = !text.value.trim(); });
  $('select', el).addEventListener('change', (e) => { on.options().with = e.target.value; on.keep(); drawn = ''; renderChat(); });
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-send], [data-open], [data-copy], [data-cancel], [data-pause], [data-goon]'); if (!b) return; if ('send' in b.dataset) send(); else if ('pause' in b.dataset) setPause('me', true); else if ('goon' in b.dataset) goOn(); else if ('cancel' in b.dataset) on.cancel(); else if ('open' in b.dataset) begin(); else copyGreeting(); });
  return el;
}

// The program a conversation is opened in: the one the user chose, else the first that can be opened from here
function target() { const l = linked(), o = on.options(); return l.find(p => p.id === o.with) || l.find(p => p.open) || l[0] || null; }
const quietFor = () => performance.now() - Math.max(chat.gotAt, chat.seenAt);
const programOfTalk = (session) => { const c = link.programs.get(session); return c?.title || c?.name || win?.title || ''; };
// The conversations that were cancelled and did not come back yet
const disobeys = () => [...chat.sessions].filter(s => chat.cancelled.has(s));
// 'hears': it waits for the user; 'works'; 'leaving': the user cancelled, and it did not obey yet; 'opening'; 'lost': it opened and did not come; 'ended': its
// turn is over, which only it can say: an AI may think for many minutes without using the editor; 'none': there is no conversation
function stateNow() {
  if (leaving && !disobeys().length) leaving = 0;
  if (leaving) return 'leaving';
  if (paused() && (chat.sessions.size || on.busy())) return 'paused';
  if (chat.hears) return 'hears';
  if (chat.sessions.size) return !on.busy() && [...chat.sessions].every(s => chat.over.has(s)) ? 'ended' : 'works';
  if (begun) return performance.now() - begun < OPENS ? 'opening' : 'lost';
  return on.busy() && link.programs.size ? 'works' : 'none';
}
function workText() {
  const min = Math.floor(quietFor() / 60000);
  return on.busy() && quietFor() < LONG || min < 1 ? t('A IA está trabalhando…') : min === 1 ? t('A IA está pensando há 1 minuto…') : t('A IA está pensando há {0} minutos…', min);
}
export const cancelling = () => stateNow() === 'leaving';
export const PAUSED = { me: () => t('IA em pausa'), test: () => t('IA em pausa até o fim do teste'), game: () => t('IA em pausa enquanto o jogo está aberto'), full: () => t('IA em pausa enquanto você joga outro jogo') };
// The pause ends, whatever it was for
export function goOn() { if (paused() === 'full') tellWays(true); for (const w of ['me', 'test', 'game', 'full']) setPause(w, false); }
// What the bar over the map says while a conversation works ('': none does)
export const talking = () => { const s = stateNow(); return s === 'works' && chat.sessions.size ? workText() : ''; };

// After a cancel: the AI is told at its next step, and comes back to the chat. One that goes on thinking does not hear it: the conversation the editor opened
// is closed, and in the others the user stops it in its window
export function cancelTalk(why = '') {
  const state = stateNow();
  for (const m of unheard()) m.told = true;                                       // (what it did not read yet was given up too)
  noteChat(why || t('Você cancelou o pedido.'));
  setPause('me', false);                                                          // (the one of a test or of the game goes on until they end)
  if (state === 'opening' || state === 'lost') { begun = 0; if (win) endTalk(win.talk); win = null; } else if (disobeys().length) {
    const mine = leaving = performance.now(), told = () => disobeys().every(s => chat.cancelled.get(s) !== false), late = () => { if (leaving === mine) giveUp(); };
    // (one that hears of it only at the end of the first wait still has its time to come back)
    if (told()) setTimeout(late, OBEYS); else setTimeout(() => { if (leaving === mine && told()) setTimeout(late, OBEYS); else late(); }, LEAVES);
  }
  drawn = '';
  renderChat();
}
async function giveUp() {
  const left = disobeys();
  leaving = 0;
  if (!left.length) { drawn = ''; renderChat(); return; }                         // (it obeyed, and may be at something else already)
  const mine = win && left.includes(win.session) ? win : null;
  if (mine) chat.sessions.delete(mine.session);                                   // (it is closed from here: nobody is told that it was lost)
  if (mine && await endTalk(mine.talk)) {
    noteChat(t('A conversa com o {0} foi fechada. A sua próxima mensagem abre outra.', mine.title));
    if (win === mine) win = null;
  } else for (const s of left) chat.over.add(s);
  if (unheard().length && !chat.hears) begin();
  drawn = '';
  renderChat();
}

async function begin() {
  const p = target(), state = stateNow();
  if (!p) return;
  if (!p.open) { copyGreeting(); return; }
  chat.sessions.clear();
  const low = state !== 'lost' && on.options().met.includes(p.id);
  // (two at once would answer for each other. One whose turn is over stays, if the user chose that the conversations stay open)
  if (win && (state === 'lost' || when.close === 'shut')) endTalk(win.talk);
  begun = performance.now(); opened = p; win = null;
  renderChat();
  const talk = await beginTalk(p.id, low);
  if (talk && begun) win = { talk, title: p.title, session: '' };
  else if (talk && !chat.sessions.size) endTalk(talk);                             // (cancelled while it opened)
  else if (talk) win = { talk, title: p.title, session: [...chat.sessions].pop() };
  else { begun = 0; toast(t('Não consegui abrir o {0}. Abra-o você mesmo e cole a frase.', p.title), 'warn'); renderChat(); }
}

function send() {
  const text = $('textarea', el).value.trim();
  if (!text) return;
  $('textarea', el).value = '';
  asked = '';
  setPause('me', false);                                                         // (the user wants something of it)
  const state = stateNow(), change = on.say([...unheard().map(m => m.text), text].join('\n'));
  write(text);
  if (change) for (const m of unheard()) m.told = true;
  // (one that opened and waits for an answer in its window gets the message when it comes)
  else if (state === 'none' || (state === 'lost' && !win) || (state === 'ended' && target()?.open)) begin();
  drawn = '';
  renderChat();
  $('textarea', el).focus({ preventScroll: true });
}

// Puts the user in the field, to write what it asks
// An example of what to ask for goes to the text box, for the user to change or send; what they were writing stays
let example = '';
export function suggest(text) {
  const field = $('textarea', el), own = field.value.trim();
  field.value = own && own !== example ? `${own}\n${text}` : text; example = text;
  $('[data-send]', el).disabled = false;
  field.focus({ preventScroll: true }); field.setSelectionRange(field.value.length, field.value.length); el.scrollIntoView({ block: 'nearest' });
}
export function writeTo(question) { asked = question; renderChat(); $('textarea', el).focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); }

export function renderChat() {
  if (!el) return;
  const state = stateNow(), p = target(), waiting = unheard().length, list = linked(), talk = $('.ai-talk', el), field = $('textarea', el);
  clearTimeout(timer);
  if (state === 'opening') timer = setTimeout(renderChat, OPENS - (performance.now() - begun) + 50);
  else if (state === 'works' && chat.sessions.size) timer = setTimeout(renderChat, 20000);
  const button = (what, label) => `<button type="button" class="btn small" data-${what}>${esc(label)}</button>`;
  const busy = state === 'works' ? workText() : '', two = state === 'hears' && chat.sessions.size > 1 ? programOfTalk(hearer()) : '', quit = button('cancel', t('Cancelar pedido')), stuck = state === 'ended' && [...chat.sessions].find(s => chat.cancelled.get(s) === false), still = stuck ? programOfTalk(stuck) : '';
  const sig = [uiLocale(), state, paused(), link.programs.size, busy, two, still, quietFor() > LOST, p?.id, waiting, asked, list.map(l => l.id).join(), chat.list.length, chat.list[0]?.time.getTime()].join('|');
  if (sig === drawn) return;
  drawn = sig;
  const news = talk.childElementCount !== chat.list.length || state === 'works';
  talk.hidden = !chat.list.length;
  talk.innerHTML = chat.list.map(m => `<div class="ai-msg" data-who="${m.who}"${m.told ? '' : ' data-wait'} title="${esc(m.time.toLocaleTimeString(uiLocale()))}">${esc(m.text)}</div>`).join('');
  if (news) talk.scrollTop = talk.scrollHeight;
  const say = (dot, text, more = '') => `<div class="bp-info ai-dot" data-state="${dot}"><span>${esc(text)}</span></div>${more ? `<div class="bp-actions">${more}</div>` : ''}`;
  const stop = button('pause', t('Pausar'));
  $('.ai-ear', el).innerHTML = state === 'paused' ? say('no', PAUSED[paused()](), button('goon', t('Continuar')) + quit) : state === 'hears' ? say('yes', two ? t('{0} está ouvindo: pode escrever', two) : t('A IA está ouvindo: pode escrever'))
    : state === 'works' ? say('work', waiting ? t('A IA está trabalhando. Ela lê a sua mensagem no próximo passo.') : busy, stop + quit)
        + (quietFor() > LOST ? `<p class="bp-note">${esc(t('Pedidos grandes demoram. Se a janela da IA já parou, cancele e mande de novo.'))}</p>` : '')
      : state === 'leaving' ? say('work', t('Cancelando…'))
      : state === 'opening' ? say('work', on.options().met.includes(opened.id) ? t('Abrindo o {0}, na barra de tarefas…', opened.title) : t('Abrindo o {0}… Se a janela dele fizer uma pergunta, responda lá.', opened.title), quit)
        : state === 'lost' ? say('no', t('O {0} abriu, mas ainda não chegou aqui. Veja se a janela dele está esperando uma resposta sua.', opened.title), button('open', t('Abrir de novo')) + quit)
          : state === 'ended' ? say('no', still ? t('O {0} pode ainda estar pensando. Aperte Esc na janela dele para ele parar.', still) : t('A IA encerrou a vez dela. Escreva na janela dela para continuar, ou abra outra conversa.'), p?.open ? button('open', t('Abrir outra conversa')) : button('copy', t('Copiar a frase')))
            : !p ? say('no', t('Conecte um programa de IA para conversar por aqui.'))
              : p.open && waiting ? say('no', t('A sua mensagem ainda não foi lida.'), button('open', t('Abrir conversa')))
              : p.open ? `<p class="bp-note">${esc(link.programs.size ? t('O {0} já está aberto em outra janela. Continue por ela, ou escreva aqui para abrir outra conversa.', programOfTalk(link.programs.keys().next().value)) : t('Escreva o que você quer montar. Ao enviar, o editor abre o {0}, e a resposta dele aparece aqui.', p.title))}</p>`
                : `<p class="bp-note">${esc(waiting ? t('A sua mensagem está guardada. Abra uma conversa nova no {0} e cole a frase, para ele vir ler.', p.title) : t('Para conversar com o {0} por aqui, abra uma conversa nova nele e cole a frase.', p.title))}</p><div class="bp-actions">${button('copy', t('Copiar a frase'))}</div>`;
  field.placeholder = asked || (chat.list.length ? t('Escreva para a IA') : t('Por exemplo: monte uma pracinha com bancos no ponto que marquei'));
  field.setAttribute('aria-label', t('Escreva para a IA'));
  const pick = $('select', el);
  pick.hidden = list.length < 2 || state !== 'none';
  pick.setAttribute('aria-label', t('Conversar com'));
  pick.innerHTML = list.map(l => `<option value="${l.id}"${l === p ? ' selected' : ''}>${esc(l.title)}</option>`).join('');
  $('[data-send]', el).textContent = t('Enviar');
  $('[data-send]', el).disabled = !field.value.trim();
}
