// SPDX-License-Identifier: MPL-2.0
// The control by AI, on the side of the page: while it is on, one request stays open in the server (compile-sources/ai_link.py) and brings what the AI
// programs ask; each use of a tool is done here (ai/tools.js) and its answer goes back. Off, nothing runs. It never waits for a timer or for a picture of
// the screen: the user writes to the AI in another window, and in a page out of sight both almost stop.
import { postJSON } from '../ui/common.js';

export const link = {
  on: false,
  command: null,                                  // [program, arguments...]: what an AI program starts
  programs: new Map(),                            // session -> { name, title, version }: the AI programs connected
  jobs: new Map(),                                // id -> Job: what is being done now
  boot: '',                                       // which run of the server this is
  game: () => false,                              // does somebody want to know if the game is open?
  used: new Map(),                                // session -> performance.now() of the end of its last use of a tool
};
let turn = 0, tools = {}, gate = null;
const told = new Set();

// fn(what, more): 'state' (on, off, who is connected), 'job' (something began or ended), 'bye' (a program closed: its session, who it was), 'again' (a session
// from before the editor was opened, or its page loaded again), 'quit' (a program gave up a use of a tool: its session, the tool), 'game' (is the game open?), 'dead' (the server stopped answering)
export function onLink(fn) { told.add(fn); return () => told.delete(fn); }
const tell = (what, ...more) => { for (const fn of told) { try { fn(what, ...more); } catch (err) { console.error(err); } } };

// tools: name -> async (args, job) => text | { text, images: [{ data, mimeType }] }; gate(client, job): resolves when the user allows this program
export function setTools(list, allow) { tools = list; gate = allow; }

// A wrong use of a tool, or something that cannot be done: its text goes to the AI as it is
export class AiError extends Error {}

class Job {
  constructor(m) { this.id = m.id; this.session = m.session; this.client = m.client; this.tool = m.tool; this.args = m.args; this.stopped = ''; this.doing = ''; this.ends = new Set(); this.late = null; }
  // Ends the job in its next step. why: what the AI is told
  stop(why) { this.stopped ||= why; for (const fn of this.ends) fn(); this.ends.clear(); }
  check() { if (this.stopped) throw new AiError(this.stopped); }
  onStop(fn) { this.ends.add(fn); return () => this.ends.delete(fn); }
  // What it is doing now, for the bar over the map
  say(text) { this.doing = text; tell('job'); }
}

// stay: do the conversations the editor opened stay open when it closes?
export async function startLink(stay = false) {
  const res = await postJSON('/api/ai/start', { stay });
  if (!res?.ok) throw new Error('the server did not turn the control by AI on');
  link.on = true;
  link.command = res.command;
  link.boot = res.boot;
  link.programs.clear();
  turn = res.turn;
  listen(turn);
  tell('state');
}

export async function stopLink() {
  turn = 0;
  link.on = false;
  stopJobs('The user turned the control by AI off.');
  link.programs.clear();
  tell('state');
  await postJSON('/api/ai/stop', {}).catch(() => { /* the server is closing */ });
}

export function stopJobs(why = 'The user stopped this in the editor. Ask what they want before going on.') {
  for (const j of link.jobs.values()) j.stop(why);
}

async function listen(mine) {
  let missed = 0;
  while (mine === turn) {
    let res = null;
    try { res = await postJSON('/api/ai/next', { turn: mine, game: link.game() }); missed = 0; } catch { missed++; }
    if (mine !== turn) return;
    if (res && !res.ok) { turn = 0; link.on = false; stopJobs('The editor was opened in another page.'); link.programs.clear(); tell('state'); tell('moved'); return; }      // (the editor was opened in another page)
    if (!res) { if (missed > 20) { turn = 0; link.on = false; stopJobs('The editor lost its server.'); link.programs.clear(); tell('state'); tell('dead'); return; } await new Promise(done => setTimeout(done, 500 * missed)); continue; }
    if (res.game !== undefined && res.game !== null) tell('game', res.game);
    for (const m of res.todo) take(m);
  }
}

function take(m) {
  if (m.type === 'hello') { link.programs.set(m.session, m.client); if (m.again) tell('again', m.session); tell('state'); gate?.(m.client, null)?.catch(() => {}); }
  else if (m.type === 'bye') { const who = link.programs.get(m.session); link.programs.delete(m.session); link.used.delete(m.session); tell('bye', m.session, who); for (const j of link.jobs.values()) if (j.session === m.session) j.stop('The program closed.'); tell('state'); }
  else if (m.type === 'late') link.jobs.get(m.id)?.late?.();                              // (the time this use of a tool had to wait for the user is over)
  else if (m.type === 'cancel') { const j = link.jobs.get(m.id); j?.stop('Cancelled.'); if (j && m.quit) tell('quit', j.session, j.tool); }
  else if (m.type === 'call') work(new Job(m));
}

// What was started, or its end a moment after the job is stopped: a part of the editor that waits for the user (a question of its own) does not hold the other programs
const GRACE = 5000;
async function untilStopped(going, job) {
  let timer = 0, leave = () => {};
  going.catch(() => { /* told by the race, or nobody waits for it any more */ });
  try { return await Promise.race([going, new Promise((_, no) => { leave = job.onStop(() => { timer = setTimeout(() => no(new AiError(job.stopped)), GRACE); }); })]); } finally { clearTimeout(timer); leave(); }
}

let line = Promise.resolve();                     // one thing at a time, in the order they came: each one sees what the one before did
async function work(job) {
  link.jobs.set(job.id, job);
  tell('job');
  let out;
  try {
    await gate?.(job.client, job);
    const go = async () => { job.check(); return tools[job.tool](job.args || {}, job); };
    if (tools[job.tool]?.apart) out = await go();                                                       // (it waits for the user: the others go on)
    else { const before = line; let free; line = new Promise(done => { free = done; }); try { await before; out = await untilStopped(go(), job); } finally { free(); } }
    out = typeof out === 'string' ? { text: out } : out;
    out = { content: [{ type: 'text', text: out.text }, ...(out.images || []).map(i => ({ type: 'image', data: i.data, mimeType: i.mimeType }))] };
  } catch (err) {
    if (!(err instanceof AiError)) console.error('AI', job.tool, err);
    out = { content: [{ type: 'text', text: err instanceof AiError ? err.message : 'The editor failed: ' + (err?.message || err) }], isError: true };
  }
  link.jobs.delete(job.id);
  link.used.set(job.session, performance.now());
  tell('job');
  if (link.on) await postJSON('/api/ai/answer', { id: job.id, result: out }).catch(() => { /* the server is closing */ });
}

// Waits for the next turn of the page without a timer (a page out of sight has its timers held back a second each)
const channel = new MessageChannel(), waiting = [];
channel.port1.onmessage = () => waiting.shift()?.();
export const breathe = () => new Promise(done => { waiting.push(done); channel.port2.postMessage(0); });

// For long work, called often: every few milliseconds the page gets its turn, so that the editor never stops for the user
let rested = 0;
export async function rest(job = null, ms = 10) {
  if (performance.now() - rested < ms) return;
  job?.check();
  await breathe();
  rested = performance.now();
}

// Runs test() until it is true, letting the page work meanwhile. The files it waits for come by requests, which are not held back
export async function until(test, job = null, ms = 40000) {
  const end = performance.now() + ms;
  while (!test()) {
    job?.check();
    if (performance.now() > end) return false;
    await fetch('/api/ping', { cache: 'no-store' }).then(r => r.text(), () => {});
  }
  return true;
}
