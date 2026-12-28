// SPDX-License-Identifier: MPL-2.0
// Export, import (any format) and in-game map test dialogs.
import * as THREE from 'three';
import { removalLines } from '../editor/removals.js';
import { exportPwn, exportIpl, sanitizeIdent, projectCenter, parsePwn, sampLosses } from '../editor/pwn.js';
import { textureStudioTables, textureStudioPreview, exportMta, formatLosses } from '../editor/mapFormats.js';
import { codeEditor } from './codeEditor.js';
import { quatOfItem } from '../editor/editor.js';
import { importAny, sampMissing, sampInstalled } from '../editor/importers.js';
import { t, tFallback, getLanguage } from './i18n.js';
import { mpModelsInUse, mpModelId, mpFileName, addSimpleModelLine, Project, clampPbSegmentScale, makeDoor, makeWorld, newDoorName, normalizeCameras, normalizeMedia, addCameras, renameCameras, fitRecordings, prepareImportItems, textDrawNative, fitPbBorder, clampPbBlinkInterval, clampPbBlinkDuration, pbMinOf, clampPbLerpMs, clampPbLabelText, PB_LABEL_DEFAULT, mapIconSlots } from '../editor/project.js';
import { adoptModels, heldFiles } from './customModels.js';
import { tdfxMapLine } from '../editor/tdfx.js';
import { isGate, gateTestLine } from '../editor/gates.js';
import { routeTestLines, groupAttachments } from '../editor/moveRoute.js';
import { testRoutes } from '../editor/areaPawn.js';
import { projectNpcs, npcTestScript } from '../editor/ompNpc.js';
import { testScript } from '../editor/gameScripts.js';
import { raceGround } from '../editor/raceAuto.js';
import { refreshNpcStreets } from '../editor/npcRoute.js';
import { railsReady, trainAngle, TRAIN_ENGINES, isCarriage } from '../editor/trains.js';
import { isText, keepsTexture, parseColor } from '../editor/materials.js';
import { positionCameraOverProject, switchTo, uniqueName } from './projects.js';
import { toSingleplayerImport, isSampModel, toBase64 } from './singleplayer.js';
import { app, $, esc, plural, store, toast, copyText, postJSON, weatherOf } from './common.js';
import { showWeathers } from './weather.js';
import { gameText } from '../editor/pawnText.js';
import { makeTraffic, mergeTraffic, sameTraffic, trafficCount } from '../editor/trafficNet.js';
import { makeTimecyc, diffsOf, skyCount } from '../editor/sky.js';
import { skyBaseNow, skyWhy } from './skyState.js';
import { zonesBase, zonesBaseNow } from './gameZoneState.js';
import { zonesFromFiles, mergeGameZones } from '../editor/gameZoneImport.js';
import { makeGameZones, zonesCount } from '../editor/gameZones.js';
import { zoneWhy } from './gameZoneImport.js';
import { makeRadar, mergeRadar, takePics, radarSetTiles, radarUsed } from '../editor/radar.js';
import { readRadarFiles } from './radarImport.js';
import { keepPicture } from './radarState.js';
import { makeRefImages, takeRefPics } from '../editor/refImages.js';
import { walkFrom, testSkin, showTestSkin } from './testCommon.js';
import { markFar, onGround } from './spawnPoint.js';
import { gameTest, gameWay, giveWay, lentToOther, testMap, testStart } from './gameTest.js';

// =====================================================================  exportar
export function setupExport() {
  const dlg = $('#dlgExport');
  const saved = store.get('export', {});
  if (saved.fn) $(`input[name="exFn"][value="${saved.fn}"]`).checked = true;
  if (saved.layout) $(`input[name="exLayout"][value="${saved.layout}"]`).checked = true;
  // the areas follow the objects until a choice is made here
  let areaChoice = saved.areas || '';
  for (const [k, id] of [['removed', '#exRemoved'], ['vehicles', '#exVehicles'], ['cameras', '#exCameras'], ['ansi', '#exAnsi'], ['array', '#exArray']]) if (saved[k] !== undefined && $(id)) $(id).checked = saved[k];
  // The server of the code (open.mp or SA-MP): kept in the project (project.server), the same for the export, the Compile button and
  // the Diagnosis; changing it is one step of undo
  const setServer = (v) => {
    const server = v === 'samp' ? 'samp' : 'omp';
    if ((app.project.server === 'samp' ? 'samp' : 'omp') === server) return;
    app.project.server = server;
    app.project.touch('server');
  };
  const gen = () => {
    const project = app.project;
    const format = $('input[name="exFormat"]:checked').value;
    $(`input[name="exServer"][value="${project.server === 'samp' ? 'samp' : 'omp'}"]`).checked = true;
    const opt = {
      objectFn: $('input[name="exFn"]:checked').value,
      layout: $('input[name="exLayout"]:checked').value,
      includeRemoved: $('#exRemoved').checked,
      includeVehicles: $('#exVehicles').checked,
      includeCameras: $('#exCameras').checked,
      relative: $('#exRelative').checked,
      exportArray: $('#exArray')?.checked || false,
      chatText: gameText,
      ansi: $('#exAnsi').checked,
    };
    const hasAreas = project.mode !== 'sp' && ['areas', 'bounds', 'sequences'].some(k => project[k]?.length);
    $('#exAreasBox').hidden = !hasAreas;
    opt.areaStreamer = areaChoice ? areaChoice === 'streamer' : opt.objectFn !== 'CreateObject';
    $(`input[name="exAreas"][value="${opt.areaStreamer ? 'streamer' : 'plain'}"]`).checked = true;
    store.set('export', { areas: areaChoice || undefined, fn: opt.objectFn, layout: opt.layout, removed: opt.includeRemoved, vehicles: opt.includeVehicles, cameras: opt.includeCameras, ansi: $('#exAnsi').checked, array: opt.exportArray });
    $('#pwnOptions').hidden = format !== 'pwn';
    $('#exServerBox').hidden = format !== 'pwn';
    showSamp(format === 'pwn' && project.server === 'samp' ? sampLosses(project, opt, { tx: t, plural }) : null);
    dlg.dataset.ext = format;
    dbTables = format === 'db' ? textureStudioTables(project) : null;
    const text = format === 'pwn' ? exportPwn(project, opt) : format === 'db' ? textureStudioPreview(dbTables, sanitizeIdent(project.name).toLowerCase())
      : format === 'map' ? exportMta(project) : exportIpl(project, (o) => quatOfItem(o), (id) => app.gd.models.get(id)?.model || 'desconhecido');
    $('#exportText').value = text;
    // The .db is made by the server from the tables: the window only shows them
    $('#exportText').readOnly = format === 'db';
    ed.setLang(format === 'pwn' ? 'pawn' : format === 'map' ? 'xml' : format === 'db' ? 'sql' : 'plain');
    ed.setMarkers([]);
    ed.refresh();
    edited = false;
    $('#exCompile').hidden = format !== 'pwn';
    $('#exCopy').hidden = format === 'db';
    showMessages(null);
    showLosses(formatLosses(project, format));
    linkCenter = opt.relative && !fsLayout(opt) ? projectCenter(project) : null;
    relink();
    const mats = project.objects.reduce((s, o) => s + (o.materials || []).length, 0);
    const c = project.cameras;
    $('#exportStats').innerHTML = [plural(project.objects.length, 'objeto', 'objetos'), plural(mats, 'troca de material', 'trocas de material'),
      plural(project.vehicles.length, 'veículo', 'veículos'), plural(project.removed.length, 'objeto removido', 'objetos removidos'),
      plural(c.shots.length + c.paths.length, 'câmera', 'câmeras'), plural(text.split('\n').length - 1, 'linha', 'linhas')].map(s => `<span>${s}</span>`).join('');
    dlg.dataset.ext = format;
    // The filterscript always uses the real positions, one call per item; the include, the real positions
    const fs = format === 'pwn' && opt.layout === 'filterscript', inc = format === 'pwn' && opt.layout === 'include';
    if ($('#exArray')) $('#exArray').disabled = fs;
    if ($('#exRelative')) $('#exRelative').disabled = fs || inc;
    $('#exportNote').textContent = format === 'db' ? 'No Texture Studio: o arquivo vai em scriptfiles/tstudio/SavedMaps.'
      : fs ? 'No servidor: loadfs com o nome do arquivo. No jogo: /fs mostra os comandos.'
        : inc ? 'No gamemode: #include com o nome do arquivo, depois do open.mp ou do a_samp. Ele se liga sozinho aos callbacks.' : '';
  };
  const fsLayout = (opt) => opt.layout === 'filterscript' || opt.layout === 'include';

  // ---------------------------------------------------------- code editor: colors, lines, search, links to the map
  let dbTables = null, edited = false, linkCenter = null, linesOf = new Map(), linkTimer = 0;
  const ed = codeEditor($('#exportText'), {
    onLink: (line, info) => {
      if (!app.editor || !app.project.find(info.uid)) return;
      app.editor.select([info.uid]);
      app.editor.focusSelection();
      ed.setActive(linesOf.get(info.uid) || [line]);
    },
  });
  const LINK_KINDS = { objects: 'Objeto', vehicles: 'Veículo', actors: 'Actor', removed: 'Objeto removido', labels: 'Texto 3D', pickups: 'Pickup', gangZones: 'GangZone', checkpoints: 'Checkpoint', mapIcons: 'MapIcon' };
  const near = (a, b, c) => Math.abs(a.x + c.x - b.x) < 0.02 && Math.abs(a.y + c.y - b.y) < 0.02 && Math.abs((a.z ?? 0) + c.z - (b.z ?? 0)) < 0.02;
  // The lines of the Pawn code that make an item of the project: read again with the place of each statement and matched by place
  const relink = () => {
    linesOf = new Map();
    const links = new Map();
    if (dlg.dataset.ext === 'pwn') {
      const c = linkCenter || { x: 0, y: 0, z: 0 };
      let parsed = null;
      try { parsed = parsePwn($('#exportText').value, { positions: true }); } catch (err) { console.warn('export links', err); }
      for (const [k, name] of Object.entries(LINK_KINDS)) {
        const used = new Set(), pool = app.project[k] || [];
        for (const it of parsed?.[k] || []) {
          if (it._at === undefined) continue;
          const same = (p) => !used.has(p) && (k === 'gangZones' ? Math.abs(p.minx - (it.minx + c.x)) < 0.02 && Math.abs(p.miny - (it.miny + c.y)) < 0.02 : near(it, p, c));
          const hit = pool.find(p => same(p) && (p.model ?? p.skin) === (it.model ?? it.skin)) || pool.find(same);
          if (!hit) continue;
          used.add(hit);
          const line = ed.lineOfIndex(it._at);
          links.set(line, { uid: hit.uid, title: `${t(name)} ${hit.model ?? hit.skin ?? hit.name ?? ''}`.trim() + ' · ' + t('clique para selecionar no mapa') });
          linesOf.set(hit.uid, [...(linesOf.get(hit.uid) || []), line]);
        }
      }
    }
    ed.setLinks(links);
    showSelected(true);
  };
  // The lines of the items selected on the map get a band; with the map beside, the code goes to them
  const showSelected = (reveal) => {
    const lines = (app.editor?.selection || []).flatMap(u => linesOf.get(u) || []);
    ed.setActive(lines);
    if (reveal && lines.length) ed.revealLine(Math.min(...lines));
  };
  app.editor?.on('selection', () => { if (dlg.open) showSelected(dlg.classList.contains('docked')); });
  $('#exportText').addEventListener('input', () => {
    edited = true;
    ed.setMarkers([]);
    clearTimeout(linkTimer);
    linkTimer = setTimeout(relink, 400);
  });
  // With the map beside, the window does not block the map; moving an item rewrites the code when it was not changed by hand
  $('#exDock').onclick = () => {
    const docked = !dlg.classList.contains('docked');
    dlg.close();
    dlg.classList.toggle('docked', docked);
    $('#exDock').textContent = docked ? 'Janela inteira' : 'Mapa ao lado';
    if (docked) dlg.show(); else dlg.showModal();
    ed.refresh();
    showSelected(true);
  };
  // The close event comes after close(): when the window was opened again in the other mode, it is not a real close
  dlg.addEventListener('close', () => { if (!dlg.open && dlg.classList.contains('docked')) { dlg.classList.remove('docked'); $('#exDock').textContent = 'Mapa ao lado'; } });
  dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dlg.classList.contains('docked') && !e.defaultPrevented) dlg.close(); });
  let regenTimer = 0;
  app.editor?.on('change', () => { if (dlg.open && dlg.classList.contains('docked') && !edited) { clearTimeout(regenTimer); regenTimer = setTimeout(gen, 300); } });

  // ---------------------------------------------------------- what the SA-MP server leaves out (also at the top of the script)
  const showSamp = (list) => {
    const box = $('#exSampLoss');
    box.hidden = !list;
    if (!list) return;
    box.innerHTML = list.length ? `<div class="export-loss-head">${esc(t('No SA-MP, fica de fora ou muda:'))}</div><ul>${list.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
      : `<div class="export-loss-head ok">${esc(t('Nada do projeto fica de fora no SA-MP.'))}</div>`;
  };

  // ---------------------------------------------------------- report of what the format does not keep
  const showLosses = (rows) => {
    const box = $('#exportLoss');
    box.hidden = !rows.length && dlg.dataset.ext === 'pwn';
    box.innerHTML = rows.length ? `<div class="export-loss-head">Não vai para este formato:</div><ul>${rows.map(([label, n]) => `<li><span>${esc(label)}</span> <b>${n.toLocaleString()}</b></li>`).join('')}</ul>`
      : '<div class="export-loss-head ok">Tudo o que o projeto tem vai para este formato.</div>';
  };

  // ---------------------------------------------------------- compile with the pawncc of the test server
    const showMessages = (list) => {
    let box = $('#exportMsgs');
    if (!box) {
      box = document.createElement('div');
      box.id = 'exportMsgs';
      box.className = 'export-msgs';
      $('#dlgExport .ce').after(box);
      box.addEventListener('click', (e) => { const el = e.target.closest('[data-line]'); if (el && +el.dataset.line) ed.gotoLine(+el.dataset.line); });
    }
    box.hidden = !list;
    if (!list) return;
    const errs = list.filter(m => m.kind === 'error').length, warns = list.length - errs;
    const head = !list.length ? `<div class="msg-ok">${esc(t('Compilou sem erros nem avisos.'))}</div>`
      : `<div class="msg-head">${esc([plural(errs, 'erro', 'erros'), plural(warns, 'aviso', 'avisos')].join(', '))}</div>`;
    box.innerHTML = head + list.map(m => `<div class="msg ${m.kind}" data-line="${m.line || 0}"><b>${m.line ? esc(t('Linha {0}', m.line)) : esc(m.file || '')}</b> <code>${esc(`${m.kind} ${String(m.code).padStart(3, '0')}: ${m.text}`)}</code></div>`).join('');
  };
  // The messages of the compiler on the lines of the window: source is the file compiled; map[line - 1] = line of the window (none:
  // the file is the code of the window as it is). A line the window does not have (the closing of an added function, the end of the
  // file) goes to the window line before it
  const markMessages = (messages, source, map) => {
    if (!messages) { ed.setMarkers([]); showMessages(null); return; }     // (nothing compiled: no marks and no result)
    const lineOf = (n) => { if (!map) return n; for (let k = Math.min(n, map.length) - 1; k >= 0; k--) if (map[k]) return map[k]; return 0; };
    const list = messages.map(m => ({ ...m, line: m.file.toLowerCase() === String(source).toLowerCase() ? lineOf(m.line) : 0 }));
    ed.setMarkers(list.filter(m => m.line));
    showMessages(list);
    const first = list.find(m => m.line);
    if (first) ed.revealLine(first.line);
  };
  $('#exCompile').onclick = async () => {
    const btn = $('#exCompile');
    if (!$('#exportText').value.replace(/\/\*[\s\S]*?\*\/|\/\/.*$|^\s*#.*$/gm, '').trim()) { toast('O código não tem nada para compilar', 'warn'); return; }
    btn.disabled = true;
    try {
      const unit = compileUnit($('#exportText').value, app.project);
      const data = await postJSON('/api/export/compile', { content: unit.code, ansi: $('#exAnsi').checked });
      if (!data.ok) { toast(data.error || 'Erro ao compilar', 'error'); return; }
      markMessages(data.messages, 'map.pwn', unit.map);
    } finally { btn.disabled = false; }
  };
  dlg.addEventListener('change', (e) => {
    if (e.target.id === 'exportText' || e.target.closest('.ce-find')) return;
    if (e.target.name === 'exAreas') areaChoice = e.target.value;
    if (e.target.name === 'exServer') setServer(e.target.value);
    gen();
  });
  // An undo or redo of the server while the window is open (beside the map): the choice follows it, and the code when it was not
  // changed by hand
  app.on('project-change', (ch) => {
    if (!dlg.open || ch?.states !== 'server') return;
    if (!edited) gen();
    else $(`input[name="exServer"][value="${app.project.server === 'samp' ? 'samp' : 'omp'}"]`).checked = true;
  });
  // The open.mp NPCs walk on a street graph kept in the project: a stale one (after an import, or an NPC moved without the inspector) is rebuilt first
  $('#btnExport').onclick = async () => {
    if (dlg.open) return;                                              // (beside the map: it is already there, with what was changed in it)
    try { await refreshNpcStreets([app.project]); } catch (err) { console.warn('NPC streets', err); }
    if (app.project.vehicles.some(v => TRAIN_ENGINES.has(v.model))) await railsReady();     // the angle of the trains (trainAngle)
    gen(); dlg.showModal();
  };
  // The filterscript gets its own name (_fs): saving it no longer replaces the module of the same map, and the other way round;
  // the include is a .inc
  const fileName = () => {
    const layout = dlg.dataset.ext === 'pwn' ? $('input[name="exLayout"]:checked')?.value : '';
    return sanitizeIdent(app.project.name).toLowerCase() + (layout === 'filterscript' ? '_fs' : '') + '.' + (layout === 'include' ? 'inc' : dlg.dataset.ext || 'pwn');
  };
  $('#exCopy').onclick = async () => { await copyText($('#exportText').value); toast('Código copiado'); };
  const download = (blob) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName(); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#exDownload').onclick = async () => {
    if (dlg.dataset.ext === 'db') {
      const data = await postJSON('/api/export/sqlite', { tables: dbTables });
      if (!data.ok) { toast(data.error || 'Erro ao salvar', 'error'); return; }
      download(new Blob([Uint8Array.from(atob(data.data), c => c.charCodeAt(0))], { type: 'application/x-sqlite3' }));
      return;
    }
    download(new Blob([$('#exportText').value.replace(/\n/g, '\r\n')], { type: 'text/plain' }));
  };
  $('#exSave').onclick = async () => {
    if (dlg.dataset.ext === 'db' || dlg.dataset.ext === 'map') {
      const data = dlg.dataset.ext === 'db' ? await postJSON('/api/export/sqlite', { tables: dbTables, filename: fileName(), save: true })
        : await postJSON('/api/export', { filename: fileName(), content: $('#exportText').value, ansi: false });
      if (data.ok) toast(`Salvo em ${data.path}`, 'ok', 6000); else toast(data.error || 'Erro ao salvar', 'error');
      return;
    }
    const data = await postJSON('/api/export', { filename: fileName(), content: $('#exportText').value, ansi: $('#exAnsi').checked, models: testModels(app.project) });
    if (data.ok) toast(`Salvo em ${data.path}`, 'ok', 6000);
    else toast(data.error || 'Erro ao salvar', 'error');
  };
}

// The code of the window made ready for the compiler, with map[compiled line - 1] = line of the window (0 for an added line):
// the include of the server when it is missing; the loose statements ("Lines only") inside a function; and a public at the end
// that calls every stock, since the compiler skips the stock functions nobody calls (and their errors with them)
export function compileUnit(text, project) {
  const src = text.replace(/\r/g, '').split('\n');
  const out = [], map = [];
  const add = (line, from) => { out.push(line); map.push(from); };
  // The check uses the open.mp includes: for a SA-MP server they work as the SA-MP ones (no tags or names of open.mp to warn about)
  const samp = project.server === 'samp' || (/^\s*#\s*include\s*<a_samp>/m.test(text) && !/^\s*#\s*(?:try)?include\s*<open\.mp>/m.test(text));
  if (samp && !/^\s*#\s*define\s+SAMP_COMPAT\b/m.test(text)) add('#define SAMP_COMPAT', 0);
  if (!/^\s*#\s*include\s*<(open\.mp|a_samp|omp)>/m.test(text)) add(project.server === 'samp' ? '#include <a_samp>' : '#include <open.mp>', 0);
  // Which lines start at the top level, outside any function
  let depth = 0, block = false;
  const top = src.map((line) => {
    const at = depth;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (block) { if (c === '*' && line[i + 1] === '/') { block = false; i++; } continue; }
      if (c === '/' && line[i + 1] === '/') break;
      if (c === '/' && line[i + 1] === '*') { block = true; i++; continue; }
      if (c === '"' || c === "'") { for (i++; i < line.length && line[i] !== c; i++) if (line[i] === '\\') i++; continue; }
      if (c === '{') depth++; else if (c === '}') depth--;
    }
    return at === 0;
  });
  const loose = src.map((line, i) => top[i] && /^\s*(?:[A-Za-z_@][\w@]*(?:\[[^\]]*\])*\s*=\s*)?[A-Za-z_@][\w@]*\s*\(.*\)\s*;|^\s*(?:for|if)\s*\(/.test(line) && !/^\s*(?:forward|native|public|stock|static|new|const)\b/.test(line));
  // (a variable that takes what a call gives is one too: a global can not)
  src.forEach((line, i) => { if (top[i] && /^\s*new\s+(?:[A-Za-z_@][\w@]*:)?[A-Za-z_@][\w@]*\s*=\s*[A-Za-z_@][\w@]*\s*\(.*\)\s*;/.test(line)) loose[i] = true; });
  let first = loose.indexOf(true);
  const last = loose.lastIndexOf(true);
  // The variables declared just above the first line (new objectid;, with comments and blank lines between) are of the lines too:
  // pasted in a function they are not global. So are the #if that open just above them (the custom models of a SA-MP export)
  for (let k = first - 1; k >= 0 && top[k] && /^\s*(?:new\s+[^={}]*;\s*|#\s*if\b.*)?(?:\/\/.*)?$/.test(src[k]); k--) if (/^\s*(?:new|#)/.test(src[k])) first = k;
  let endAt = -1;
  if (first >= 0) {
    // A statement may go on over the next lines (a for loop with its block): the function closes where the top level comes back
    endAt = last;
    while (endAt + 1 < src.length && !top[endAt + 1]) endAt++;
  }
  const region = first >= 0 ? src.slice(first, endAt + 1).join('\n') : '';
  const param = /\bplayerid\b/.test(region) ? 'playerid' : '';
  src.forEach((line, i) => {
    if (i === first) add(`forward SAMS_Lines(${param}); public SAMS_Lines(${param}) {`, 0);
    add(line, i + 1);
    if (i === endAt) add('}', 0);
  });
  const calls = [];
  for (const m of text.matchAll(/^[ \t]*(?:static\s+)?stock\s+(?:[A-Za-z_@][\w@]*:\s*)?([A-Za-z_@][\w@]*)\s*\(([^)]*)\)/gm)) {
    // the commas inside a tag group ({KEY, _}:newkeys) do not split the parameters
    const params = m[2].trim() ? m[2].split(/,(?![^{]*\})/).map(p => p.trim()) : [];
    if (params.some(p => p.startsWith('&') || p === '...')) continue;
    const at = text.slice(0, m.index).split('\n').length;   // a message about the call is about the function: its line
    // an array the function writes to gets one of its own (a literal string there is warning 239), with the tag of the parameter
    const locals = [];
    const arg = (p, j) => {
      const tag = p.match(/^(?:const\s+)?([A-Za-z_@][\w@]*)\s*:/)?.[1];
      if (/\[\s*\]/.test(p)) {
        if (/^const\b/.test(p)) return '""';
        locals.push(`new ${tag ? tag + ':' : ''}sams_${j}${'[2]'.repeat((p.match(/\[\s*\]/g) || []).length)};`);
        return `sams_${j}`;
      }
      return p.startsWith('{') ? '0' : /^Float$/.test(tag) ? '0.0' : tag ? `${tag}:0` : '0';
    };
    const args = params.map(arg).join(', ');
    calls.push([at, locals.length ? `    { ${locals.join(' ')} ${m[1]}(${args}); }` : `    ${m[1]}(${args});`]);
  }
  if (calls.length) {
    for (const l of ['', 'forward SAMS_Check();', 'public SAMS_Check()', '{']) add(l, 0);
    for (const [at, l] of calls) add(l, at);
    add('}', 0);
  }
  return { code: out.join('\n') + '\n', map };
}

// =====================================================================  importar
// The Singleplayer settings of an imported project: doors, textures replaced in the whole map, world and game data (the models of
// its own come apart, in both modes: adoptModels).
// Into a new or replaced project they all come; merged into another one they are added, and what is already there stays
// The sky and weather that came: the differences of another project, or a timecyc.dat as differences from the one of the game
function importedSky(parsed, clone) {
  if (!parsed.timecycFile) return makeTimecyc(clone(parsed.timecyc || {}));
  const base = skyBaseNow()?.file?.table;
  return base ? diffsOf(base, parsed.timecycFile.table) : {};
}

// The game zones that came: the changes of another project, and zone files of the game or of a mod as changes on the ones of the game
function importedZones(parsed) {
  let z = makeGameZones(parsed.gameZones ? JSON.parse(JSON.stringify(parsed.gameZones)) : null);
  if (parsed.gameZoneFiles?.length && zonesBaseNow()) z = mergeGameZones(zonesFromFiles(parsed.gameZoneFiles, zonesBaseNow()).zones, z);
  return z;
}

// The radar that came: the one of another project (its pictures come with it), and the squares of radar files as pictures put in
function importedRadar(parsed) {
  takePics(parsed.radarPics);
  const r = makeRadar(parsed.radar ? JSON.parse(JSON.stringify(parsed.radar)) : null);
  for (const [n, pic] of parsed.radarRead?.tiles || []) r.tiles[n] = { use: 'image', pic: keepPicture(pic, 'png'), over: true };
  return r;
}
// How many squares of the radar an import brings (1 for the settings of the radar of a project without squares of its own)
function radarCount(parsed) {
  const set = parsed.radar ? radarSetTiles(makeRadar(parsed.radar)) : 0, files = parsed.radarRead?.tiles.size || 0;
  return { squares: set + files, settings: !set && !!parsed.radar && radarUsed(makeRadar(parsed.radar)) };
}

function importSpExtras(p, parsed, merge, clone) {
  importDoorList(p, parsed, merge, clone);
  const sky = importedSky(parsed, clone);
  const zones = importedZones(parsed);
  p.gameZones = merge ? mergeGameZones(p.gameZones, zones) : zones;
  if (parsed.radar || parsed.radarRead?.tiles.size || !merge) p.radar = mergeRadar(p.radar, importedRadar(parsed), merge);
  if (!merge) {
    p.timecyc = sky;
    p.retex = clone(parsed.retex || []);
    p.handling = clone(parsed.handling || {});
    p.weapons = clone(parsed.weapons || {});
    p.drawDist = clone(parsed.drawDist || {});
    p.traffic = makeTraffic(clone(parsed.traffic || {}));
    p.world = makeWorld(clone(parsed.world || {}));
    return;
  }
  for (const r of parsed.retex || []) if (!p.retex.some(x => x.txd === r.txd && x.name === r.name)) p.retex.push(clone(r));
  for (const k of ['handling', 'weapons', 'drawDist']) for (const [key, v] of Object.entries(parsed[k] || {})) if (!(key in p[k])) p[k][key] = clone(v);
  if (!sameTraffic(p.traffic, parsed.traffic)) toast(t('As ruas do outro projeto foram feitas sobre outros arquivos de trânsito e ficaram de fora.'), 'warn', 7000);
  p.traffic = mergeTraffic(p.traffic, parsed.traffic);
  // (a weather and hour the project already changes stays as it is)
  for (const [w, hours] of Object.entries(sky)) for (const [h, cell] of Object.entries(hours)) if (!p.timecyc[w]?.[h]) (p.timecyc[w] ||= {})[h] = cell;
  const w = makeWorld(clone(parsed.world || {})), cur = p.world;
  if (cur.weather < 0) cur.weather = w.weather;
  if (cur.hour < 0) { cur.hour = w.hour; cur.minute = w.minute; }
}

// What another project has besides its items, added to this one (the Merge button of the Projects window)
export function importExtras(p, other) {
  (p.mode === 'sp' ? importSpExtras : importDoorList)(p, other, true, (o) => JSON.parse(JSON.stringify(o)));
  importRefImages(p, other);
  importMediaPaths(p, other);
}

// The reference images of another project (editor only, both modes) are added to the ones of this project: an import never takes
// away the images the user put here, not even when it replaces the map
function importRefImages(p, parsed) {
  takeRefPics(parsed.refPics);
  const came = makeRefImages(parsed.refImages ? JSON.parse(JSON.stringify(parsed.refImages)) : null);
  if (!came.length) return;
  const have = new Set(p.refImages.map(r => r.id));
  p.refImages = makeRefImages([...p.refImages, ...came.filter(r => !have.has(r.id))]);
}

// The camera paths of the videos of another project (both modes) are added to the ones of this project, as the reference images
function importMediaPaths(p, parsed) {
  const came = normalizeMedia(parsed.media).paths, have = new Set(p.media.paths.map(m => m.id));
  if (came.length) p.media = normalizeMedia({ paths: [...p.media.paths, ...came.filter(m => !have.has(m.id))] });
}

// The doors (both modes: in Multiplayer they come from the Pawn the editor exported)
function importDoorList(p, parsed, merge, clone) {
  if (!merge) { p.doors = (parsed.doors || []).map(d => makeDoor(clone(d))); return; }
  for (const d of parsed.doors || []) {
    const door = makeDoor({ ...clone(d), uid: undefined });
    door.name = newDoorName(p.doors, door.name);
    p.doors.push(door);
  }
}

// What the import says of a timecyc.dat (Singleplayer): what kind it is and how it comes in, or why it does not
function skyNotes(parsed) {
  const out = [];
  if (parsed.timecycWhy) out.push(t('Este timecyc.dat não serve para o San Andreas: {0}.', skyWhy(parsed.timecycWhy)));
  const f = parsed.timecycFile;
  if (!f) return out;
  if (f.kind === 'day24') out.push(t('É um arquivo de 24 horas: entram os 8 horários que o jogo usa.'));
  if (f.kind === 'console') out.push(t('É um arquivo de console, com o 52º número de cada linha (luz direcional), que o do PC não tem.'));
  if (!skyBaseNow()?.file?.table) out.push(t('O timecyc.dat do jogo ainda não foi lido.'));
  return out;
}

// The window at work without the user (ai/desk.js). read(file, how): what it found in the file ({ ok, said }), and with how ('add', 'replace' or 'new') it is brought in
export const importWindow = { read: null };
export function setupImport() {
  const dlg = $('#dlgImport');
  let parsed = null, fileBytes = null, fileName = '';
  const summary = $('#importSummary');
  const readSqlite = async (bytes) => {
    const res = await fetch('/api/import/sqlite', { method: 'POST', body: bytes });
    return res.json();
  };
  const show = () => {
    if (!parsed) { summary.innerHTML = ''; $('#importGo').disabled = true; return; }
    const objs = parsed.objects || [];
    const mats = objs.reduce((s, o) => s + (o.materials || []).length, 0);
    const texts = objs.reduce((s, o) => s + (o.materials || []).filter(isText).length, 0);
    // (an AddSimpleModel id of a model this project has goes back to it when importing: customModels.js modelsFromPawn)
    const ownIds = new Set(app.project.mode === 'sp' ? [] : app.project.knownModels.filter(m => m.mpId).map(m => m.mpId));
    // (the own models of the project being read come with it when the editor has their files: customModels.js adoptModels)
    const itsOwn = new Set((parsed.customModels || []).map(m => m.id)), lost = objs.filter(o => !app.gd.models.has(o.model) && !ownIds.has(o.model));
    const withOwn = lost.filter(o => itsOwn.has(o.model)).length, unknown = lost.length - withOwn;
    const cams = (parsed.cameras?.shots?.length || 0) + (parsed.cameras?.paths?.length || 0);
    const actors = parsed.actors || [];
    const labels = parsed.labels || [];
    const pickups = parsed.pickups || [];
    const gangZones = parsed.gangZones || [];
    const checkpoints = parsed.checkpoints || [];
    const mapIcons = parsed.mapIcons || [];
    const textDraws = parsed.textDraws || [];
    const sp = app.project.mode === 'sp';
    const roads = sp ? trafficCount(makeTraffic(parsed.traffic)) : 0;
    const spExtra = roads + (sp ? (parsed.spawns?.length || 0) + (parsed.doors?.length || 0) + (parsed.customModels?.length || 0) + (parsed.retex?.length || 0) + Object.keys(parsed.handling || {}).length + Object.keys(parsed.weapons || {}).length + Object.keys(parsed.drawDist || {}).length : (parsed.doors?.length || 0));
    const areaCount = (parsed.areas || []).length, boundCount = sp ? 0 : (parsed.bounds || []).length, seqCount = (parsed.sequences || []).length, raceCount = (parsed.races || []).length;
    const waterIn = sp ? (parsed.waters || []).length : 0, vegIn = sp ? (parsed.vegRemoved || []).reduce((n, r) => n + (r.faces?.length || 0), 0) : 0;
    // the sky and weather (Singleplayer): a timecyc.dat, or the changes of another project
    const skyIn = sp ? (parsed.timecycFile ? 1 : skyCount(makeTimecyc(parsed.timecyc))) : 0;
    const zoneRead = sp && parsed.gameZoneFiles?.length && zonesBaseNow() ? zonesFromFiles(parsed.gameZoneFiles, zonesBaseNow()) : null;
    const zonesIn = sp ? zonesCount(importedZones(parsed)) : 0;
    const zoneNotes = (zoneRead?.refused || []).map(r => t('{0} não serve para o San Andreas: {1}.', r.name.split('/').pop(), zoneWhy(r.why)));
    // the radar (Singleplayer): squares from radar files, or the radar of another project
    const radar = sp ? radarCount(parsed) : { squares: 0, settings: false }, radarIn = radar.squares + (radar.settings ? 1 : 0);
    if (sp && parsed.radarFiles?.length && !parsed.radarRead?.tiles.size) zoneNotes.push(t('Nenhum quadrado do radar nesses arquivos.'));
    if (sp) zoneNotes.push(...(parsed.radarRead?.notes || []));
    takeRefPics(parsed.refPics);
    const refIn = makeRefImages(parsed.refImages).length, mediaIn = normalizeMedia(parsed.media).paths.length;
    const total = mediaIn + refIn + radarIn + zonesIn + skyIn + spExtra + areaCount + boundCount + seqCount + raceCount + waterIn + vegIn + objs.length + (parsed.vehicles || []).length + actors.length + (parsed.removed || []).length + cams + labels.length + pickups.length + gangZones.length + checkpoints.length + mapIcons.length + textDraws.length;
    const parts = sp ? [plural(objs.length, 'objeto', 'objetos'), plural(mats - texts, 'textura trocada', 'texturas trocadas'), plural((parsed.vehicles || []).length, 'veículo', 'veículos'), plural(actors.length, 'NPC', 'NPCs'), plural(pickups.length, 'pickup', 'pickups'), plural((parsed.removed || []).length, 'objeto removido', 'objetos removidos')]
      : [plural(objs.length, 'objeto', 'objetos'), plural(mats - texts, 'textura trocada', 'texturas trocadas'), plural(texts, 'texto', 'textos'),
      plural((parsed.vehicles || []).length, 'veículo', 'veículos')];
    if (!sp && actors.length) parts.push(plural(actors.length, 'actor', 'actors'));
    if (!sp && parsed.doors?.length) parts.push(plural(parsed.doors.length, 'entrada e saída', 'entradas e saídas'));
    if (sp) {
      if (parsed.spawns?.length) parts.push('1 local de spawn');
      if (parsed.doors?.length) parts.push(plural(parsed.doors.length, 'entrada e saída', 'entradas e saídas'));
      if (parsed.customModels?.length) parts.push(plural(parsed.customModels.length, 'modelo próprio', 'modelos próprios'));
      if (parsed.retex?.length) parts.push(plural(parsed.retex.length, 'textura trocada no mapa todo', 'texturas trocadas no mapa todo'));
      const gd = Object.keys(parsed.handling || {}).length + Object.keys(parsed.weapons || {}).length + Object.keys(parsed.drawDist || {}).length;
      if (gd) parts.push(plural(gd, 'ajuste de dados do jogo', 'ajustes de dados do jogo'));
      if (roads) parts.push(plural(roads, 'mudança no trânsito', 'mudanças no trânsito'));
      if (skyIn && skyIn === total) parts.length = 0;            // (a timecyc.dat alone: no list of things it does not have)
      if (parsed.timecycFile) parts.push(t('o céu e o clima de {0} climas em {1} horários', 23, 8));
      else if (skyIn) parts.push(t('horários do céu e do clima mudados: {0}', skyIn));
      if (zonesIn && zonesIn === total) parts.length = 0;        // (zone files alone: no list of things they do not have)
      if (zonesIn) parts.push(t('mudanças nas zonas do jogo: {0}', zonesIn));
      if (radarIn && radarIn === total) parts.length = 0;        // (radar pictures alone)
      if (radar.squares) parts.push(t('quadrados do radar: {0}', radar.squares));
      else if (radar.settings) parts.push(t('os ajustes do radar e do mapa do menu'));
    }
    if (labels.length) parts.push(plural(labels.length, 'texto 3D', 'textos 3D'));
    if (pickups.length) parts.push(plural(pickups.length, 'pickup', 'pickups'));
    if (gangZones.length) parts.push(plural(gangZones.length, 'gangzone', 'gangzones'));
    if (checkpoints.length) parts.push(plural(checkpoints.length, 'checkpoint', 'checkpoints'));
    if (mapIcons.length) parts.push(plural(mapIcons.length, 'mapicon', 'mapicons'));
    if (textDraws.length) parts.push(plural(textDraws.length, 'textdraw', 'textdraws'));
    if (areaCount) parts.push(plural(areaCount, 'área', 'áreas'));
    if (boundCount) parts.push(plural(boundCount, 'limite do mundo', 'limites do mundo'));
    if (seqCount) parts.push(plural(seqCount, 'sequência', 'sequências'));
    if (raceCount) parts.push(plural(raceCount, 'corrida', 'corridas'));
    if (waterIn) parts.push(t('mudanças na água: {0}', waterIn));
    if (vegIn) parts.push(plural(vegIn, 'trecho de vegetação removido', 'trechos de vegetação removidos'));
    if (!sp) parts.push(plural((parsed.removed || []).length, 'objeto removido', 'objetos removidos'), plural(cams, 'câmera', 'câmeras'));
    if (refIn) parts.push(plural(refIn, 'imagem de referência', 'imagens de referência'));
    if (mediaIn) parts.push(plural(mediaIn, 'caminho do vídeo', 'caminhos do vídeo'));
    summary.innerHTML = total
      ? `<div><span class="tag">${esc(parsed.format)}</span> Encontrei ${parts.map(p => `<b>${p}</b>`).join(', ')}.</div>
         ${withOwn ? `<div class="warn">${esc(t('Objetos com modelos próprios desse projeto: {0}. Os modelos vêm junto quando o editor os tem em outro projeto ou no catálogo; senão, o objeto aparece só como contorno tracejado.', withOwn))}</div>` : ''}
         ${unknown ? `<div class="warn">${plural(unknown, 'objeto usa', 'objetos usam')} modelos que não existem no seu jogo (aparecem só como contorno tracejado).</div>` : ''}
         ${sp && parsed.unknownModels ? `<div class="warn">${plural(parsed.unknownModels, 'objeto usa', 'objetos usam')} modelos que não existem no jogo original e foram ignorados.</div>` : ''}
         ${sp && parsed.ignored?.length ? `<div class="warn">Sem suporte no Singleplayer, ignorado: ${parsed.ignored.join(', ')}.</div>` : ''}
         ${parsed.notes.map(n => `<div class="warn">${esc(n)}</div>`).join('')}${sp ? [...skyNotes(parsed), ...zoneNotes].map(n => `<div class="warn">${esc(n)}</div>`).join('') : ''}`
      : sp && (parsed.timecycWhy || zoneNotes.length) ? [...skyNotes(parsed), ...zoneNotes].map(n => `<div class="warn">${esc(n)}</div>`).join('')
      : (parsed.notes.length ? parsed.notes.map(n => `<div class="warn">${esc(n)}</div>`).join('') : ($('#importText').value.trim() || fileBytes ? 'Não encontrei nenhum mapa nesse conteúdo.' : ''));
    $('#importGo').disabled = !total;
  };
  const analyzeBytes = async (bytes, name) => {
    summary.textContent = 'Analisando';
    try {
      parsed = await importAny(bytes, { filename: name, gd: app.gd, readSqlite });
      // a carriage is made only behind its train (editor/trains.js): one alone never goes into a project
      parsed.vehicles = (parsed.vehicles || []).filter(v => !isCarriage(v.model));
      // The objects of SA-MP: without SA-MP in the game folder they are not loaded; with it, a Singleplayer project takes them as mod objects
      const sampLost = sampMissing(parsed.objects, app.gd, parsed.sampSkipped || 0);
      const sampMod = app.project.mode === 'sp' && sampInstalled(app.gd) ? parsed.objects.filter(o => isSampModel(app.gd.models.get(o.model))).length : 0;
      if (app.project.mode === 'sp') parsed = toSingleplayerImport(parsed);
      if (app.project.mode === 'sp' && (parsed.gameZoneFiles?.length || parsed.gameZones)) await zonesBase();
      if (app.project.mode === 'sp' && parsed.radarFiles?.length) parsed.radarRead = await readRadarFiles(parsed.radarFiles);
      if (sampLost) parsed.notes = [...(parsed.notes || []), t('Objetos do SA-MP não carregados porque o SA-MP não está instalado: {0}.', sampLost)];
      if (sampMod) parsed.notes = [...(parsed.notes || []), t('Objetos do SA-MP carregados como objetos do mod: {0}.', sampMod)];
    }
    catch (err) { parsed = null; summary.textContent = `Não consegui ler esse arquivo: ${err.message}`; return; }
    show();
  };
  let typingTimer;
  $('#importText').addEventListener('input', () => {
    fileBytes = null; fileName = ''; $('#importFileName').textContent = '';
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => analyzeBytes(new TextEncoder().encode($('#importText').value), ''), 250);
  });
  const takeFile = async (f) => {
    if (!f) return;
    fileBytes = new Uint8Array(await f.arrayBuffer());
    fileName = f.name;
    $('#importFileName').textContent = `${f.name} (${(f.size / 1024).toFixed(1)} KB)`;
    $('#importText').value = '';
    await analyzeBytes(fileBytes, fileName);
  };
  $('#importFile').addEventListener('change', async (e) => { await takeFile(e.target.files[0]); e.target.value = ''; });
  const drop = $('#importDrop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); takeFile(e.dataTransfer.files[0]); });
  // Dropping a file anywhere in the window also opens the import
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (dlg.open || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    open(); takeFile(e.dataTransfer.files[0]);
  });
  const open = () => {
    parsed = null; fileBytes = null; $('#importText').value = ''; $('#importFileName').textContent = '';
    // Replace and merge always start unchecked: the choice applies only to that import
    for (const id of ['#importReplace', '#importMerge']) { const c = $(id); if (c) c.checked = false; }
    show(); if (!dlg.open) dlg.showModal();
  };
  $('#btnImport').onclick = () => { open(); $('#importText').focus(); };
  importWindow.read = async (file, how = '') => {
    open();
    try {
      await takeFile(file);
      const said = summary.innerText.trim();
      if ($('#importGo').disabled || !how) return { ok: !$('#importGo').disabled, said };
      $('#importReplace').checked = how === 'replace'; $('#importMerge').checked = how === 'add';
      await $('#importGo').onclick();
      return { ok: !dlg.open, said };
    } finally { if (dlg.open) dlg.close(); }
  };
  // Replace and merge do not work together: checking one unchecks the other
  const optReplace = $('#importReplace'), optMerge = $('#importMerge');
  if (optReplace && optMerge) {
    optReplace.addEventListener('change', () => { if (optReplace.checked) optMerge.checked = false; });
    optMerge.addEventListener('change', () => { if (optMerge.checked) optReplace.checked = false; });
  }
  $('#importGo').onclick = async () => {
    if (!parsed) return;
    const replace = $('#importReplace').checked;
    const merge = !replace && $('#importMerge')?.checked;
    const projName = parsed.name || (fileName ? fileName.replace(/\.[^/.]+$/, '').trim() : '');
    // Neither replace nor merge: the current project is saved and closed and the import becomes a new project.
    // Merge: the items go into the open project, which keeps the name and header it already had.
    if (!replace && !merge) {
      $('#importGo').disabled = true;
      try { await switchTo(new Project(await uniqueName(projName || 'Mapa importado'))); }
      catch (err) { toast(err.message, 'error', 6000); return; }
      finally { $('#importGo').disabled = false; }
    }
    const project = app.project, ed = app.editor, radarWas = app.project.mode === 'sp' ? radarSetTiles(app.project.radar) : 0;
    // Deep copy: what was read stays intact (it can be imported again) and nothing is shared
    const clone = (o) => JSON.parse(JSON.stringify(o));
    const sp = project.mode === 'sp';
    const KIND_LISTS = ['objects', 'vehicles', 'actors', 'removed', 'labels', 'pickups', 'gangZones', 'checkpoints', 'mapIcons', 'textDraws', 'races', 'areas', 'sequences', ...(sp ? ['spawns', 'vegRemoved', 'waters'] : ['bounds'])];
    // A project has at most one spawn point: when merging into one that has it, the one that was there stays
    const kept = (k) => (k === 'spawns' && merge && project.spawns?.length ? [] : (parsed[k] || []));
    const items = prepareImportItems(KIND_LISTS.flatMap(k => kept(k).map(o => ({ ...clone(o), kind: k }))));
    const spParts = { retex: clone(parsed.retex || []), drawDist: clone(parsed.drawDist || {}) };
    adoptModels(parsed.customModels, items, spParts);
    const recs = sp ? {} : fitRecordings(project.recordings, parsed.recordings, items);
    const removeUids = replace ? KIND_LISTS.flatMap(k => (project[k] || []).map(o => o.uid)) : [];
    const header = parsed.pwnHeader || parsed.preservedHeader || '';
    const cams = parsed.cameras ? normalizeCameras(parsed.cameras) : null;
    if (cams && !replace) renameCameras(project, cams, items);
    // A single undo/redo step: items, header, original code and cameras
    project.importItems(`Importar ${plural(items.length, 'item', 'itens')}`, removeUids, items, (p) => {
      if (merge) {
        if (header && !p.pwnHeader) p.pwnHeader = header;
        if (parsed.rawPawn && !p.rawPawn) p.rawPawn = parsed.rawPawn;
      } else {
        if (header) p.pwnHeader = header;
        if (parsed.rawPawn) p.rawPawn = parsed.rawPawn;
      }
      if (replace) p.cameras = normalizeCameras(null);
      if (cams) addCameras(p, cams);
      Object.assign(p.recordings, recs);
      if (sp) importSpExtras(p, { ...parsed, ...spParts }, merge, clone);
      else importDoorList(p, parsed, merge, clone);
      importRefImages(p, parsed);
      importMediaPaths(p, parsed);
    });
    for (const k of sp ? ['doors', 'world'] : ['doors']) project.touch(k); // one undo step for the doors and settings that came
    // The server of the Export window: the one of a project file, or SA-MP for a Pawn script with <a_samp> (importers.js); merging keeps
    // the one of the open project
    if (!sp && !merge && parsed.server && (project.server === 'samp' ? 'samp' : 'omp') !== parsed.server) { project.server = parsed.server; project.touch('server'); }
    // Replace keeps the current project's name (projects are saved by name, so renaming would make another one)
    if (replace) {
      if (parsed.camera) {
        const c = parsed.camera;
        if (typeof c.x === 'number' && typeof c.y === 'number' && typeof c.z === 'number') {
          app.vp?.fly?.setPose(new THREE.Vector3(c.x, c.y, c.z), c.yaw || 0, c.pitch || 0);
        }
      }
    }
    if (cams || replace) { project.touch('cameras'); app.emit('project', project); }
    dlg.close();
    if (!items.length && sp && (parsed.gameZoneFiles?.length || parsed.gameZones) && !(parsed.timecycFile || parsed.timecyc)) toast(t('Zonas do jogo importadas. Mudanças no projeto: {0}.', zonesCount(project.gameZones)));
    else if (!items.length && sp && radarCount(parsed).squares && !(parsed.timecycFile || parsed.timecyc)) toast(t('Quadrados do radar importados: {0}', replace ? radarCount(parsed).squares : radarSetTiles(project.radar) - radarWas));
    else if (!items.length && sp && (parsed.timecycFile || parsed.timecyc)) toast(t('Céu e clima importado. Horários diferentes do original: {0}.', skyCount(project.timecyc)));
    else toast(plural(items.length, 'item importado', 'itens importados') + ` (${parsed.format})`);
    const placed = [
      ...(parsed.objects || []),
      ...(parsed.vehicles || []),
      ...(parsed.actors || []),
      ...(parsed.labels || []),
      ...(parsed.pickups || []),
      ...(parsed.checkpoints || []),
      ...(parsed.mapIcons || []),
    ];
    // After importing nothing is selected: only the camera goes to the items
    ed.select([]);
    if (placed.length) {
      positionCameraOverProject(project);
    }
    window.__updateUndoButtons?.();
  };
}

// =====================================================================  test in game
// Lines of the file read by the test gamemode (compile-sources/samapstudio.pwn)
// Test server messages in game, in the same order as gMsg in samapstudio.pwn. They go translated
// to the editor's language (MSG|id|text lines); in Portuguese the gamemode already has the text.
const TEST_MESSAGES = [
  'SA Map Studio: teste do mapa.',
  'Comandos: /fly /map /w [clima] /t [hora] /anim /jetpack /v [modelo] /skin [id] /spawn /pos /god /gravar [nome] /weapon [id] [munição]',
  'Modo de voo livre ativado! W/S/A/D para mover, mouse para olhar. Digite /fly para sair.',
  'Modo de voo desativado. Você retornou à posição onde o voo foi ativado.',
  'Animações dos actors sincronizadas e reaplicadas.',
  'Câmera teleportada para o centro do mapa.',
  'Teleportado para o centro do mapa em teste.',
  'Posição: %.4f, %.4f, %.4f Ângulo: %.1f Interior: %d',
  'Use /v [modelo], de 400 a 611.',
  'Uso: /w [0 a 255] (ou /weather, /clima) - Clima atual: %d',
  'ID de clima inválido! Escolha um valor entre 0 e 255.',
  'Clima alterado para %d.',
  'Uso: /t [0-23] [minutos] ou /t HH:MM (ex: /t 12 ou /t 22:30) - Horário atual: %02d:%02d',
  'Horário inválido! Use hora de 0 a 23 e minutos de 0 a 59 (ex: /t 14 ou /t 14:30).',
  'Horário alterado para %02d:%02d.',
  'Reproduzindo Sound ID %d.',
  'Use /som [soundid] para testar um som (ex: /som 1052).',
  'Nenhum checkpoint no mapa atual.',
  'Teleportado para o checkpoint atual.',
  'Comandos do servidor de teste:',
  '  /fly - Alternar voo livre da câmera',
  '  /map - Teleportar ao centro do mapa em teste',
  '  /w [0-255] - Alterar clima (ex: /w 10)',
  '  /t [0-23] [min] - Alterar horário (ex: /t 12 ou /t 22:30)',
  '  /v [modelo] - Criar veículo (ex: /v 411)',
  '  /anim - Ressincronizar animações dos actors',
  '  /jetpack, /spawn, /pos - Utilidades gerais',
  'God mode ativado: vida infinita e veículo sempre consertado. Digite /god para sair.',
  'God mode desativado.',
  '  /god - Vida infinita (de novo: desativa)',
  '  /gravar [nome] - Gravar um trajeto para os NPCs (de novo: para)',
  'Gravando "%s": ande ou dirija e digite /gravar para parar.',
  'Gravação "%s" salva. No editor, importe-a no NPC (Gravações do servidor de teste).',
  'Uso: /gravar [nome] (letras, números e _)',
  '  /weapon [id] [munição] - Pegar uma arma (ex: /weapon 31 500)',
  'Uso: /weapon [1 a 46] [munição] (ex: /weapon 24 200)',
  'Arma %d com %d balas.',
  '  /skin [0-311] - Trocar a skin do jogador (ex: /skin 0)',
  'Uso: /skin [0 a 311] (ex: /skin 0) - Skin atual: %d',
  'Skin inválida! Escolha um valor entre 0 e 311, menos 74.',
  'Skin trocada para %d.',
];

// A text in a line of the map file (one line for each item): the gamemode turns the \n back into a line break and the \\ into one bar
const lineText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/\r/g, '');

function signed(v) { return parseColor(v) | 0; }
// The own models the map uses as the test server needs them (files and AddSimpleModel line)
export const testModels = (project) => (project.mode === 'sp' ? [] : mpModelsInUse(project)).map(m => {
  const mine = heldFiles(m.asset);                                       // (of a draft of the AI: its files are only in memory, and go along)
  return { asset: m.asset, name: mpFileName(m), line: addSimpleModelLine(m), dff: m.dff, txd: m.txd, ...(mine ? { files: { dff: toBase64(new Uint8Array(mine.dff)), txd: mine.txd ? toBase64(new Uint8Array(mine.txd)) : '' } } : {}) };
});

// server: the kind of the test server ('omp', or 'samp' for a SA-MP 0.3.7 or 0.3.DL server): on SA-MP the open.mp NPCs are actors
export function mapLines(project, spawn, env, center, useStreamer = false, server = 'omp') {
  const clean = (s) => String(s ?? '').replace(/[|\r\n]/g, ' ');
  // own models (AddSimpleModel): the objects and textures take the negative id and the file name
  const own = new Map(project.mode === 'sp' ? [] : (project.customModels || []).filter(m => m.mpId).map(m => [m.id, m]));
  const mid = (id) => (own.has(id) ? mpModelId(own.get(id)) : id);
  const lines = [
    `X|${useStreamer ? 1 : 0}`,
    `S|${spawn.x.toFixed(4)}|${spawn.y.toFixed(4)}|${spawn.z.toFixed(4)}|${spawn.a.toFixed(2)}|${spawn.interior}|${spawn.world}|${spawn.fly ? 1 : 0}|${spawn.god ? 1 : 0}|${Math.max(0, spawn.skin | 0)}`
  ];
  if (env) lines.push(`E|${env.weather}|${env.hour}|${env.minute}|${env.pedAnims === false ? 0 : 1}`);
  if (center) lines.push(`C|${center.x.toFixed(4)}|${center.y.toFixed(4)}|${center.z.toFixed(4)}`);
  if (getLanguage() !== 'pt') {
    TEST_MESSAGES.forEach((m, i) => {
      const lead = m.match(/^\s*/)[0];
      const text = gameText(t(m.trim())) ?? tFallback(m.trim());
      lines.push(`MSG|${i}|${clean(lead + text)}`);
    });
  }
  const allProjects = [project, ...(app.editor?.extraProjects ? [...app.editor.extraProjects.values()].map(e => e.project) : [])];
  const objUidToIdx = new Map();
  const vehUidToIdx = new Map();
  let objIdx = 0;
  let vehIdx = 0;
  // Objects an open.mp NPC surfs on: server objects (field 9 = 1), also with the Streamer
  const surfObjs = new Set(allProjects.flatMap(p => projectNpcs(p, server)).filter(a => a.npc.surf?.type === 'object').map(a => a.npc.surf.uid));
  for (const p of allProjects) {
    const moving = new Set(testRoutes(p));
    for (const o of p.objects || []) {
      objUidToIdx.set(o.uid, objIdx);
      lines.push(`O|${mid(o.model)}|${o.x.toFixed(5)}|${o.y.toFixed(5)}|${o.z.toFixed(5)}|${o.rx.toFixed(4)}|${o.ry.toFixed(4)}|${o.rz.toFixed(4)}|${(o.drawDist > 0 ? o.drawDist : 300).toFixed(1)}${surfObjs.has(o.uid) ? '|1' : ''}`);
      for (const m of o.materials || []) {
        if (own.get(m.model)?.missing && !isText(m)) continue;
        if (isText(m)) lines.push(`T|${objIdx}|${m.index}|${m.size}|${m.fontSize}|${m.bold ? 1 : 0}|${signed(m.fontColor)}|${signed(m.backColor)}|${m.align}|${clean(m.font)}|${lineText(m.text)}`);
        else lines.push(`M|${objIdx}|${m.index}|${keepsTexture(m) ? -1 : mid(m.model)}|${clean(keepsTexture(m) ? 'none' : (own.has(m.model) ? mpFileName(own.get(m.model)) : m.txd))}|${clean(keepsTexture(m) ? 'none' : m.texture)}|${signed(m.color)}`);
      }
      if (isGate(o)) lines.push(gateTestLine(o, objIdx));
      else if (moving.has(o)) lines.push(...routeTestLines(o, objIdx, 'mp'));    // (in the order of areaPawn.js testRoutes)
      objIdx++;
    }
    for (const r of removalLines(p)) lines.push(`R|${r.model}|${r.x.toFixed(4)}|${r.y.toFixed(4)}|${r.z.toFixed(4)}|${(r.radius ?? 0.25).toFixed(2)}`);
    for (const v of p.vehicles || []) {
      vehUidToIdx.set(v.uid, vehIdx);
      lines.push(`V|${v.model}|${v.x.toFixed(4)}|${v.y.toFixed(4)}|${v.z.toFixed(4)}|${trainAngle(v).toFixed(2)}|${v.color1}|${v.color2}`);
      if (v.paintjob !== undefined && v.paintjob !== null && v.paintjob >= 0) {
        lines.push(`VP|${vehIdx}|${v.paintjob}`);
      }
      for (const c of (v.components || [])) {
        lines.push(`VC|${vehIdx}|${c}`);
      }
      vehIdx++;
    }
    // Objects attached to vehicles (AttachObjectToVehicle) and to objects (AttachObjectToObject)
    // (the objects of a group that goes with a route are attached to it: see moveRoute.js groupAttachments)
    const groupAtt = groupAttachments(p);
    for (const it of p.objects || []) {
      const o = groupAtt.has(it.uid) ? { ...it, attach: groupAtt.get(it.uid) } : it;
      if (!o.attach || !o.attach.to) continue;
      const cIdx = objUidToIdx.get(o.uid);
      if (cIdx === undefined) continue;
      if (vehUidToIdx.has(o.attach.to)) {
        const vIdx = vehUidToIdx.get(o.attach.to);
        lines.push(`AV|${cIdx}|${vIdx}|${(o.attach.ox || 0).toFixed(4)}|${(o.attach.oy || 0).toFixed(4)}|${(o.attach.oz || 0).toFixed(4)}|${(o.attach.rx || 0).toFixed(2)}|${(o.attach.ry || 0).toFixed(2)}|${(o.attach.rz || 0).toFixed(2)}`);
      } else if (objUidToIdx.has(o.attach.to)) {
        const pIdx = objUidToIdx.get(o.attach.to);
        lines.push(`AO|${cIdx}|${pIdx}|${(o.attach.ox || 0).toFixed(4)}|${(o.attach.oy || 0).toFixed(4)}|${(o.attach.oz || 0).toFixed(4)}|${(o.attach.rx || 0).toFixed(2)}|${(o.attach.ry || 0).toFixed(2)}|${(o.attach.rz || 0).toFixed(2)}|${o.attach.syncRot ?? 1}`);
      }
    }
    for (const a of p.actors || []) {
      if (a.npc && server !== 'samp') continue; // open.mp NPC: created by the NPC side script
      const animStr = a.anim && a.anim.lib && a.anim.name
        ? `${clean(a.anim.lib)}|${clean(a.anim.name)}|${(a.anim.delta ?? 4.1).toFixed(1)}|${(a.anim.loop ?? 1) ? 1 : 0}|${a.anim.lockx ? 1 : 0}|${a.anim.locky ? 1 : 0}|${a.anim.freeze ? 1 : 0}|${a.anim.time ?? 0}`
        : '|||||||';
      lines.push(`A|${a.skin ?? 0}|${a.x.toFixed(4)}|${a.y.toFixed(4)}|${a.z.toFixed(4)}|${((a.rz % 360 + 360) % 360).toFixed(2)}|${a.world ?? 0}|${a.invulnerable ? 1 : 0}|${animStr}`);
    }
    for (const l of p.labels || []) {
      const colorInt = signed(l.color);
      lines.push(`L|${l.x.toFixed(4)}|${l.y.toFixed(4)}|${l.z.toFixed(4)}|${(l.drawDist || 50).toFixed(1)}|${colorInt}|${l.world ?? 0}|${l.testLOS ? 1 : 0}|${lineText(l.text)}`);
    }
    for (const pk of p.pickups || []) {
      lines.push(`P|${pk.model}|${pk.type ?? 1}|${pk.x.toFixed(4)}|${pk.y.toFixed(4)}|${pk.z.toFixed(4)}|${pk.world ?? -1}`);
    }
    for (const gz of p.gangZones || []) {
      const colorInt = signed(gz.color);
      const minx = gz.minx ?? gz.minX ?? 0;
      const miny = gz.miny ?? gz.minY ?? 0;
      const maxx = gz.maxx ?? gz.maxX ?? 0;
      const maxy = gz.maxy ?? gz.maxY ?? 0;
      lines.push(`G|${minx.toFixed(4)}|${miny.toFixed(4)}|${maxx.toFixed(4)}|${maxy.toFixed(4)}|${colorInt}`);
    }
    const raceUids = new Set((p.races || []).map(r => r.uid)); // the points of the races are in the races script (gameScript)
    for (const cp of p.checkpoints || []) {
      if (raceUids.has(cp.route)) continue;
      const isRace = cp.cpKind === 'race' ? 1 : 0;
      const type = cp.type ?? 0;
      const size = cp.size || (isRace ? 4.0 : 3.0);
      const nx = cp.nextx ?? cp.x;
      const ny = cp.nexty ?? (cp.y + 10);
      const nz = cp.nextz ?? cp.z;
      lines.push(`CP|${isRace}|${type}|${cp.x.toFixed(4)}|${cp.y.toFixed(4)}|${cp.z.toFixed(4)}|${nx.toFixed(4)}|${ny.toFixed(4)}|${nz.toFixed(4)}|${size.toFixed(2)}`);
    }
    // Each icon in its own slot, the same ones the export uses (two icons in one slot: the last one replaced the other)
    const miSlots = mapIconSlots(p.mapIcons || []);
    (p.mapIcons || []).forEach((mi, miIdx) => {
      const colorInt = signed(mi.color ?? 0xFF0000FF);
      lines.push(`MI|${miSlots[miIdx]}|${mi.x.toFixed(4)}|${mi.y.toFixed(4)}|${mi.z.toFixed(4)}|${mi.type ?? 0}|${colorInt}|${mi.style ?? 0}`);
    });
    // Order of the D lines: the DF lines (TextDrawFX effect) say which TextDraw has the effect, after every D line
    const plainTds = (p.textDraws || []).filter(t => t.type !== 'progress');
    const fxLines = [];
    let tdIdx = 0;
    for (const td of p.textDraws || []) {
      if (td.type === 'progress') {
        const f = (v) => (+v || 0).toFixed(4);
        lines.push(`B|${f(td.x)}|${f(td.y)}|${f(td.pbWidth)}|${f(td.pbHeight)}|${signed(td.color ?? 0xFF1C1CFF)}|${f(td.pbMax)}|${f(td.pbValue)}|${td.pbDir | 0}|${f(fitPbBorder(td.pbBorder, td.pbWidth, td.pbHeight))}|${td.pbBlink ? 1 : 0}|${clampPbBlinkInterval(td.pbBlinkInterval)}|${clampPbBlinkDuration(td.pbBlinkDuration)}|${signed(td.pbBlinkColor || 0)}|${signed(td.pbBorderColor || 0)}|${signed(td.pbBlinkBorderColor || 0)}|${td.pbStyle | 0}|${td.pbSegments || 24}|${td.pbAutoFill ? 1 : 0}|${f(td.pbAutoFillMax ?? td.pbMax)}|${f(clampPbSegmentScale(td.pbSegmentScale))}`
          // Progress Bar Plus: minimum, gradient, smooth change and label (the label text goes last, it may have a |)
          + `|${f(pbMinOf(td))}|${td.pbGradient ? 1 : 0}|${signed(td.pbGradEmpty ?? 0)}|${signed(td.pbGradMid ?? 0)}|${signed(td.pbGradFull ?? 0)}|${td.pbGradInverted ? 1 : 0}`
          + `|${td.pbLerp && !td.pbAutoFill ? 1 : 0}|${f(td.pbLerpFrom)}|${clampPbLerpMs(td.pbLerpMs)}`
          + `|${td.pbLabel ? 1 : 0}|${signed(td.pbLabelColor ?? 0xFFFFFFFF)}|${td.pbLabelAlign || 2}|${td.pbLabelFont ?? 1}|${f(td.pbLabelScaleX)}|${f(td.pbLabelScaleY)}|${f(td.pbLabelOffX)}|${f(td.pbLabelOffY)}|${td.pbLabelFollow ? 1 : 0}|${td.pbLabelOrient | 0}|${lineText(clampPbLabelText(td.pbLabelText) || PB_LABEL_DEFAULT)}`);
        continue;
      }
      const n = textDrawNative(td);
      const hasRot = Boolean(td.previewRotX || td.previewRotY || td.previewRotZ);
      const rotX = (n.font === 5 && !hasRot) ? -16.0 : (td.previewRotX || 0);
      const rotY = (n.font === 5 && !hasRot) ? 0.0 : (td.previewRotY || 0);
      const rotZ = (n.font === 5 && !hasRot) ? -55.0 : (td.previewRotZ || 0);
      const f = (v) => (+v || 0).toFixed(4);
      lines.push(`D|${f(td.x)}|${f(td.y)}|${n.font}|${f(n.letterSizeX)}|${f(n.letterSizeY)}|${f(n.textSizeX)}|${f(n.textSizeY)}|${signed(n.color)}|${signed(n.boxColor)}|${signed(n.backgroundColor)}|${n.outline}|${n.shadow}|${n.align}|${n.useBox}|${n.proportional}|${td.selectable ? 1 : 0}|${td.previewModel ?? 0}|${rotX.toFixed(2)}|${rotY.toFixed(2)}|${rotZ.toFixed(2)}|${(td.previewZoom || 1.0).toFixed(2)}|${td.previewColor1 ?? 1}|${td.previewColor2 ?? 1}|${lineText(n.text)}`);
      const fx = tdfxMapLine(td, tdIdx, n.text, lineText, (uid) => plainTds.findIndex(t => t.uid === uid), server);
      if (fx) fxLines.push(fx);
      tdIdx++;
    }
    lines.push(...fxLines);
  }
  return lines.join('\n') + '\n';
}

// open.mp NPCs of the test: the exported NPC code of all the open projects, compiled by the server as a side script.
// The indexes of the vehicles and objects are the ones of mapLines (the gamemode gives their ids in server variables).
export function npcTestPayload(project, server = 'omp') {
  const allProjects = [project, ...(app.editor?.extraProjects ? [...app.editor.extraProjects.values()].map(e => e.project) : [])];
  const npcs = allProjects.flatMap(p => projectNpcs(p, server));
  if (!npcs.length) return null;
  const testVeh = new Map(), testObj = new Map(), vehModel = new Map();
  let oi = 0, vi = 0;
  for (const p of allProjects) {
    for (const o of p.objects || []) testObj.set(o.uid, oi++);
    for (const v of p.vehicles || []) { testVeh.set(v.uid, vi++); vehModel.set(v.uid, v.model); }
  }
  const vehIdx = new Map(), objIdx = new Map();
  const addV = (uid) => { if (uid && testVeh.has(uid) && !vehIdx.has(uid)) vehIdx.set(uid, vehIdx.size); };
  for (const a of npcs) {
    const n = a.npc;
    addV(n.vehicle?.uid);
    if (n.surf?.type === 'vehicle') addV(n.surf.uid);
    if (n.surf?.type === 'object' && testObj.has(n.surf.uid) && !objIdx.has(n.surf.uid)) objIdx.set(n.surf.uid, objIdx.size);
    for (const pt of n.points) for (const ac of pt.acts) addV(ac.veh);
  }
  const recordings = {};
  for (const p of allProjects) Object.assign(recordings, p.recordings || {});
  return { script: npcTestScript(npcs, { vehIdx, vehModel, objIdx, testVeh, testObj }), count: npcs.length, recordings };
}

// Where the player starts in the test, as the Test window has it now (the Diagnosis: limits of the world that leave it out)
export function testSpawn() {
  const kind = document.querySelector('input[name="testSpawn"]:checked')?.value || 'camera';
  try { return { ...spawnPoint(kind), interior: Math.max(0, +($('#testInterior')?.value) | 0) }; } catch { return null; }
}
export const spawnPoint = (kind) => markFar(startAt(kind));
function startAt(kind) {
  const ed = app.editor, cam = app.vp.camera;
  const yaw = app.vp.fly.yaw;
  // SA-MP angle: 0 = north (+Y), increases counterclockwise
  const a = (((yaw * 180 / Math.PI) - 90) % 360 + 360) % 360;
  // (the water is a surface too: the player starts on it, not on the floor of the sea)
  const down = (x, y, zTop, wet = zTop) => {
    const rc = new THREE.Raycaster(new THREE.Vector3(x, y, zTop), new THREE.Vector3(0, 0, -1), 0, 1500);
    rc.camera = cam;
    const hit = rc.intersectObjects([ed.root, ...app.streamer.pickables()], true).find(h => !h.object.userData.noPick && !h.object.isSprite && !h.object.userData.isLabel && !h.object.userData.isPickup && h.object.visible);
    const water = app.vp.water?.levelUnder(x, y, wet) ?? null;
    return water !== null && (!hit || water > hit.point.z) ? water + 1.0 : hit ? hit.point.z + 1.0 : null;
  };
  if (kind === 'selection') {
    const s = ed.selectedItems()[0];
    if (s) { const z = down(s.item.x, s.item.y, s.item.z + 50, s.item.z + 1); return { x: s.item.x, y: s.item.y, z: z ?? s.item.z + 2, a }; }
    if (ed.worldSel) { const w = ed.worldSel; const z = down(w.x, w.y, w.z + 50); return { x: w.x, y: w.y, z: z ?? w.z + 2, a }; }
  }
  const totalSpatial = (app.project.objects?.length || 0) + (app.project.vehicles?.length || 0) +
    (app.project.actors?.length || 0) + (app.project.labels?.length || 0) + (app.project.pickups?.length || 0);
  if (kind === 'center' && totalSpatial > 0) {
    const c = projectCenter(app.project);
    const z = down(c.x, c.y, c.z + 200);
    return { x: c.x, y: c.y, z: z ?? c.z + 2, a };
  }
  // Ground point at the center of the screen
  const center = new THREE.Raycaster();
  center.setFromCamera(new THREE.Vector2(0, 0), cam);
  const land = app.vp.raycast(new THREE.Vector2(0, 0), [ed.root, ...app.streamer.pickables()], 600);
  center.far = land?.distance ?? 600;
  const hit = app.vp.water?.hit(center) || land;
  if (hit) return { x: hit.point.x, y: hit.point.y, z: (down(hit.point.x, hit.point.y, hit.point.z + 3) ?? hit.point.z + 1), a };
  const z = down(cam.position.x, cam.position.y, cam.position.z);
  return { x: cam.position.x, y: cam.position.y, z: z ?? cam.position.z, a };
}

export function setupTest() {
  const dlg = $('#dlgTest');
  const saved = store.get('test', {});
  // The Streamer plugin became the default: turned on once for those who had the old default (off) saved
  if (!store.get('testStreamerOn', false)) { saved.streamer = true; store.set('testStreamerOn', true); }
  if (saved.spawn) {
 const r = $(`input[name="testSpawn"][value="${saved.spawn}"]`); if (r) r.checked = true; }
  $('#testFly').checked = saved.fly === true;
  if ($('#testPedAnims')) $('#testPedAnims').checked = saved.pedAnims ?? true;
  if ($('#testStreamer')) $('#testStreamer').checked = saved.streamer ?? true;
  if ($('#testGod')) $('#testGod').checked = saved.god ?? true;
  if (saved.launch !== undefined) $('#testLaunch').checked = saved.launch;
  if (saved.weather !== undefined && $('#testWeather')) $('#testWeather').value = Math.max(0, Math.min(45, saved.weather));
  else if ($('#testWeather')) $('#testWeather').value = 10;
  showWeathers();
  if (saved.time && $('#testTime')) $('#testTime').value = saved.time;
  else if ($('#testTime')) $('#testTime').value = '10:00';
  let info = null, poll = null;
  // Client of the test: the SA-MP of the GTA folder, the installed one or other GTA folders the user added. The SA-MP version can be
  // another one than the folder's own: the game of the folder then opens with the samp.dll of that version, kept by the editor.
  const clientLabel = (c) => {
    const ver = c.version === '?' ? t('versão desconhecida') : (c.version || t('sem samp.dll'));
    if (c.kind === 'game') return t('SA-MP da pasta do jogo ({0})', ver);
    if (c.kind === 'installed') return t('SA-MP instalado ({0})', ver);
    return t('Outra pasta: {0} ({1})', String(c.folder || '').split(/[\\/]/).pop(), ver);
  };
  const clientNotes = (i) => {
    const c = (i.clients || []).find(x => x.id === i.clientId);
    const w = (s) => `<span class="warn">${esc(s)}</span>`;
    const notes = i.clientError ? [w(i.clientError)] : [];
    if (!c) return notes;
    const version = i.sampVersion || c.version || '';
    const models = testModels(app.project).length;
    const known = version && version !== '?';
    const dl = /^0\.3\.DL/i.test(version);
    if (models && i.serverKind === 'samp') notes.push(w(t('O servidor SA-MP 0.3.7 não carrega modelos próprios: no jogo aparece o modelo base de cada um. Use o servidor open.mp ou o SA-MP 0.3.DL.')));
    if (dl && i.serverKind === 'samp') notes.push(w(t('O cliente 0.3.DL não entra no servidor SA-MP 0.3.7. Use o servidor open.mp ou o SA-MP 0.3.DL.')));
    else if (models && known && !dl && i.serverKind !== 'samp') notes.push(w(t('O cliente {0} não baixa modelos próprios: no jogo aparece o modelo base de cada um ({1} no projeto). Para vê-los, use um cliente 0.3.DL.', version, models)));
    if (version === '0.3.7-R1' && app.project.textDraws?.length) notes.push(w(t('O cliente 0.3.7-R1 pode deixar de mostrar parte das TextDraws e barras quando são muitas. As outras versões mostram todas.')));
    return notes;
  };
  // Rebuilt only when the options change: the refresh every few seconds would close an open list. A rebuilt list falls back
  // to its first option (the SA-MP of the game folder), so it keeps what it showed (the choice just made, while it has the
  // focus) or takes the saved one: a version used for the first time changes its option (the path of its samp.dll)
  const fillSelect = (sel, html, value) => {
    const focused = document.activeElement === sel;
    if (sel.dataset.html !== html) {
      const shown = sel.value;
      sel.innerHTML = html; sel.dataset.html = html;
      sel.value = focused && shown ? shown : value;
      if (sel.selectedIndex < 0) sel.value = value;
    } else if (!focused) sel.value = value;
  };
  const showClients = (i) => {
    const sel = $('#testClient');
    if (!sel) return;
    // One list: first the SA-MP of the game folder (or, without it, the installed one), then the other versions, which open
    // the game of that first client with their samp.dll, then the other GTA folders the user added
    const list = i.clients || [];
    const base = list[0];
    const own = base?.version && base.version !== '?' ? base.version : '';
    const opt = (value, title, label) => `<option value="${esc(value)}" title="${esc(title)}">${esc(label)}</option>`;
    const others = base ? (i.sampVersions || []).filter(v => v.version !== own) : [];
    const folders = list.slice(1);
    const html = (base ? opt(base.id, base.path, clientLabel(base)) : '')
      + (others.length ? `<optgroup label="${esc(t('Outras versões do SA-MP'))}">${others.map(v => opt('v:' + v.version, v.path || t('Vem com o editor'), v.version)).join('')}</optgroup>` : '')
      + (folders.length ? `<optgroup label="${esc(t('Outras pastas'))}">${folders.map(c => opt(c.id, c.path, clientLabel(c))).join('')}</optgroup>` : '');
    fillSelect(sel, html || opt('', '', t('Nenhum cliente encontrado')), i.sampVersion ? 'v:' + i.sampVersion : (i.clientId || ''));
    sel.disabled = !list.length;
    $('#testSampAdd').disabled = !base;
    $('#testClientInfo').innerHTML = clientNotes(i).join('<br>');
  };
  const showInfo = (i) => {
    info = i;
    showClients(i);
    $('#testServer').value = i.serverPath || '';
    const notes = [];
    if (i.serverExe && i.builtin) notes.push(`Usando o servidor da pasta <b>test-server</b> do programa (<b>${esc(i.serverExe)}</b>).`);
    else if (i.serverExe) notes.push(`Servidor encontrado: <b>${esc(i.serverExe)}</b>. Ao testar, ele é copiado para a pasta <b>test-server</b> do programa (seu servidor não é alterado).`);
    else notes.push('<span class="warn">Não achei um servidor. Coloque os arquivos do servidor na pasta "test-server" do programa, ou escolha aqui a pasta de um servidor.</span>');
    if (!i.client) notes.push(`<span class="warn">Não achei o samp.exe na pasta do GTA. Instale o cliente multiplayer e conecte em 127.0.0.1:${i.port}.</span>`);
    if (i.error) notes.push(`<span class="warn">${esc(i.error)}</span>`);
    $('#testServerInfo').innerHTML = notes.join('<br>');
    $('#testStop').hidden = !i.running;
    $('#testStatus').textContent = i.running ? `Servidor de teste rodando em 127.0.0.1:${i.port}` : '';
    if (i.log) { $('#testLog').hidden = false; $('#testLog').textContent = i.log; $('#testLog').scrollTop = 1e9; }
    warn();                                                     // (the limit of objects follows the kind of the server)
  };
  // A change sent to the server (client, version, server folder) wins over a refresh that was on its way: that one may have
  // read the choice before it was saved and would put the list back on the old one
  let seq = 0, busy = 0;
  const refresh = async () => {
    if (busy) return;
    const my = ++seq;
    try { const i = await (await fetch('/api/test/info')).json(); if (my === seq && !busy) showInfo(i); } catch { /* servidor fora */ }
  };
  const send = async (url, body) => { busy++; try { return await postJSON(url, body); } finally { busy--; seq++; } };
  const warn = () => {
    const n = app.project.objects?.length || 0;
    const isStreamer = Boolean($('#testStreamer')?.checked);
    const notes = [];
    // the object ids of the test server, starting at 1: 2000 in open.mp, 1000 in SA-MP
    const max = info?.serverKind && info.serverKind !== 'omp' ? 999 : 1999;
    if (n > max && !isStreamer) notes.push(`O teste sem Streamer usa CreateObject, que aceita até ${max} objetos: ${n - max} vão ficar de fora. Ative a opção "Usar plugin Streamer (itens dinâmicos)" para carregar todos.`);
    // everything that goes into the test counts (a project with only races, checkpoints or entrances is not empty)
    const p = app.project;
    const totalAny = ['objects', 'vehicles', 'actors', 'labels', 'pickups', 'gangZones', 'textDraws', 'removed', 'vegRemoved', 'waters', 'checkpoints', 'mapIcons', 'races', 'doors', 'areas', 'bounds', 'sequences']
      .reduce((sum, k) => sum + (p[k]?.length || 0), 0);
    if (!totalAny) notes.push('O projeto ainda está vazio: você vai nascer no ponto escolhido, só com o mapa original.');
    $('#testWarn').innerHTML = notes.map(x => `<span class="warn">${esc(x)}</span>`).join('<br>');
  };
  $('#testStreamer')?.addEventListener('change', warn);
  $('#btnTest').onclick = async () => { warn(); showTestSkin(); dlg.showModal(); await refresh(); };
  // Test in editor (ui/walkTest.js) from the place chosen in Onde começar (spawnPoint gives the middle of the body: the walk wants the feet)
  $('#testWalk').onclick = () => {
    const kind = document.querySelector('input[name="testSpawn"]:checked')?.value || 'camera';
    store.set('test', { ...store.get('test', {}), spawn: kind });
    const s = spawnPoint(kind);
    walkFrom(s && { x: s.x, y: s.y, z: s.z - 1, rz: s.a, far: s.far });
  };
  $('#testBrowse').onclick = async () => showInfo(await send('/api/test/server', { browse: true }));
  $('#testServer').addEventListener('change', async () => showInfo(await send('/api/test/server', { path: $('#testServer').value })));
  $('#testClient')?.addEventListener('change', async (e) => {
    const v = e.target.value;
    const base = (info?.clients || [])[0];
    showInfo(await send('/api/test/client', v.startsWith('v:') ? { id: base?.id || '', version: v.slice(2) } : { id: v }));
  });
  if ($('#testClientAdd')) $('#testClientAdd').onclick = async () => showInfo(await send('/api/test/client', { browse: true }));
  if ($('#testSampAdd')) $('#testSampAdd').onclick = async () => showInfo(await send('/api/test/client', { addVersion: true }));
  $('#testStop').onclick = async () => { showInfo(await send('/api/test/stop', {})); toast('Servidor de teste parado'); };
  dlg.addEventListener('close', () => { clearInterval(poll); poll = null; });
  $('#testGo').onclick = async () => {
    const kind = document.querySelector('input[name="testSpawn"]:checked').value;
    const weather = weatherOf($('#testWeather')?.value);
    const timeVal = $('#testTime')?.value || '10:00';
    const timeParts = timeVal.split(':').map(Number);
    const hour = isNaN(timeParts[0]) ? 10 : Math.max(0, Math.min(23, timeParts[0]));
    const minute = isNaN(timeParts[1]) ? 0 : Math.max(0, Math.min(59, timeParts[1]));
    const streamer = Boolean($('#testStreamer')?.checked);

    const way = gameWay(), launch = !!way.behind || $('#testLaunch').checked;       // (out of sight: this window is not even open)
    if (!way.behind && !await giveWay()) return;                                    // (one server and one game at a time: the ones of the AI, or the ones of the user)
    if (!way.behind) store.set('test', {
      spawn: kind,
      fly: $('#testFly').checked,
      pedAnims: Boolean($('#testPedAnims')?.checked),
      god: Boolean($('#testGod')?.checked),
      streamer,
      launch: $('#testLaunch').checked,
      weather,
      time: timeVal
    });
    if (!way.behind) lentToOther();
    $('#testGo').disabled = true;
    const own = testStart(), sp = own ? { x: own.x, y: own.y, z: own.z + 1, a: 0 } : await onGround(spawnPoint(kind), 1);
    const spawn = { ...sp, interior: own ? own.interior : Math.max(0, +$('#testInterior').value | 0), world: Math.max(0, +$('#testWorld').value | 0), fly: $('#testFly').checked, god: Boolean($('#testGod')?.checked), skin: testSkin() };
    const pedAnims = $('#testPedAnims') ? $('#testPedAnims').checked : true;
    const env = { weather, hour, minute, pedAnims };
    const map = testMap(), center = projectCenter(map);

    $('#testStatus').textContent = 'Preparando o servidor de teste';
    try {
      await refreshNpcStreets([map, ...(app.editor?.extraProjects ? [...app.editor.extraProjects.values()].map(e => e.project) : [])]);
      if (map.vehicles.some(v => TRAIN_ENGINES.has(v.model))) await railsReady();   // the angle of the trains (trainAngle)
      // The kind of the test server, not the server of the export: on SA-MP the open.mp NPCs go as actors (the gamemode leaves out
      // the TextDrawFX effects that move a TextDraw by itself)
      const server = ((info || await (await fetch('/api/test/info')).json())?.serverKind || 'omp') === 'omp' ? 'omp' : 'samp';
      const npc = npcTestPayload(map, server);
      const res = await postJSON('/api/test/start', { map: mapLines(map, spawn, env, center, streamer, server), ...way, launch, streamer,
        npcScript: npc?.script || '', npcCount: npc?.count || 0, recordings: npc?.recordings || {}, pedAnims, models: testModels(map),
        gameScript: testScript(map, { groundZ: await raceGround(map) }) });
      if (way.behind && gameTest() && res.version) gameTest().version = res.version;
      if (!res.ok && way.behind) throw new Error([res.error || t('Não consegui iniciar o teste'), res.log].filter(Boolean).join('\n'));      // (the AI is told, and not the user)
      if (!res.ok) { $('#testStatus').textContent = ''; toast(res.error || 'Não consegui iniciar o teste', 'error', 7000); if (res.log) showInfo({ ...info, log: res.log }); return; }
      if (res.again) {
        $('#testStatus').textContent = t('O jogo aberto volta ao servidor sozinho em alguns segundos.');
        if (!way.behind) toast('O jogo aberto volta ao servidor sozinho em alguns segundos.', 'ok', 8000);
      } else if (res.launchError) {
        $('#testStatus').textContent = `Servidor pronto. Conecte o SA-MP em ${res.address}.`;
        toast(res.launchError, 'error', 8000);
      } else if (res.launched && res.version) {
        $('#testStatus').textContent = t('Abrindo o jogo com o SA-MP {0} em {1}', res.version, res.address);
        if (!way.behind) toast('Abrindo o GTA SA no seu mapa', 'ok', 6000);
      } else {
        $('#testStatus').textContent = res.launched ? `Abrindo o jogo em ${res.address}` : `Servidor pronto. Conecte o SA-MP em ${res.address}.`;
        toast(res.launched ? 'Abrindo o GTA SA no seu mapa' : `Servidor de teste pronto em ${res.address}`, 'ok', 6000);
      }
      // The test opened without the open.mp NPCs: a street node file is missing (the server would stop to download it)
      if (res.npcWarning) toast(res.npcWarning, 'error', 20000);
      await refresh();
      clearInterval(poll);
      poll = dlg.open ? setInterval(refresh, 3000) : null;
    } finally { $('#testGo').disabled = false; }
  };
}
