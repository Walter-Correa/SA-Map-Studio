// SPDX-License-Identifier: MPL-2.0
// The tools the AI uses, put together: what each one does is in the other files of this folder. Here is what depends on the user: may this program use
// the editor, may it change the draft, and the proposal, which waits for their answer. The panel (ui/aiPanel.js) shows it and sets the answer.
import { AiError, link, onLink, setTools, until } from './link.js';
import { closeDraft, draftNow } from './draft.js';
import { editorStatus, findModels, queryMap, setStatusMore } from './query.js';
import { runCommands, setWriteGate, undoDraft } from './commands.js';
import './build.js';
import './places.js';
import './gameWorld.js';
import './shape.js';
import './adjust.js';
import { findTextures } from './things.js';
import './play.js';
import './screen.js';
import { findCommands } from './guide.js';
import { editorAction, setActionGate } from './actions.js';
import './desk.js';
import './library.js';
import './track.js';
import './trafficFile.js';
import './playback.js';
import './playTest.js';
import './playGame.js';
import './gameReport.js';
import './windows.js';
import { takeLook } from './picture.js';
import { changeNews } from './gameTest.js';
import { CANCELLED, chat, chatTool, leaveChat, news, quitChat, unheard, wakeChat } from './chat.js';
import { cameBack, forgetSession, knows, mayGo, projectNews, takeNews, tellAi, wakes } from './around.js';
import { ANSWER, testOver } from './ask.js';
import { forgetMoment, momentText, proposalText, sinceText, whereText } from './moment.js';
import { app } from '../ui/common.js';

// For the programs that do not give the AI the instructions of the link: the first answer of the status says them
const HOW = 'How to work: call find_commands first: it lists the ready builders of this editor (rooms with doors, windows and furniture, houses, fences, rows along a street) and everything else it does in this mode. Use a builder whenever there is one, and never put its walls or furniture one by one. To change what is there (other furniture in a room, a bigger house, other trees) change it whole, with its own command: what was there goes out in the same run, and what the user did not speak of stays. Then measure with query_map, choose single objects with find_models, and build with run_commands (without z a thing stands on the ground). Look at the result with look. Then proposal with action "show" puts it before the user, who accepts it or not. The chat of the editor is the tool chat.';
const met = new WeakSet();                        // the programs that were told

// level: 'propose' | 'look'; answer: what the user said of the last proposal, { kind: 'accepted' | 'part' | 'change' | 'refused' | 'gone', ... };
// waiting: uses of `proposal` waiting for it; by: the program that made the last proposal; last: the one that used a tool last
export const talk = { level: 'propose', answer: null, waiting: 0, by: '', last: '' };
export const waits = () => !!draftNow()?.shown && !talk.answer;
const unfinished = () => { const d = draftNow(); return d && !d.shown && d.steps.length ? `But what you made in ${d.steps.length} runs of commands is still in your draft: they do not see it as a proposal, and cannot accept it.` : ''; };

const ANSWERS = {
  accepted: (a) => `Accepted: all of it is in the project now (items: ${a.done}${a.gone ? `, taken away: ${a.gone}` : ''}). The draft is empty.`,
  part: (a) => `Accepted in part: ${a.done + a.gone} of ${a.of} items are in the project now. Refused by the user: ${a.refused.slice(0, 20).join('; ')}${a.refused.length > 20 ? '; ...' : ''}. The draft is empty.`,
  change: (a) => `The user asks for a change: ${JSON.stringify(a.text)}. Your draft is as you left it: correct it with run_commands (or undo) and show it again.`,
  refused: () => 'Refused: the user does not want this. The draft is empty. Ask them what they would like before trying again.',
  // (away: the project, one beside the open one, that the user took off the map)
  gone: (a) => (a.away ? `The user did not answer: they took the project ${JSON.stringify(a.away)} off the map. ${a.kept ? 'The proposal is kept, and comes back when that project is opened, or changed again.' : 'The proposal is gone.'}` : a.kept ? 'The user did not answer: they opened another project. The proposal is kept, and comes back when they open that project again.' : 'The user did not answer: they opened another project, and the proposal is gone.'),
};
// shownAt: when the proposal was shown; reopened(): tells the panel that the AI took it back to work on it
let shownAt = 0, reopened = () => {};
// The answer of the user, for the AI that listens to the chat, once ('': there is none that it did not get)
function answerNews(session) { if (!talk.answer || talk.answer.told || (talk.by !== session && link.programs.has(talk.by))) return ''; talk.answer.told = true; return 'The proposal. ' + said(); }
const said = () => ANSWERS[talk.answer.kind](talk.answer) + (talk.answer.left ? ` Left out because the user changed them meanwhile: ${talk.answer.left}.` : '');

const ONLY_LOOK = 'The user only lets you look: you can ask and take pictures, not change anything. They choose this in the AI panel of the editor.';
function mayWrite(job) {
  if (talk.level === 'look') throw new AiError(ONLY_LOOK);
  // (two of them in one draft would build over each other)
  const d = draftNow();
  if (d?.by && d.steps.length && d.by !== job.session && link.programs.has(d.by) && !chat.over.has(d.by)) throw new AiError(`Another AI program (${link.programs.get(d.by).title || link.programs.get(d.by).name}) is working in this editor, and only one builds at a time. Tell the user, and wait until its proposal is answered.`);
  if (waits() && chat.gotAt > shownAt) { draftNow().shown = false; reopened(); }          // (the user asked for something else in the chat, with the proposal before them)
  if (waits()) throw new AiError('Your proposal is before the user. Wait for the answer (proposal with action "status"), or take it back with action "discard".');
}

// Waits until the proposal is no longer before the user, for this long at most. Nothing runs meanwhile
const listening = new Set();
export function answered() { for (const look of [...listening]) look(); if (talk.answer && !talk.answer.told) wakeChat(); }
function reply(job, ms) {
  if (!waits()) return Promise.resolve();
  return new Promise((done, fail) => {
    const end = () => { clearTimeout(timer); listening.delete(look); leave(); }, look = () => { if (!waits()) { end(); done(); } };
    const timer = setTimeout(() => { end(); done(); }, ms), leave = job.onStop(() => { end(); fail(new AiError(job.stopped)); });
    listening.add(look);
  });
}

function proposalTool(show) {
  const run = async (a, job) => {
    if (a.action === 'discard') { const had = draftNow(); if (had) { const was = had.shown; had.shown = false; try { mayWrite(job); } catch (err) { had.shown = was; throw err; } } talk.answer = null; closeDraft(); return had ? 'The draft was thrown away.' : 'There was no draft.'; }
    if (a.action === 'show') {
      mayWrite(job);
      const d = draftNow()?.follow();
      if (!d?.rows().size) throw new AiError('The draft is empty: there is nothing to show.');
      d.note = String(a.note || '').trim().slice(0, 600);
      d.show();
      talk.by = d.by = job.session; talk.answer = null; shownAt = performance.now();
      show();
      if (chat.sessions.has(job.session)) return `${proposalText()} Call chat now, with a short say about what is there: it brings their answer (accepted, refused, or what to change).`;
    } else if (!draftNow() && !talk.answer) return 'There is no proposal.';
    talk.waiting++;
    try { await reply(job, (a.wait ?? 45) * 1000); } finally { talk.waiting--; }
    if (talk.answer) { talk.answer.told = true; return said(); }
    return draftNow()?.shown ? 'The proposal is on the map of the user, who did not answer yet. Tell them, in the chat, that it is there and that they can accept it, refuse it or ask for a change in the editor, and call proposal with action "status" when they say they answered.'
      : 'There is a draft that was not shown to the user yet: call proposal with action "show".';
  };
  run.apart = true;                               // (it waits for the user: the other tools go on)
  return run;
}

// allow(client): a promise of yes or no; show(): the proposal goes before the user; used(name, args, client, ms, wrong): for the record
// hidden(): the AI took the proposal back to change it; left(session, client): a program closed in the middle of a conversation
export function setupTools({ allow, show, used, hidden, left }) {
  reopened = hidden;
  onLink((what, session, client) => {
    if (what === 'again') cameBack(session);
    else if (what === 'quit') { if (client === 'chat') quitChat(session); }
    else if (what === 'bye') { forgetSession(session); forgetMoment(session); if (leaveChat(session)) left(session, client); }
    else if (what === 'state') for (const s of [...chat.sessions, ...chat.cancelled.keys()]) if (!link.programs.has(s)) leaveChat(s);
  });
  app.on('walk', (on) => { if (!on) for (const s of testOver()) if (link.programs.has(s)) tellAi(s, 'The test in the editor ended: the user can be asked again.', true); });
  const status = async (a, job) => { const text = [await editorStatus(), ...(app.project ? [...whereText(), ...sinceText(job.session)] : [])].join('\n'), who = link.programs.get(job.session) || job.client; if (met.has(who)) return text; met.add(who); return text + '\n\n' + HOW; };
  const list = { editor_status: status, find_commands: findCommands, find_models: findModels, find_textures: findTextures, query_map: queryMap, look: takeLook, run_commands: async (a, job) => [await runCommands(a, job), await changeNews(job)].filter(Boolean).join('\n'), editor_action: editorAction, proposal: proposalTool(show), undo: undoDraft, chat: chatTool(answerNews, waits, { wakes, take: takeNews }, momentText, unfinished) };
  const watched = (name, fn) => {
    const run = async (args, job) => {
      const at = performance.now(), who = job.session;
      let bad = '';
      talk.last = who; chat.seenAt = at; chat.over.delete(who);
      try {
        if (name !== 'chat' && chat.cancelled.has(who)) {
          if (!chat.cancelled.get(who)) { chat.cancelled.set(who, true); throw new AiError(CANCELLED); }
          chat.cancelled.delete(who);                                            // (it was told, and goes on: the user asked it for something else)
        }
        if (!app.initialProjectLoaded) await until(() => app.initialProjectLoaded, job, 90000);        // (the editor is still opening: this is not the project of the user yet)
        if (name !== 'chat') await mayGo(job);
        // (what it was making was for the project that closed: it is told before it does anything in this one)
        const other = name === 'chat' ? '' : projectNews(who, name === 'editor_status');
        if (other && name !== 'editor_status') throw new AiError(other + ' This was not done.');
        const own = name === 'editor_action' && ['projects', 'versions'].includes(args.name);
        const out = await fn(args, job);
        if (own) knows(who);                                                     // (it opened the other project itself)
        const wrote = name !== 'chat' && chat.sessions.has(who) ? news() : '', extra = [other, name === 'chat' ? '' : takeNews(who), wrote, wrote && momentText(who)].filter(Boolean).join('\n');
        if (!extra) return out;
        const more = '\n\n' + extra;                                             // (what the user wrote meanwhile goes along)
        return typeof out === 'string' ? out + more : { ...out, text: out.text + more };
      } catch (err) { bad = err?.message || String(err); throw err; } finally { chat.seenAt = performance.now(); used(name, args, job.client, performance.now() - at, bad); }
    };
    run.apart = fn.apart;
    return run;
  };
  setTools(Object.fromEntries(Object.entries(list).map(([k, fn]) => [k, watched(k, fn)])), async (client, job) => {
    let timer = 0;
    const stopped = new Promise((_, fail) => {
      if (!job) return;
      job.onStop(() => fail(new AiError(job.stopped)));
      timer = setTimeout(() => fail(new AiError('The user did not say yet if this program may use the editor: the question is on their screen. Ask them to answer it, and try again.')), ANSWER);
    });
    const yes = await Promise.race([allow(client), stopped]).finally(() => clearTimeout(timer));
    if (yes === null) throw new AiError('The question if this program may use the editor left the screen without an answer. Try again: the user is asked again.');
    if (!yes) throw new AiError('The user did not allow this program to use the editor. They can allow it in AI, in the top bar of the editor.');
  });
  setWriteGate(mayWrite);
  setActionGate(() => { if (talk.level === 'look') throw new AiError(ONLY_LOOK); });
  setStatusMore(() => [
    talk.level === 'look' ? 'The user only lets you look: you cannot change anything.' : 'You may make proposals; what the user accepts goes into the project.',
    ...(unheard().length && !chat.sessions.size ? ['The user wrote to you in the chat of the editor: call chat to read it.'] : []),
    ...(draftNow()?.returned ? ['This draft was made before the project was closed (or the editor), and came back with it: it is yours to go on with, or to throw away if the user wants something else.'] : []),
    ...(waits() ? [`${proposalText()} They did not answer yet.`] : talk.answer ? ['The last proposal: ' + said()] : []),
  ]);
}

// What an accepted or refused row is, for the AI
export const rowName = (r) => { const m = (r.after.data || r.before.data).model; return r.uid + (m !== undefined ? ' model ' + m : ''); };
export const connected = () => [...new Map([...link.programs.values()].map(c => [c.name, c])).values()];
