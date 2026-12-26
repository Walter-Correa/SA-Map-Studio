// SPDX-License-Identifier: MPL-2.0
// The questions of the AI to the user, in the window of the editor. One never comes over a test, over another window or over another question, and it does not
// stay on the screen when nobody needs its answer anymore: the AI gave it up, the user cancelled, or nobody answered in time.
import { app, showConfirm } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { walking } from '../ui/walkTest.js';
import { modalOpen } from '../editor/viewport.js';
import { AiError } from './link.js';
import { noteChat } from './chat.js';

export const ANSWER = 150000;                     // ms the user has to answer: a use of a tool is given up after 180 s (ai_link.py)
export const TESTING = 'the user is testing the map in the editor now. Go on with what does not need them, and ask for this again after the test (when you are in the chat, it tells you that it ended).';
const waits = new Set();                          // told that the test ended (ai/tools.js)
export function askAfterTest(session) { waits.add(session); }
export function testOver() { const l = [...waits]; waits.clear(); return l; }

// The windows the AI opened with use_window and left open: they give way to a question and to what else needs the screen. close: what closes one
const mine = new Set();
export function opened(close) { mine.add(close); }
export function closeOpened() { const l = [...mine]; mine.clear(); for (const close of l) { try { close(); } catch (err) { console.error(err); } } }

// Waits until nothing else has the attention of the user. gone(): is it no longer needed? over: a window the question may come over
export async function calm(gone, over = null) {
  closeOpened();
  while (walking() || (modalOpen() && !over?.open) || app.vp?.capture) { if (gone()) return false; await new Promise(done => setTimeout(done, 400)); }
  return !gone();
}

// what: the name of what asks, for the AI; options: of showConfirm, and over: the window of the user it is about; plain: the question without its HTML, for the note in the chat. Gives yes or no; an AiError when there is no answer
export async function askUser(what, message, job, { over: about = null, ...options } = {}, plain = message) {
  if (walking()) { askAfterTest(job.session); throw new AiError(`${what}: ${TESTING}`); }
  const end = performance.now() + ANSWER;
  let late = false;
  const over = () => { late ||= performance.now() >= end; return late || !!job.stopped; };
  const free = await calm(over, about);
  const yes = free && await showConfirm(message, {
    title: t('Controle por IA'), confirmText: t('Permitir'), cancelText: t('Não permitir'), ...options,
    until: (gone) => { const timer = setTimeout(() => { late = true; gone(); }, Math.max(0, end - performance.now())), leave = job.onStop(gone); return () => { clearTimeout(timer); leave(); }; },
  });
  job.check();
  if (late) {
    noteChat(t('Ninguém respondeu a uma pergunta da IA, e ela foi fechada: {0}', plain));
    throw new AiError(`${what}: the user did not answer in time (they may be away), and the question was taken away. Go on with what does not need it, or tell them in the chat, and ask again when they are back.`);
  }
  return !!yes;
}
