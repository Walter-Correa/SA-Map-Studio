// SPDX-License-Identifier: MPL-2.0
// The chat between the user and the AI in the panel of the editor. The AI is the one of the program of the user, in its own conversation there: it listens by
// a use of the tool `chat` that stays open until the user writes or answers a proposal, so waiting costs nothing. What the user writes while it works goes
// with the answer of the next tool it uses, and what nobody hears yet waits for the next one that listens.
import { AiError } from './link.js';

const MOST = 200, LONG = 4000;                    // messages kept; characters of one
const IDLE = 12;                                  // waits in a row that ended with nothing: then the AI is told to end its turn (each new wait uses the plan of the user)

// list: [{ who: 'me' | 'ai' | 'note' (the editor), text, time, told: did the AI get it?, read: did the user see it? }]; hears: uses of `chat` waiting now; sessions: the programs that talk
// here; gotAt: when the AI last got something the user wrote; seenAt: when it last did anything; over: the sessions told to end their turn;
// cancelled: session -> was it told that the user cancelled what it was doing?
export const chat = { list: [], hears: 0, sessions: new Set(), gotAt: 0, seenAt: 0, over: new Set(), cancelled: new Map() };
export const CANCELLED = 'The user cancelled, in the editor, what you were doing. Stop it: do nothing more of it, and do not show what is left of it. If they asked you for something else since then, do that. If not, call chat, to hear what they want next.';
let changed = () => {}, idle = 0;
const ears = new Map();                           // what wakes each use of `chat` that waits -> its session
export function onChat(fn) { changed = fn; }

function push(m) { chat.list.push({ time: new Date(), told: true, ...m }); if (chat.list.length > MOST) chat.list.splice(0, chat.list.length - MOST); changed(); }
export function write(text) { push({ who: 'me', text: text.slice(0, LONG), told: false }); wakeChat(); }
export const unheard = () => chat.list.filter(m => !m.told);
export function clearChat() { chat.list = []; changed(); }
export function wakeChat() { for (const look of [...ears.keys()]) look(); }
export function noteChat(text) { push({ who: 'note', text }); }
// The program that hears what the user writes now (with more than one waiting, the one that waits for longer)
export const hearer = () => ears.values().next().value;
export const listens = (session) => [...ears.values()].includes(session);
// The user stopped the program itself while it listened: its turn is over
export function quitChat(session) { if (chat.sessions.has(session)) { chat.over.add(session); changed(); } }
// A program that closed. Gives whether it was in a conversation that was not over
export function leaveChat(session) { const was = chat.sessions.delete(session) && !chat.over.has(session); chat.over.delete(session); chat.cancelled.delete(session); return was; }

// What the user wrote and the AI did not get yet, as text for it ('': nothing)
export function news() {
  const l = unheard();
  for (const m of l) m.told = true;
  if (l.length) { idle = 0; chat.gotAt = performance.now(); queueMicrotask(changed); }
  return l.length ? `The user wrote in the chat of the editor: ${l.map(m => JSON.stringify(m.text)).join(' ')}` : '';
}

// answer(session): what the user said of the proposal and the AI did not get yet, as text; before(): is a proposal waiting for them? around: what happened
// meanwhile (ai/around.js): wakes(session): is it worth ending the wait? take(session): the text
// moment(session): what the user has before them, which goes with what they wrote (ai/moment.js)
// unfinished(): what it is making and did not show yet, in words ('': nothing)
export function chatTool(answer, before, around, moment, unfinished) {
  const run = async (a, job) => {
    const say = String(a.say || '').trim(), first = !chat.sessions.has(job.session), gaveUp = chat.cancelled.get(job.session) === false ? 'The user cancelled your last request: do nothing more of it.\n' : '';
    chat.sessions.add(job.session); chat.cancelled.delete(job.session);
    if (say) push({ who: 'ai', text: say.slice(0, LONG) });
    const got = () => { const wrote = news(), said = [answer(job.session), wrote, wrote && moment(job.session)].filter(Boolean); return said.length || around.wakes(job.session) ? [around.take(job.session), ...said].filter(Boolean).join('\n') : ''; };
    let out = got();
    // (said in the middle of the work: waiting for the user here would stop it, and they wait for it)
    if (!out && say && [true, 'true', 'yes'].includes(a.working)) return `${gaveUp}They read it. Go on with the work now, and call chat again when it is done.`;
    const open = !out && say ? unfinished() : '';
    if (open) return `${gaveUp}They read it. ${open} If you told them you go on, do it now; when it is ready, call proposal with action "show". If you asked them something, call chat again, without say, to hear the answer.`;
    if (!out) {
      chat.hears++; changed();
      try {
        out = await new Promise((done, fail) => {
          const look = () => { const t = got(); if (t) end(done, t); }, leave = job.onStop(() => end(fail, new AiError(job.stopped)));
          const end = (fn, v) => { ears.delete(look); leave(); job.late = null; fn(v); };
          ears.set(look, job.session);
          job.late = () => end(done, '');
        });
      } finally { chat.hears--; changed(); }
    }
    if (out) { idle = 0; return gaveUp + out + (first ? '\nDo it, and when it is done answer with chat (say), which waits for the next message. To tell them something before that, say it with working: true, which does not wait.' : ''); }
    const more = around.take(job.session);
    if (more) return `${gaveUp}${more}\nThe user wrote nothing: call chat again, without say, to go on listening.`;
    if (++idle >= IDLE) { idle = 0; chat.over.add(job.session); return 'The user wrote nothing for a long time. End your turn now: tell them, in your own conversation, to write there when they want to go on.'; }
    return `${gaveUp}Nothing yet${before() ? ', and your proposal is still before them' : ''}. If you told them that you would do something and did not do it, do it now. If not, call chat again, without say, to go on listening.`;
  };
  run.apart = true;                               // (it waits for the user: the other tools go on)
  return run;
}
