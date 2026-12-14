// SPDX-License-Identifier: MPL-2.0
// Code editor of the export window, built around its textarea: syntax colors (Pawn, XML of the .map, SQL of the .db), line
// numbers, find and replace, marks of the compiler on the lines and the lines that make an item of the map (a click on their
// number selects the item). Only the lines in view are drawn, so a map with thousands of lines stays fast.
import { t } from './i18n.js';

const KEYWORDS = new Set(('new const static stock public forward native enum if else for while do switch case default return break continue goto ' +
  'sizeof|tagof|state|defined|operator|char|true|false').split(/[ |]/));
const SQL_WORDS = /^(CREATE|TABLE|INSERT|INTO|VALUES|INTEGER|REAL|TEXT|NULL)$/i;
const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Pieces of one line: [text, class]. state.block: inside a /* */ comment that goes on from the line before
function pawnLine(line, state) {
  const out = [];
  let i = 0;
  const push = (s, c) => { if (s) out.push([s, c]); };
  if (state.block) {
    const e = line.indexOf('*/');
    if (e < 0) return [[line, 'c']];
    push(line.slice(0, e + 2), 'c'); i = e + 2; state.block = false;
  }
  if (/^\s*#/.test(line.slice(i))) {
    const cm = line.indexOf('//', i);
    push(line.slice(i, cm < 0 ? line.length : cm), 'p');
    if (cm >= 0) push(line.slice(cm), 'c');
    return out;
  }
  const re = /(\/\/.*$)|(\/\*)|("(?:\\.|[^"\\])*"?)|('(?:\\.|[^'\\])*'?)|(0x[0-9a-f_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_@][\w@]*)|([^\w\s"'/]+|\/|\s+)/gi;
  re.lastIndex = i;
  let m;
  while ((m = re.exec(line))) {
    if (m[1]) push(m[1], 'c');
    else if (m[2]) {
      const e = line.indexOf('*/', re.lastIndex);
      if (e < 0) { push(line.slice(m.index), 'c'); state.block = true; break; }
      push(line.slice(m.index, e + 2), 'c'); re.lastIndex = e + 2;
    } else if (m[3] || m[4]) push(m[0], 's');
    else if (m[5]) push(m[5], /[\w@]/.test(line[m.index - 1] || '') ? '' : 'n');
    else if (m[6]) {
      const rest = line.slice(re.lastIndex);
      push(m[6], KEYWORDS.has(m[6]) ? 'k' : /^\s*:(?!:)/.test(rest) ? 't' : /^\s*\(/.test(rest) ? 'f' : '');
    } else push(m[0], '');
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}
function xmlLine(line) {
  const out = [];
  const re = /(<!--.*?(?:-->|$))|(<\/?[\w:-]+|\/?>)|([\w:-]+)(?==)|("[^"]*"?)|([^<>"=\w]+|[\w:-]+|=)/g;
  let m;
  while ((m = re.exec(line))) {
    out.push([m[0], m[1] ? 'c' : m[2] ? 'k' : m[3] ? 't' : m[4] ? 's' : '']);
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}
function sqlLine(line) {
  if (/^\s*--/.test(line)) return [[line, 'c']];
  const out = [];
  const re = /(X'[0-9A-F]*')|('(?:''|[^'])*'?)|(`[^`]*`)|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([A-Za-z_]\w*)|([^\w'`-]+|-)/gi;
  let m;
  while ((m = re.exec(line))) {
    out.push([m[0], m[1] ? 'n' : m[2] ? 's' : m[3] ? 't' : m[4] ? 'n' : m[5] && SQL_WORDS.test(m[5]) ? 'k' : '']);
    if (re.lastIndex === m.index) re.lastIndex++;
  }
  return out;
}

export function codeEditor(ta, { onLink } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'ce';
  wrap.innerHTML = `<div class="ce-gutter" translate="no" aria-hidden="true"><div class="ce-gutter-in"></div></div>
    <div class="ce-main"><div class="ce-hl" translate="no" aria-hidden="true"><div class="ce-hl-in"><div class="ce-marks"></div><div class="ce-lines"></div></div></div></div>
    <div class="ce-ruler" title="Resultados da busca e erros: clique para ir até lá"><div class="ce-ruler-in"></div></div>
    <button type="button" class="btn tiny ce-find-open" title="Localizar e substituir (Ctrl+F, Ctrl+H)"><svg><use href="#i-search"/></svg>Localizar</button>
    <div class="ce-find" hidden>
      <div class="ce-find-row"><input type="text" class="ce-q" placeholder="Localizar" spellcheck="false">
        <button type="button" class="btn tiny ghost ce-case" title="Diferenciar maiúsculas e minúsculas" aria-pressed="false">Aa</button>
        <button type="button" class="btn tiny ghost ce-re" title="Expressão regular" aria-pressed="false">.*</button>
        <span class="ce-count"></span>
        <button type="button" class="btn tiny ghost ce-prev" title="Anterior (Shift+Enter)">&#8593;</button>
        <button type="button" class="btn tiny ghost ce-next" title="Próximo (Enter)">&#8595;</button>
        <button type="button" class="btn tiny ghost ce-close" title="Fechar (Esc)">&#215;</button></div>
      <div class="ce-find-row ce-rep-row"><input type="text" class="ce-r" placeholder="Substituir por" spellcheck="false">
        <button type="button" class="btn tiny ghost ce-rep1">Substituir</button>
        <button type="button" class="btn tiny ghost ce-repall">Substituir tudo</button></div>
    </div>`;
  ta.parentNode.insertBefore(wrap, ta);
  const main = wrap.querySelector('.ce-main');
  main.appendChild(ta);
  ta.setAttribute('wrap', 'off');
  const q = (s) => wrap.querySelector(s);
  const gutterIn = q('.ce-gutter-in'), hlIn = q('.ce-hl-in'), linesEl = q('.ce-lines'), marksEl = q('.ce-marks');
  const find = q('.ce-find'), qIn = q('.ce-q'), rIn = q('.ce-r'), ruler = q('.ce-ruler'), rulerIn = q('.ce-ruler-in'), findOpen = q('.ce-find-open');

  let lang = 'pawn', text = '', starts = [0], states = [], lh = 18, padY = 6;
  let markers = new Map(), links = new Map(), active = new Set();
  let matches = [], cur = -1, caseOn = false, reOn = false, hitLines = new Set(), revealCur = false;

  const measure = () => {
    const cs = getComputedStyle(ta);
    lh = parseFloat(cs.lineHeight) || 18;
    padY = parseFloat(cs.paddingTop) || 0;
  };
  // Where each line starts, and whether it starts inside a block comment
  const analyze = () => {
    text = ta.value;
    starts = [0];
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    states = [];
    if (lang === 'pawn') {
      const st = { block: false };
      for (let k = 0; k < starts.length; k++) { states.push(st.block); pawnLine(lineText(k), st); }
    }
    gutterIn.style.width = `${String(starts.length).length + 2.6}ch`;
  };
  const lineText = (k) => text.slice(starts[k], (starts[k + 1] ?? text.length + 1) - 1).replace(/\r$/, '');
  const lineOf = (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo; };
  const colOf = (k, idx) => { const s = text.slice(starts[k], idx); let c = 0; for (const ch of s) c = ch === '\t' ? c + 4 - (c % 4) : c + 1; return c; };
  const pieces = (k) => (lang === 'pawn' ? pawnLine(lineText(k), { block: states[k] }) : lang === 'xml' ? xmlLine(lineText(k)) : lang === 'sql' ? sqlLine(lineText(k)) : [[lineText(k), '']]);
  // The HTML of line k. The results of the search (hits: [start, end, current] inside the line) go inside the text itself,
  // so each one covers exactly the text it found, whatever the font, the zoom, the tabs and the letters of the line
  const lineHtml = (k, hits) => {
    const line = lineText(k);
    let ps = pieces(k);
    if (ps.map(p => p[0]).join('') !== line) ps = [[line, '']];
    const cuts = hits.flatMap(([s, e]) => [s, e]);
    let html = '', pos = 0, open = null;
    for (const [s, c] of ps) {
      const end = pos + s.length;
      const at = [pos, ...cuts.filter(x => x > pos && x < end).sort((a, b) => a - b), end];
      for (let i = 0; i + 1 < at.length; i++) {
        const a = at[i], b = at[i + 1];
        if (a === b) continue;
        const hit = hits.find(([hs, he]) => hs <= a && b <= he) || null;
        if (hit !== open) {
          if (open) html += '</span>';
          if (hit) html += `<span class="ce-hit${hit[2] ? ' ce-cur' : ''}">`;
          open = hit;
        }
        const str = escHtml(line.slice(a, b));
        html += c ? `<span class="ce-${c}">${str}</span>` : str;
      }
      pos = end;
    }
    if (open) html += '</span>';
    return html || ' ';
  };

  let queued = false;
  const render = () => {
    queued = false;
    const top = ta.scrollTop, height = ta.clientHeight || 400;
    const first = Math.max(0, Math.floor((top - padY) / lh) - 5), last = Math.min(starts.length - 1, Math.ceil((top + height) / lh) + 5);
    hlIn.style.transform = `translate(${-ta.scrollLeft}px, ${-top}px)`;
    gutterIn.style.transform = `translateY(${-top}px)`;
    // The matches of the search in view, by line (a match of a regular expression can take more than one line)
    const byLine = new Map();
    if (matches.length) {
      const vStart = starts[first], vEnd = starts[last + 1] ?? text.length + 1;
      let lo = 0, hi = matches.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (matches[mid][1] <= vStart) lo = mid + 1; else hi = mid; }
      for (let j = lo; j < matches.length && matches[j][0] < vEnd; j++) {
        const [s, e] = matches[j];
        for (let k = Math.max(first, lineOf(s)), k1 = Math.min(last, lineOf(Math.max(s, e - 1))); k <= k1; k++) {
          const a = Math.max(0, s - starts[k]), b = Math.min(lineText(k).length, e - starts[k]);
          if (b > a) { if (!byLine.has(k)) byLine.set(k, []); byLine.get(k).push([a, b, j === cur]); }
        }
      }
    }
    let html = '', gut = '', marks = '';
    for (let k = first; k <= last; k++) {
      const y = padY + k * lh;
      html += `<div class="ce-line" style="top:${y}px">${lineHtml(k, byLine.get(k) || [])}</div>`;
      const mk = markers.get(k + 1), ln = links.get(k + 1);
      const cls = ['ce-num', mk ? `ce-${mk.kind}` : '', ln ? 'ce-link' : '', active.has(k + 1) ? 'ce-on' : '', hitLines.has(k) ? 'ce-match' : ''].filter(Boolean).join(' ');
      const tip = [mk?.text, ln?.title].filter(Boolean).join('\n');
      gut += `<div class="${cls}" data-line="${k + 1}" style="top:${y}px"${tip ? ` title="${escHtml(tip).replace(/\x22/g, '&quot;')}"` : ''}>${k + 1}</div>`;
      if (active.has(k + 1)) marks += `<div class="ce-band" style="top:${y}px"></div>`;
      if (mk) marks += `<div class="ce-band ce-band-${mk.kind}" style="top:${y}px"></div>`;
    }
    linesEl.innerHTML = html;
    marksEl.innerHTML = marks;
    gutterIn.innerHTML = gut;
    hlIn.style.height = `${padY * 2 + starts.length * lh}px`;
    // Going to a result off the side of the view scrolls the code sideways to it
    if (revealCur) {
      revealCur = false;
      const el = linesEl.querySelector('.ce-cur');
      if (el) {
        const x = el.offsetLeft, w = el.offsetWidth, view = ta.clientWidth;
        // (only as far as needed: a result that fits in the first width of the view brings the code back to its start)
        const left = ta.scrollLeft;
        if (x < left + (left ? 24 : 0) || x + w > left + view - 24) ta.scrollLeft = x + w <= view - 24 ? 0 : Math.max(0, x + w + 48 - view);
      }
    }
    renderRuler();
  };
  // The strip beside the scroll bar: where the results of the search, the errors and warnings and the selected items are in the
  // whole code (one mark per line, at its height in the strip)
  // (marksVer counts the changes of the results, the marks and the selected lines: the same count of results in other lines
  // must draw the strip again)
  let rulerKey = '', marksVer = 0;
  const renderRuler = () => {
    const n = Math.max(1, starts.length), h = ruler.clientHeight || 1;
    const key = [marksVer, n, h, cur, ta.scrollTop, ta.clientHeight, ta.scrollHeight].join(',');
    if (key === rulerKey) return;
    rulerKey = key;
    // Same scale as the box of the view: a mark sits where its line is in the scroll of the code
    const at = (k) => Math.max(0, Math.min(h - 3, Math.round(((padY + (k + 0.5) * lh) / Math.max(1, ta.scrollHeight)) * h) - 1));
    let html = '';
    const view = Math.max(6, (ta.clientHeight / Math.max(1, ta.scrollHeight)) * h);
    html += `<div class="ce-ruler-view" style="top:${Math.round((ta.scrollTop / Math.max(1, ta.scrollHeight)) * h)}px;height:${Math.round(view)}px"></div>`;
    const seen = new Set();
    for (const k of hitLines) { const y = at(k); if (!seen.has(y)) { seen.add(y); html += `<div class="ce-rm ce-rm-hit" style="top:${y}px"></div>`; } }
    for (const line of active) html += `<div class="ce-rm ce-rm-on" style="top:${at(line - 1)}px"></div>`;
    for (const [line, m] of markers) html += `<div class="ce-rm ce-rm-${m.kind}" style="top:${at(line - 1)}px"></div>`;
    if (cur >= 0 && matches[cur]) html += `<div class="ce-rm ce-rm-cur" style="top:${at(lineOf(matches[cur][0]))}px"></div>`;
    rulerIn.innerHTML = html;
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(render); } };

  // ------------------------------------------------------------ find and replace
  const pattern = (global = true) => {
    const s = qIn.value;
    if (!s) return null;
    try { return new RegExp(reOn ? s : s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (global ? 'g' : '') + (caseOn ? '' : 'i') + 'm'); }
    catch { return undefined; }
  };
  const search = (keep = false) => {
    const re = pattern();
    qIn.classList.toggle('bad', re === undefined);
    matches = [];
    if (re) for (const m of text.matchAll(re)) { if (!m[0].length) continue; matches.push([m.index, m.index + m[0].length]); if (matches.length >= 20000) break; }
    hitLines = new Set(matches.map(m => lineOf(m[0])));
    marksVer++;
    if (!keep || cur >= matches.length) {
      const at = ta.selectionStart;
      cur = matches.length ? Math.max(0, matches.findIndex(m => m[0] >= at)) : -1;
    }
    q('.ce-count').textContent = !qIn.value ? '' : matches.length ? t('{0} de {1}', cur + 1, matches.length) : t('Nenhum resultado');
    queue();
  };
  const go = (d) => {
    if (!matches.length) return;
    cur = (cur + d + matches.length) % matches.length;
    const [s, e] = matches[cur];
    ta.setSelectionRange(s, e);
    revealCur = true;
    revealLine(lineOf(s) + 1);
    q('.ce-count').textContent = t('{0} de {1}', cur + 1, matches.length);
    queue();
  };
  // Through execCommand the change goes into the undo of the field (Ctrl+Z)
  const replaceRange = (s, e, str) => {
    ta.focus();
    ta.setSelectionRange(s, e);
    if (!document.execCommand('insertText', false, str)) ta.setRangeText(str, s, e, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // What a match (s to e) becomes: with a regular expression, $1 and the others are filled in where the match is (it may look around it)
  const replacement = (s, e) => {
    const re = reOn && pattern(false);
    if (!re) return rIn.value;
    const at = new RegExp(re.source, re.flags + 'y');
    at.lastIndex = s;
    const done = text.replace(at, rIn.value);
    return done.slice(s, done.length - (text.length - e));
  };
  const replaceOne = () => {
    if (cur < 0 || !matches[cur] || ta.readOnly) return;
    const [s, e] = matches[cur], str = replacement(s, e);
    replaceRange(s, e, str);
    // on to the next one, after what was written (which may have the searched text in it)
    search(true);
    cur = Math.max(0, matches.findIndex(m => m[0] >= s + str.length));
    if (matches.length) go(0);
    rIn.focus();
  };
  const replaceAll = () => {
    const re = pattern();
    if (!re || !matches.length || ta.readOnly) return;
    const top = ta.scrollTop, src = ta.value;
    let out = '', from = 0;
    for (const m of src.matchAll(re)) {
      if (!m[0].length) continue;
      const e = m.index + m[0].length;
      out += src.slice(from, m.index) + replacement(m.index, e);
      from = e;
    }
    replaceRange(0, src.length, out + src.slice(from));
    ta.scrollTop = top;
    search();
    rIn.focus();
  };
  const openFind = (withReplace) => {
    find.hidden = false;
    findOpen.hidden = true;
    find.classList.toggle('with-rep', !!withReplace && !ta.readOnly);
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    if (sel && !sel.includes('\n')) qIn.value = sel;
    qIn.focus(); qIn.select();
    search();
  };
  const closeFind = () => { find.hidden = true; findOpen.hidden = false; matches = []; hitLines = new Set(); cur = -1; marksVer++; queue(); ta.focus(); };
  findOpen.addEventListener('click', () => openFind(false));
  ruler.addEventListener('click', (e) => {
    const r = ruler.getBoundingClientRect();
    const y = ((e.clientY - r.top) / Math.max(1, r.height)) * ta.scrollHeight;
    revealLine(Math.min(starts.length, Math.max(1, Math.floor((y - padY) / lh) + 1)));
  });
  const toggle = (btn, set) => btn.addEventListener('click', () => { const on = btn.getAttribute('aria-pressed') !== 'true'; btn.setAttribute('aria-pressed', on); set(on); search(); });
  toggle(q('.ce-case'), (v) => { caseOn = v; });
  toggle(q('.ce-re'), (v) => { reOn = v; });
  q('.ce-next').onclick = () => go(1);
  q('.ce-prev').onclick = () => go(-1);
  q('.ce-close').onclick = closeFind;
  q('.ce-rep1').onclick = replaceOne;
  q('.ce-repall').onclick = replaceAll;
  qIn.addEventListener('input', () => search());
  const findKeys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
    else if (e.key === 'Enter' && e.target === qIn) { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Enter' && e.target === rIn) { e.preventDefault(); if (e.ctrlKey || e.altKey) replaceAll(); else replaceOne(); }
    else if (e.key === 'F3') { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
    // Ctrl+H inside the search shows the replace field and goes to it; Ctrl+F goes back to the search field
    else if ((e.ctrlKey || e.metaKey) && /^[fh]$/i.test(e.key)) {
      e.preventDefault();
      const rep = e.key.toLowerCase() === 'h' && !ta.readOnly;
      find.classList.toggle('with-rep', rep);
      (rep ? rIn : qIn).focus();
      (rep ? rIn : qIn).select();
    }
  };
  find.addEventListener('keydown', findKeys);
  ta.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'f' || k === 'h')) { e.preventDefault(); openFind(k === 'h'); }
    else if (e.key === 'F3') { e.preventDefault(); if (find.hidden) openFind(false); else go(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape' && !find.hidden) { e.preventDefault(); e.stopPropagation(); closeFind(); }
    else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !ta.readOnly) {
      // Tab writes four spaces (the code of the export uses spaces); Shift+Tab leaves the field
      if (e.shiftKey) return;
      e.preventDefault();
      replaceRange(ta.selectionStart, ta.selectionEnd, '    ');
    }
  });

  // ------------------------------------------------------------ the field
  ta.addEventListener('input', () => { analyze(); if (!find.hidden) search(true); queue(); });
  ta.addEventListener('scroll', queue);
  new ResizeObserver(() => { rulerKey = ''; queue(); }).observe(ta);
  q('.ce-gutter').addEventListener('click', (e) => {
    const el = e.target.closest('.ce-num');
    if (!el) return;
    const line = +el.dataset.line;
    if (links.has(line) && onLink) onLink(line, links.get(line));
    else { ta.focus(); ta.setSelectionRange(starts[line - 1] ?? 0, starts[line - 1] ?? 0); }
  });
  q('.ce-gutter').addEventListener('wheel', (e) => { ta.scrollTop += e.deltaY; ta.scrollLeft += e.deltaX; }, { passive: true });

  function revealLine(line, center = true) {
    const y = padY + (line - 1) * lh;
    if (y < ta.scrollTop || y + lh > ta.scrollTop + ta.clientHeight) ta.scrollTop = center ? y - ta.clientHeight / 2 + lh : y;
    queue();
  }
  measure();
  analyze();
  queue();
  return {
    // After the textarea gets a new text from the code (ta.value = ...)
    refresh() { measure(); analyze(); if (!find.hidden) search(true); queue(); },
    setLang(l) { if (l !== lang) { lang = l; analyze(); queue(); } },
    setMarkers(list) { markers = new Map(); for (const m of list) if (!markers.has(m.line) || m.kind === 'error') markers.set(m.line, m); marksVer++; queue(); },
    setLinks(map) { links = map; queue(); },
    setActive(lines) { active = new Set(lines); marksVer++; queue(); },
    revealLine,
    gotoLine(line) { ta.focus(); const s = starts[line - 1] ?? 0; ta.setSelectionRange(s, s); revealLine(line); },
    lineOfIndex: (idx) => lineOf(idx) + 1,
    lineStart: (line) => starts[line - 1] ?? 0,
  };
}
