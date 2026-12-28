// SPDX-License-Identifier: MPL-2.0
// The report of the test of the AI in the GTA, for the user: in the panel of the AI, while the test goes on and after it, with what passed, what failed and was
// corrected, what still fails and what could not be tested, each with its place on the map and its pictures; and the notice over the map when the test ends. What
// is in it is kept by js/ai/gameReport.js. Nothing of it goes to a file unless the user saves it.
import * as THREE from 'three';
import { app, esc } from './common.js';
import { t, uiLocale } from './i18n.js';
import { addMapBar } from './mapBars.js';
import { gameTest } from './gameTest.js';
import { countsOf, onReport, placeOf, reports, stateOf } from '../ai/gameReport.js';

const WHY = {
  user: () => t('Você encerrou o teste.'), taken: () => t('Você assumiu o jogo, e o teste acabou.'), time: () => t('O tempo do teste acabou.'), project: () => t('O teste acabou porque você abriu outro projeto.'),
  front: () => t('Um mod trouxe o jogo para a frente, e o teste foi encerrado.'), play: () => t('Você encerrou o teste para jogar.'), quiet: () => t('A IA parou de dar sinal, e o jogo foi fechado.'),
};
const EDITED = { old: () => t('Você mudou o mapa durante o teste, e ele seguiu com o mapa de antes.'), new: () => t('Você mudou o mapa durante o teste, e as mudanças entraram no jogo.') };
const GROUPS = [['failed', () => t('Falhou e continua')], ['fixed', () => t('Falhou e foi corrigido')], ['cant', () => t('Não deu para testar')], ['passed', () => t('Passou')]];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const lengthOf = (r) => clock(((r.ended || Date.now()) - r.began) / 1000);
const first = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) + (/[.!?…]$/.test(s) ? '' : '.') : '');
export const reportCount = (r) => { const n = countsOf(r); return [n.passed && t('Passou: {0}', n.passed), n.fixed && t('Corrigido: {0}', n.fixed), n.failed && t('Falhou: {0}', n.failed), n.cant && t('Sem teste: {0}', n.cant)].filter(Boolean).join(' · ') || t('Nada foi conferido.'); };

let changed = () => {}, open = () => {}, bar = null, gone = 0;           // gone: the report whose notice the user closed, or that they closed in the panel
const hidden = new WeakSet();                         // the reports the user closed
const last = () => { const r = reports.at(-1); return r && r.list.size && !hidden.has(r) ? r : null; };

function rowOf(r, e) {
  const x = e.tries.at(-1), bad = e.tries.filter(k => k.ok === false), was = bad.at(-1), state = stateOf(e), place = placeOf(e);
  const pics = state === 'fixed' ? [[was?.picture, t('Antes')], [x.picture, t('Depois')]] : [[x.picture, '']], shown = pics.filter(p => p[0] && state !== 'passed');
  return `<div class="ai-check" data-state="${state}"><div class="ai-title"><b>${esc(e.name)}</b>${e.at ? `<button type="button" class="btn small" data-b="rgo" data-id="${esc(e.id)}" title="${esc(place)}">${esc(t('Ir até lá'))}</button>` : ''}</div>
    ${was?.why && state === 'fixed' ? `<p>${esc(first(was.why))}</p>` : x.why ? `<p>${esc(first(x.why))}</p>` : ''}
    ${state === 'fixed' && x.change?.length ? `<p>${esc(t('Mudou na proposta: {0}', x.change.join(', ')))}</p>` : state === 'failed' && bad.length > 1 ? `<p>${esc(t('A IA tentou {0} vezes.', bad.length))}</p>` : ''}
    ${shown.length ? `<div class="ai-shots">${shown.map(([src, name]) => `<figure><img src="${src}" alt="${esc(name || e.name)}" data-b="rbig" tabindex="0">${name ? `<figcaption>${esc(name)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}</div>`;
}
// opened: the groups the user had open
export function reportHtml(opened = []) {
  const r = last();
  if (!r) return '';
  const on = gameTest()?.id === r.id, l = [...r.list.values()], n = countsOf(r), left = n.left + n.look, part = GROUPS.map(([k, name]) => {
    const mine = l.filter(e => stateOf(e) === k);
    if (!mine.length) return '';
    const id = 'report-' + k;
    return `<details class="ai-more" data-keep="${id}"${k !== 'passed' && !opened.includes(id + '!') ? ' open' : opened.includes(id) ? ' open' : ''}><summary>${esc(name())} (${mine.length})</summary><div class="ai-lines">${mine.map(e => rowOf(r, e)).join('')}</div></details>`;
  }).join('');
  return `<div class="ai-box ai-report"><div class="ai-title"><b>${esc(on ? t('Teste no jogo em andamento') : t('Relatório do teste no jogo'))}</b></div>
    <div class="bp-info">${esc(reportCount(r))}</div><p class="bp-note">${esc([t('Projeto "{0}"', r.name), t('Tempo: {0}', lengthOf(r)), r.openings && t('Vezes que o jogo abriu: {0}', r.openings), r.samp && `SA-MP ${r.samp}`, !on && WHY[r.why]?.()].filter(Boolean).join(' · '))}</p>${r.edited ? `<p class="bp-note">${esc(EDITED[r.edited]())}</p>` : ''}
    ${part}${left ? `<p class="bp-note">${esc(on ? t('Falta conferir: {0}', left) : t('Não chegou a ser conferido: {0}', left))}</p>` : ''}
    ${on ? '' : `<div class="bp-actions"><button type="button" class="btn small" data-b="rsave">${esc(t('Salvar relatório'))}</button><button type="button" class="btn small" data-b="rclose">${esc(t('Fechar'))}</button></div>`}</div>`;
}

// ---------------------------------------------------------------------------  what its buttons do
function go(id) {
  const e = last()?.list.get(id);
  if (!e?.at) return;
  const p = app.project, here = e.uids.filter(u => p.find(u) && p.kindOf(u) !== 'removed');
  if (here.length && here.length < 60) app.editor.select(here); else app.editor.select([]);
  const at = new THREE.Vector3(...e.at), r = here.length > 1 ? 8 : 3;
  if (here.length === 1) app.editor.focusSelection(); else app.editor.focusBox(new THREE.Box3(at.clone().subScalar(r), at.clone().addScalar(r)));
}
function save() {
  const r = last();
  if (!r) return;
  const when = new Date(r.began).toLocaleString(uiLocale()), title = t('Relatório do teste no jogo'), rows = (k) => [...r.list.values()].filter(e => stateOf(e) === k).map(e => {
    const x = e.tries.at(-1), was = e.tries.filter(q => q.ok === false).at(-1), why = k === 'fixed' ? was?.why : x.why, pics = k === 'passed' ? [] : k === 'fixed' ? [[was?.picture, t('Antes')], [x.picture, t('Depois')]] : [[x.picture, '']];
    return `<li><b>${esc(e.name)}</b>${e.at ? ` <small>${esc(e.at.map(v => Math.round(v * 10) / 10).join(', '))}</small>` : ''}${why ? `<br>${esc(first(why))}` : ''}${k === 'fixed' && x.change?.length ? `<br>${esc(t('Mudou na proposta: {0}', x.change.join(', ')))}` : ''}${pics.filter(p => p[0]).map(([src, name]) => `<figure><img src="${src}" alt=""><figcaption>${esc(name)}</figcaption></figure>`).join('')}</li>`;
  }).join('');
  const html = `<!DOCTYPE html><html lang="${esc(uiLocale())}"><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 16px;color:#1b1f26}h1{font-size:22px}h2{font-size:17px;margin-top:28px}li{margin:10px 0}small{color:#667}figure{display:inline-block;margin:8px 8px 0 0}img{max-width:400px;border-radius:6px;display:block}figcaption{color:#667;font-size:13px}</style>
<h1>${esc(title)}</h1><p>${esc(r.name)} · ${esc(when)}<br>${esc(reportCount(r))}<br>${esc(t('Tempo: {0}', lengthOf(r)))}${r.openings ? ' · ' + esc(t('Vezes que o jogo abriu: {0}', r.openings)) : ''}${r.samp ? ` · SA-MP ${esc(r.samp)}` : ''}${r.edited ? '<br>' + esc(EDITED[r.edited]()) : ''}</p>${GROUPS.map(([k, name]) => { const l = rows(k); return l ? `<h2>${esc(name())}</h2><ul>${l}</ul>` : ''; }).join('')}</html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = `${t('Relatório do teste')} - ${r.name.replace(/[\\/:*?<>|\u0022]+/g, '_').trim() || 'SA Map Studio'}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const reportButtons = {
  rgo: (el) => go(el.dataset.id), rsave: save, rclose: () => { hidden.add(reports.at(-1)); notice(); changed(); }, rbig: (el) => el.classList.toggle('big'),
};

// ---------------------------------------------------------------------------  the notice at the end
function notice() {
  const r = last(), show = r && r.ended && gone !== r.id && r.why !== 'project' && [...r.list.values()].some(e => e.tries.length);
  if (!show) { if (bar) bar.hidden = true; return; }
  if (!bar) {
    bar = addMapBar(document.createElement('div'));
    bar.className = 'gm-mapbar'; bar.id = 'gameReportBar'; bar.translate = false;
    bar.setAttribute('role', 'status');
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-report]')?.dataset.report; if (!b) return; gone = last()?.id; notice(); if (b !== 'no') open(b); });
  }
  const fixes = hasFixes(), button = (act, label, cls = '') => `<button type="button" class="btn small${cls}" data-report="${act}">${esc(label)}</button>`;
  bar.innerHTML = `<svg><use href="#i-ai"/></svg><span>${esc(t('O teste da IA no jogo terminou.'))} ${esc(reportCount(r))}</span><span class="live-acts">${button('see', t('Ver relatório'), ' primary')}${fixes ? button('fixes', t('Ver correções')) : ''}<button type="button" class="btn icon small" data-report="no" title="${esc(t('Fechar'))}" aria-label="${esc(t('Fechar'))}"><svg><use href="#i-x"/></svg></button></span>`;
  bar.hidden = false;
}
let hasFixes = () => false;
// given: { changed: draws the panel again, open('see' | 'fixes'): shows the report or the corrections there, fixes: is there a proposal to look at? }
export function setupReport(given) {
  ({ changed, open } = given); hasFixes = given.fixes;
  onReport(() => { notice(); changed(); });
}
export const drawNotice = () => { if (bar && !bar.hidden) notice(); };
export const seenReport = () => { const r = last(); if (r?.ended && gone !== r.id) { gone = r.id; notice(); } };
