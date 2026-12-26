// SPDX-License-Identifier: MPL-2.0
// Inspector part of gates and doors: any object can become one (see editor/gates.js)
import { app, $, $$, esc, fmt, toast } from './common.js';
import { newGate, gateKeyValues, gateKeyText, setGateKey, setGateTrigger, readSpKey, spKeyName } from '../editor/gates.js';
import { t } from './i18n.js';

// Gate test sounds go through Web Audio: an <audio> loop leaves a gap and replays the attack at the start
// of the sample on every turn, which sounds like the sound stopping and starting again. Here the start plays
// once and only the steady part after it repeats, with no gap, like the looped sound of the game.
let ctx = null;
let sounds = []; // the playing sources of the gate test
const buffers = new Map(); // sound id -> Promise<AudioBuffer|null>

function loadBuffer(id) {
  if (!buffers.has(id)) {
    buffers.set(id, fetch(`/api/sound/${id}?v=2`)
      .then(r => (r.ok && !r.headers.get('X-Sound-Silent') ? r.arrayBuffer() : null))
      .then(data => (data ? ctx.decodeAudioData(data) : null))
      .catch(() => null));
    if (buffers.size > 12) buffers.delete(buffers.keys().next().value);       // (a decoded sound is some MB)
  }
  return buffers.get(id);
}

// Loop points: from the end of the attack (the envelope settles to its steady level) to the last sound before
// the trailing silence, both moved to a rising zero crossing so the seam does not click
function loopPoints(buf) {
  const s = buf.getChannelData(0), sr = buf.sampleRate, step = Math.max(1, Math.round(sr * 0.05));
  const env = [];
  for (let i = 0; i < s.length; i += step) { let m = 0; for (let j = i; j < Math.min(i + step, s.length); j++) m = Math.max(m, Math.abs(s[j])); env.push(m); }
  const loud = env.filter(v => v > 0.01);
  if (loud.length < 6) return null;
  const steady = [...loud].sort((a, b) => a - b)[Math.floor(loud.length / 2)];
  let end = env.length - 1;
  while (end > 0 && env[end] < steady * 0.25) end--;
  let start = env.findIndex(v => v > steady * 0.25);
  while (start < end && env[start] > steady * 1.3) start++;
  start = Math.min(start + 1, Math.floor(end * 0.5));
  if (end - start < 4) return null;
  const zero = (i) => { for (let k = i; k < s.length - 1 && k < i + step; k++) if (s[k] <= 0 && s[k + 1] > 0) return k + 1; return i; };
  return [zero(start * step) / sr, zero(end * step) / sr];
}

// With nothing playing for a while the sound of the computer is let go of: open, it uses the CPU all the time
let quiet = 0;
function hush() { clearTimeout(quiet); quiet = setTimeout(() => { if (!sounds.length) ctx?.suspend().catch(() => {}); }, 3000); }

export function playSound(id, loop) {
  try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  clearTimeout(quiet);
  ctx.resume().catch(() => {});                           // (always: its state still says it is on while it is being let go of)
  const entry = { src: null, stopped: false };
  sounds.push(entry);
  loadBuffer(id).then(buf => {
    if (!buf || entry.stopped) { sounds = sounds.filter(e => e !== entry); hush(); return; }
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buf;
    gain.gain.value = 0.85;
    const pts = loop ? loopPoints(buf) : null;
    if (loop) {
      src.loop = true;
      if (pts) [src.loopStart, src.loopEnd] = pts;
    }
    src.connect(gain).connect(ctx.destination);
    src.onended = () => { sounds = sounds.filter(e => e !== entry); src.onended = null; src.disconnect(); gain.disconnect(); hush(); };
    src.start();
    entry.src = src;
  });
  return entry;
}

export function stopSound(entry) {
  if (!entry) return;
  entry.stopped = true;
  try { entry.src?.stop(); } catch {}
  sounds = sounds.filter(e => e !== entry);
  hush();
}
export function stopSounds() {
  for (const e of sounds) { e.stopped = true; try { e.src?.stop(); } catch {} }
  sounds = [];
}

// The name, in the lists of gates.js, of the key or mouse button that was pressed
const CODES = { Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', CapsLock: 'CapsLock', ShiftLeft: 'LShift', ControlLeft: 'LCtrl', AltLeft: 'LAlt', AltRight: 'AltGr', NumpadAdd: 'Num+' };
function keyName(e) {
  if (e.type === 'mousedown') return ['LMB', 'MMB', 'RMB'][e.button] || '';
  if (/^[a-z]$/i.test(e.key) && /^Key/.test(e.code)) return e.key.toUpperCase();               // the letter of the player's own keyboard
  return CODES[e.code] || (/^(Numpad|Digit)\d$/.test(e.code) ? e.code.replace('Numpad', 'Num').replace('Digit', '') : e.code);
}

// Waits for a key, or for a mouse button on the button itself; Esc or a click elsewhere gives up. done(event)
let giveUp = null;
function listenKey(btn, done) {
  giveUp?.();
  const label = btn.innerHTML;
  let late = 0;
  const end = () => {
    clearTimeout(late);
    for (const [type, f] of on) window.removeEventListener(type, f, true);
    btn.classList.remove('on');
    btn.innerHTML = label;
    giveUp = null;
  };
  const take = (e) => { end(); done(e); };
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const on = [
    ['keydown', (e) => {
      stop(e);
      if (e.repeat) return;
      if (e.code === 'Escape') return end();
      clearTimeout(late);
      if (e.code === 'ControlLeft') late = setTimeout(() => take(e), 60);                       // AltGr comes as Ctrl and then Alt
      else take(e);
    }],
    ['keyup', stop],
    ['mousedown', (e) => { if (!btn.contains(e.target)) return end(); stop(e); take(e); }],
    ['contextmenu', (e) => { if (btn.contains(e.target)) stop(e); }],
    ['blur', (e) => { if (e.target === window) end(); }],
  ];
  for (const [type, f] of on) window.addEventListener(type, f, true);
  btn.classList.add('on');
  btn.textContent = t('Pressione a tecla');
  btn.blur();
  giveUp = end;
}

// The fields of the key: its value on foot and in a vehicle, when they can be different, and what it is on the keyboard
function keyFields(g, sp) {
  const field = (label, side, v) => `<label>${label}<input inputmode="numeric" data-gate-value="${side}" value="${v}" spellcheck="false" autocomplete="off"></label>`;
  const v = gateKeyValues(g), both = !sp && g.trigger === 'key';
  const is = sp ? [t('Tecla: {0}', spKeyName(g.spKey))] : gateKeyText(g).map(([foot, keys, names]) => t(foot ? 'A pé: {0} ({1})' : 'No veículo: {0} ({1})', keys, names));
  return `
        <div class="pair ${both ? '' : 'one'}" style="margin-top:4px;">${both ? field('Valor a pé', 'foot', v.foot) + field('Valor no veículo', 'car', v.car) : field('Valor da tecla', '', sp ? g.spKey : v.foot || v.car)}</div>
        <button type="button" class="btn small block" data-gate-press title="Para um botão do mouse, clique com ele no próprio botão. Esc cancela." style="margin-top:6px;">Pressionar tecla</button>
        <div class="insp-note no-i18n" data-gate-is style="margin-top:6px;">${is.map(esc).join('<br>')}</div>
        <div class="insp-note" style="margin-top:4px;">Digite o valor ou pressione a tecla: o editor preenche o valor certo para o acionamento.</div>`;
}

export function gateSection(o) {
  const g = o.gate;
  const sp = app.project?.mode === 'sp';
  const blocked = o.attach ? '<div class="insp-note" style="color: var(--sodium);">Objetos acoplados não podem virar portão. Somente o objeto pai pode.</div>' : '';
  const when = [['key', 'Tecla, a pé ou no veículo'], ['foot', 'Tecla, só a pé'], ['vehicle', 'Tecla, só no veículo']];
  return `
    <div class="insp-section">
      <div class="insp-label">Portão ou porta</div>
      <label class="check" style="margin: 4px 0 8px;"><input type="checkbox" id="chkGate" ${g ? 'checked' : ''} ${o.attach ? 'disabled' : ''}> Transformar em portão ou porta</label>
      ${blocked || (g ? `
        <div class="insp-note">A posição atual do objeto é a fechada. Para ajustar a aberta com o gizmo, use Trocar, mova o objeto e troque de novo.</div>
        <button type="button" class="btn small block" data-gate-act="setopen" title="Copia a posição e a rotação atuais do objeto para a posição aberta" style="margin-top:6px;"><svg><use href="#i-pin"/></svg>Usar posição atual como aberto</button>
        <div class="pair" style="margin-top:6px;">
          <label>Aberto X<input type="number" step="0.1" data-gate="ox" value="${fmt(g.ox)}"></label>
          <label>Aberto Y<input type="number" step="0.1" data-gate="oy" value="${fmt(g.oy)}"></label>
          <label>Aberto Z<input type="number" step="0.1" data-gate="oz" value="${fmt(g.oz)}"></label>
        </div>
        <div class="pair" style="margin-top:4px;">
          <label>Aberto RX<input type="number" step="1" data-gate="orx" value="${fmt(g.orx)}"></label>
          <label>Aberto RY<input type="number" step="1" data-gate="ory" value="${fmt(g.ory)}"></label>
          <label>Aberto RZ<input type="number" step="1" data-gate="orz" value="${fmt(g.orz)}"></label>
        </div>
        <div class="pair one" style="margin-top:6px;">
          <label>Acionamento<select data-gate-trigger>${when.map(([v, text]) => `<option value="${v}" ${g.trigger === v ? 'selected' : ''}>${text}</option>`).join('')}</select></label>
        </div>
        ${keyFields(g, sp)}
        <div class="pair" style="margin-top:4px;">
          <label>Movimento (ms)<input type="number" step="100" min="100" data-gate="time" value="${g.time}"></label>
          <label>Fecha após (ms)<input type="number" step="500" min="0" data-gate="closeDelay" value="${g.closeDelay}"></label>
          <label>Alcance (m)<input type="number" step="1" min="1" max="100" data-gate="range" value="${fmt(g.range)}"></label>
        </div>
        <label class="check" style="margin-top:6px;"><input type="checkbox" id="chkGateSound" ${g.sound ? 'checked' : ''}> Som ao abrir e fechar</label>
        <div class="mini-actions" style="margin-top:8px;">
          <button type="button" class="btn primary small" data-gate-act="test" title="Abre, espera o tempo de fechar e fecha"><svg><use href="#i-play"/></svg>Testar</button>
          <button type="button" class="btn small" data-gate-act="stop" title="Parar o teste e voltar à posição fechada"><svg><use href="#i-stop"/></svg>Parar</button>
          <button type="button" class="btn small" data-gate-act="swap" title="Troca a posição fechada pela aberta"><svg><use href="#i-restore"/></svg>Trocar</button>
        </div>
      ` : '<div class="insp-note">Abre com uma tecla, só quando está fechado, e fecha sozinho depois do tempo escolhido.</div>')}
    </div>`;
}

export function bindGate(uid, rerender) {
  const project = app.project;
  const chk = $('#chkGate');
  if (!chk) return;
  chk.onchange = () => {
    project.updateItems('Alterar portão', [uid], (o) => {
      if (chk.checked && !o.attach) { o.gate = newGate(o); o.move = null; } else o.gate = null;
    });
    app.editor.stopMoveObject(uid);
    rerender();
  };
  $$('#inspector [data-gate]').forEach(inp => inp.addEventListener('change', () => {
    const v = parseFloat(inp.value);
    if (!Number.isFinite(v)) return;
    project.updateItems('Editar portão', [uid], (o) => { if (o.gate) o.gate[inp.dataset.gate] = v; });
  }));
  // A value that was typed or a key that was pressed. why: what is wrong with it, for the message
  const sp = project?.mode === 'sp';
  const change = (what, shown) => {
    const was = project.find(uid)?.gate;
    if (!was) return;
    const next = { ...was }, why = sp ? (what.value ? null : 'unknown') : setGateKey(next, what);
    if (why) toast(why === 'unknown' ? t(sp ? 'Essa tecla não é reconhecida: {0}' : 'O SA-MP não reconhece essa tecla: {0}', shown) : t(why === 'foot' ? 'Essa tecla só funciona a pé: {0}' : 'Essa tecla só funciona no veículo: {0}', shown), 'warn');
    else project.updateItems('Editar portão', [uid], (o) => { if (o.gate) { if (sp) o.gate.spKey = what.value; else setGateKey(o.gate, what); } });
    rerender();
  };
  $('#inspector [data-gate-trigger]')?.addEventListener('change', (e) => {
    project.updateItems('Editar portão', [uid], (o) => { if (o.gate) { if (sp) o.gate.trigger = e.target.value; else setGateTrigger(o.gate, e.target.value); } });
    rerender();
  });
  $$('#inspector [data-gate-value]').forEach(inp => inp.addEventListener('change', () => {
    const text = inp.value.trim();
    change(sp ? { value: readSpKey(text) } : { value: text.toUpperCase(), side: inp.dataset.gateValue || undefined }, text || '-');
  }));
  const press = $('#inspector [data-gate-press]');
  if (press) press.onclick = () => listenKey(press, (e) => {
    const name = keyName(e);
    change(sp ? { value: e.type === 'mousedown' ? [1, 4, 2][e.button] : e.keyCode } : { name }, name || '-');
  });
  const snd = $('#chkGateSound');
  if (snd) snd.onchange = () => project.updateItems('Editar portão', [uid], (o) => { if (o.gate) o.gate.sound = snd.checked; });
  $$('#inspector [data-gate-act]').forEach(btn => btn.onclick = () => {
    const act = btn.dataset.gateAct;
    if (act === 'test') {
      stopSounds();
      const withSound = !!project.find(uid)?.gate?.sound;
      app.editor.testGate(uid, withSound ? {
        moveStart: () => { stopSounds(); playSound(1153, true); },
        moveEnd: () => { stopSounds(); playSound(1154, false); },
      } : {});
      toast('Testando o portão');
    } else if (act === 'stop') {
      stopSounds();
      app.editor.resetMoveObject(uid);
    } else if (act === 'setopen') {
      project.updateItems('Definir posição aberta do portão', [uid], (o) => {
        const g = o.gate;
        if (!g) return;
        Object.assign(g, { ox: o.x, oy: o.y, oz: o.z, orx: o.rx || 0, ory: o.ry || 0, orz: o.rz || 0 });
      });
      toast('Coordenadas atuais copiadas para a posição aberta');
      rerender();
    } else if (act === 'swap') {
      stopSounds();
      app.editor.stopMoveObject(uid);
      project.updateItems('Trocar posição do portão', [uid], (o) => {
        const g = o.gate;
        if (!g) return;
        [o.x, g.ox] = [g.ox, o.x]; [o.y, g.oy] = [g.oy, o.y]; [o.z, g.oz] = [g.oz, o.z];
        [o.rx, g.orx] = [g.orx, o.rx]; [o.ry, g.ory] = [g.ory, o.ry]; [o.rz, g.orz] = [g.orz, o.rz];
      });
      rerender();
    }
  });
}
