// SPDX-License-Identifier: MPL-2.0
// The shading of a model of the user: the light of the sky and the shadows its faces cast on each other (corners and eaves darker),
// painted in the colors of its vertices as the game's buildings carry them (formats/shade.js works it out, formats/dffLight.js writes
// it). The window of the own models has it for each model and the room builder for the models it makes; the work runs in a worker
// (formats/shade.worker.js), with its progress and a way to stop it. The DFF of before stays with the model, to go back to it and to
// shade it again with other options.
import { esc, toast } from './common.js';
import { t, uiLocale } from './i18n.js';
import { numStep, bindNumSteps } from './numStep.js';
import { addMapBar } from './mapBars.js';
import { SHADE_DEFAULT, shadeOptions } from '../formats/shade.js';

const BIG = 0.2;                 // the share of the surface in big faces from which cutting them is offered

const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
// A number with one decimal place, in the decimal separator of the language of the interface (0,3 in Portuguese)
export const one = (v) => (+v || 0).toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const kb = (n) => (n >= 1024 * 1024 ? `${one(n / 1024 / 1024)}\u00a0MB` : `${Math.max(1, Math.round(n / 1024))}\u00a0KB`);   // (the unit stays with its number)

// One job in a worker of its own: { promise (of the worker's answer), cancel (the promise ends with the error 'cancel') }
function job(message, onProgress = null) {
  const w = new Worker(new URL('../formats/shade.worker.js', import.meta.url), { type: 'module' });
  let open = true, finish = null;
  const promise = new Promise((resolve, reject) => {
    finish = (err, v) => { if (!open) return; open = false; w.terminate(); if (err) reject(err); else resolve(v); };
    w.onmessage = (ev) => {
      const d = ev.data;
      if ('progress' in d) onProgress?.(d.progress);
      else if (d.ok) finish(null, d);
      else finish(new Error(d.error || 'erro'));
    };
    w.onerror = (e) => { e.preventDefault?.(); finish(new Error(e.message || 'worker')); };
  });
  const buf = bytesOf(message.dff).slice().buffer;          // (the caller keeps its bytes)
  w.postMessage({ ...message, dff: buf }, [buf]);
  return { promise, cancel: () => finish(new Error('cancel')) };
}

// The options a mode writes: the windows and the lights of the night are of the Singleplayer
export const shadeFor = (options, sp) => ({ ...(shadeOptions(options) || { ...SHADE_DEFAULT }), ...(sp ? {} : { night: false }) });

// Shades a DFF (bytes), for the window of the models, the room builder and the terrain. split: cut the big faces first. Returns
// { promise (of { dff: Uint8Array, verts: [before, after], ms }), cancel }
export function shadeDff(dff, options, { split = false, onProgress = null } = {}) {
  const j = job({ dff, options: shadeOptions(options) || { ...SHADE_DEFAULT }, split: !!split }, onProgress);
  return { promise: j.promise.then(d => ({ dff: new Uint8Array(d.dff), verts: d.verts, ms: d.ms })), cancel: j.cancel };
}

// What a DFF is for the shading: null (it cannot be shaded) or { big, verts, size, cut } (formats/shade.worker.js)
export const measureDff = (dff) => job({ dff, measure: true }).promise.then(d => d.info);

// ------------------------------------------------------------------------------------------------ the before and after on the map

let jobNow = null;                       // the shading being worked out
export const cancelShade = () => jobNow?.cancel();          // (another project was opened)
let bar = null, barOf = null;
// Shows on the map a DFF in place of the model's file, before or after, with what can be done: { name, before, after, show(bytes or
// null: the model's own file again), apply (null: nothing to apply) }
export function compareOnMap({ name, before, after, show, apply = null }) {
  closeCompare();
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'ms-mapbar'; bar.setAttribute('translate', 'no'); bar.setAttribute('role', 'status');
  }
  barOf = { show };
  bar.innerHTML = `<b>${esc(t('Sombra do modelo {0}', name))}</b>
    <span class="ms-ab"><button type="button" class="btn small" data-ms="before">${esc(t('Antes'))}</button><button type="button" class="btn small active" data-ms="after">${esc(t('Depois'))}</button></span>
    ${apply ? `<button type="button" class="btn small primary" data-ms="apply">${esc(t('Sombrear assim'))}</button>` : ''}
    <button type="button" class="btn small" data-ms="close">${esc(t('Fechar'))}</button>`;
  bar.hidden = false;
  const pick = (which) => {
    for (const b of bar.querySelectorAll('[data-ms="before"], [data-ms="after"]')) b.classList.toggle('active', b.dataset.ms === which);
    show(which === 'before' ? before : after);
  };
  bar.onclick = async (e) => {
    const what = e.target.closest('[data-ms]')?.dataset.ms;
    if (what === 'before' || what === 'after') pick(what);
    else if (what === 'close') closeCompare();
    else if (what === 'apply') { const go = apply; closeCompare(); await go(); }
  };
  pick('after');
}

export function closeCompare() {
  if (bar) { bar.hidden = true; bar.onclick = null; }
  const was = barOf;
  barOf = null;
  was?.show(null);
}

// ------------------------------------------------------------------------------------------------ the options

// The fields of the options. o: the options; sp: the mode; split: { cut, size } to offer cutting the big faces (null: nothing to cut)
function optionsHtml(o, sp, split) {
  const n = (attr, min, max, step, v) => numStep(`<input type="number" min="${min}" max="${max}" step="${step}" ${attr} value="${v}">`);
  return `<div class="cm-hours ms-fields">
      <label>${esc(t('Força da sombra (%)'))}${n('data-ms-strength', 0, 100, 5, o.strength)}</label>
      <label class="field">${esc(t('Luz do dia'))}<select data-ms-sun><option value="1"${o.sun ? ' selected' : ''}>${esc(t('Sol e céu'))}</option><option value="0"${o.sun ? '' : ' selected'}>${esc(t('Só a luz do céu, sem sol fixo'))}</option></select></label>
      <label data-ms-sunbox${o.sun ? '' : ' hidden'}>${esc(t('Direção do sol (graus, 0 = norte com o objeto sem girar)'))}${n('data-ms-az', 0, 359, 15, o.az)}</label>
      <label data-ms-sunbox${o.sun ? '' : ' hidden'}>${esc(t('Altura do sol (graus)'))}${n('data-ms-el', 5, 90, 5, o.el)}</label></div>
    <div class="cm-checks">${sp ? `<label class="check"><input type="checkbox" data-ms-night${o.night ? ' checked' : ''}><span>${esc(t('Janelas e luzes acesas à noite'))}<small>${esc(t('Quando o modelo tem luzes, elas e as janelas ficam mais claras à noite'))}</small></span></label>` : ''}
      ${split ? `<label class="check"><input type="checkbox" data-ms-split${o.split ? ' checked' : ''}><span>${esc(t('Dividir as faces grandes'))}<small>${esc(t('Faces grandes com poucos vértices ficam com a sombra só nos cantos. O arquivo passa de {0} para {1}.', kb(split.from), kb(split.to)))}</small></span></label>` : ''}</div>`;
}

function readOptions(box, sp) {
  const q = (s) => box.querySelector(s), num = (s, d) => { const v = parseFloat(String(q(s)?.value ?? '').replace(',', '.')); return Number.isFinite(v) ? v : d; };
  return {
    ...shadeFor({ strength: num('[data-ms-strength]', SHADE_DEFAULT.strength), sun: q('[data-ms-sun]').value === '1', az: num('[data-ms-az]', SHADE_DEFAULT.az),
      el: num('[data-ms-el]', SHADE_DEFAULT.el), night: sp ? !!q('[data-ms-night]')?.checked : false }, sp),
    split: !!q('[data-ms-split]')?.checked,
  };
}

const same = (a, b) => !!a && !!b && ['strength', 'sun', 'az', 'el', 'night', 'split'].every(k => (k === 'az' || k === 'el') && !a.sun && !b.sun ? true : a[k] === b[k]);

// The part "Luz e sombra" of a model in the window of the own models. ctx: {
//   sp, name, shade (the options it was shaded with, or null), current() and original() (promises of the bytes of its DFF and of the
//   DFF of before, null when it has none), users() (how many objects of the map use it), focus() (frames them on the map),
//   preview(bytes or null) (shows a DFF on the map in place of its file), save({ dff, original, shade }) (writes the shading: shade
//   null goes back to the DFF of before) }
export function shadeSection(ctx) {
  const box = document.createElement('div');
  box.className = 'cm-options ms-box'; box.setAttribute('translate', 'no');
  const shaded = !!ctx.shade, start = { ...SHADE_DEFAULT, ...(ctx.shade || {}), split: !!ctx.shade?.split };
  box.innerHTML = `<h4 class="cm-sec">${esc(t('Luz e sombra'))}</h4>
    <div class="cm-checks"><label class="check"><input type="checkbox" data-ms-on${shaded ? ' checked' : ''}><span>${esc(t('Sombrear o modelo'))}<small>${esc(t('Pinta nos vértices a luz do céu e as sombras entre as faces (cantos e beirais mais escuros), como nos prédios do jogo. O arquivo de antes fica guardado.'))}</small></span></label></div>
    <div class="ms-body"${shaded ? '' : ' hidden'}><p class="insp-note" data-ms-note>${esc(t('Lendo o modelo'))}</p><div data-ms-opts></div>
      <div class="ms-acts"><button type="button" class="btn small" data-ms-compare>${esc(t('Comparar no mapa'))}</button>
        <button type="button" class="btn small primary" data-ms-go>${esc(shaded ? t('Sombrear de novo') : t('Sombrear'))}</button></div>
      <div class="ms-run" hidden><progress max="1" value="0"></progress><span data-ms-pct></span><button type="button" class="btn small" data-ms-cancel>${esc(t('Cancelar'))}</button></div>
      <p class="insp-note" data-ms-done hidden></p></div>`;
  const q = (s) => box.querySelector(s);
  let info = null, running = null, ready = false;
  const source = () => (shaded ? ctx.original() : ctx.current());
  // what the model is for the shading: whether it can be shaded and whether it has big faces to cut
  source().then(b => (b ? measureDff(b) : null)).then((i) => {
    info = i;
    if (!i) { q('[data-ms-note]').textContent = t('Este modelo não pode ser sombreado: o arquivo tem mais de um modelo ou não é de PC.'); q('.ms-acts').hidden = true; return; }
    const split = i.cut && (i.big >= BIG || start.split) ? { from: i.size, to: i.cut.size } : null;
    q('[data-ms-note]').textContent = t('Vértices do modelo: {0}', i.verts);
    // (a shaded model counts the vertices of the file it has now: its faces may have been cut)
    if (shaded) ctx.current().then(b => (b ? measureDff(b) : null)).then((c) => { if (c) q('[data-ms-note]').textContent = t('Vértices do modelo: {0}', c.verts); }).catch(() => {});
    // (a model not shaded yet comes with its big faces to be cut: without that its light is only at the corners)
    q('[data-ms-opts]').innerHTML = optionsHtml(shaded ? start : { ...start, split: !!split }, ctx.sp, split);
    bindNumSteps(q('[data-ms-opts]'));
    ready = true;
  }).catch(() => { q('[data-ms-note]').textContent = t('Os arquivos deste modelo não foram encontrados'); q('.ms-acts').hidden = true; });

  const busy = (on) => {
    q('.ms-run').hidden = !on; q('.ms-acts').hidden = on; q('[data-ms-on]').disabled = on;
    if (on) { q('progress').value = 0; q('[data-ms-pct]').textContent = t('Calculando a luz: {0}%', 0); }
  };
  // works out the shading of the DFF of before with the options of the fields
  const work = async () => {
    const o = readOptions(q('[data-ms-opts]'), ctx.sp);
    let off = false;
    running = jobNow = { cancel() { off = true; } };                       // (from the click on: a second one starts nothing)
    busy(true);
    const src = await source().catch(() => null);
    if (off || !src) { running = jobNow = null; busy(false); throw new Error(off ? 'cancel' : 'files'); }
    running = jobNow = shadeDff(src, o, { split: o.split, onProgress: (p) => { q('progress').value = p; q('[data-ms-pct]').textContent = t('Calculando a luz: {0}%', Math.round(p * 100)); } });
    try {
      const r = await running.promise;
      return { ...r, src, options: o };
    } finally { running = jobNow = null; busy(false); }
  };
  const done = (r) => {
    const p = q('[data-ms-done]');
    p.hidden = false;
    p.textContent = t('Calculado em {0} s: {1} vértices, {2}.', one(r.ms / 1000), r.verts[1], kb(r.dff.length));
  };
  const save = async (r) => {
    closeCompare();                                                        // (it shows a shading of before)
    await ctx.save({ dff: r.dff, original: shaded ? null : r.src, shade: r.options });
    toast(t('Modelo "{0}" sombreado em {1} s: {2} vértices, {3}.', ctx.name, one(r.ms / 1000), r.verts[1], kb(r.dff.length)), 'success', 6000);
  };
  const fail = (err) => { if (err?.message !== 'cancel') toast(t('Não deu certo: {0}', err?.message || err), 'error', 6000); };

  box.addEventListener('change', (e) => {
    const c = e.target;
    if (c.matches('[data-ms-on]')) {
      if (c.checked) { q('.ms-body').hidden = false; return; }
      if (!shaded) { q('.ms-body').hidden = true; return; }
      // back to the DFF of before (one step of the undo of the window)
      ctx.original().then((orig) => {
        if (!orig) throw new Error('files');
        closeCompare();
        return ctx.save({ dff: orig, original: null, shade: null }).then(() => toast(t('O modelo voltou ao original: {0}', ctx.name), 'success'));
      }).catch((err) => { c.checked = true; fail(err); });
    } else if (c.matches('[data-ms-sun]')) {
      for (const el of box.querySelectorAll('[data-ms-sunbox]')) el.hidden = c.value !== '1';
    }
  });
  box.addEventListener('click', async (e) => {
    if (e.target.closest('[data-ms-cancel]')) { running?.cancel(); return; }
    const compare = e.target.closest('[data-ms-compare]'), go = e.target.closest('[data-ms-go]');
    if ((!compare && !go) || !ready || running) return;
    try {
      if (go) { await save(await work()); return; }
      if (!ctx.users()) { toast(t('Nenhum objeto do mapa usa este modelo: ponha um no mapa para comparar.'), 'warn', 6000); return; }
      // a model shaded with these very options: its file against the one of before; otherwise the shading of now, worked out first
      const o = readOptions(q('[data-ms-opts]'), ctx.sp);
      const r = shaded && same(o, start) ? { dff: await ctx.current(), src: await ctx.original(), options: o, kept: true } : await work();
      if (!r.kept) done(r);
      ctx.focus();
      compareOnMap({ name: ctx.name, before: r.src, after: r.dff, show: ctx.preview, apply: r.kept ? null : () => save(r).catch(fail) });
    } catch (err) { fail(err); }
  });
  return box;
}
