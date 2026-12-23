// SPDX-License-Identifier: MPL-2.0
// Singleplayer inspector parts: what a NPC carries and does, and what happens when a checkpoint or a pickup is used.
import { app, $, esc, toast, wrapSelect, plural } from './common.js';
import { t } from './i18n.js';
import { showWeathers } from './weather.js';
import { makeAction, makeMenu, menuText, MENU_BAD_CHARS, MENU_MAX, MENU_TEXT_MAX, STAT_RANGE, npcLimit, npcRole, spSkinOk } from '../editor/project.js';
import { NPC_WEAPONS, WEAPONS, optionsHtml } from '../world/spWeapons.js';
import { npcHealth, NPC_HEALTH_MAX, plainLetters } from '../formats/cleo.js';
import { actionInMode, areaActionOk, AREA_ONLY, LASTING } from '../editor/areas.js';
import { seqActionOk } from '../editor/sequences.js';
import { isGate } from '../editor/gates.js';
import { isRoute, routeStops, ROUTE_OPS } from '../editor/moveRoute.js';
import { numStep, bindNumSteps } from './numStep.js';

const isSp = () => app.project?.mode === 'sp';

// ---------------------------------------------------------------------------  NPCs
export function npcSection(a) {
  if (!isSp()) return '';
  const role = a.role || 'neutral';
  const follow = role === 'guard' ? 'Seguir o jogador (corre até ele num raio de 100 m; se ele se afastar, aparece ao lado dele)'
    : 'Perseguir o jogador num raio de 100 m (não entra em interiores e não é teleportado)';
  return `<div class="insp-section"><div class="insp-label">Arma e comportamento</div>
    <label class="field">Arma<select id="npcWeapon">${optionsHtml(NPC_WEAPONS, a.weapon | 0)}</select></label>
    ${a.weapon && !WEAPONS.find(w => w.id === (a.weapon | 0))?.melee ? `<label class="check"><input type="checkbox" id="npcAmmoInf" ${a.ammoInfinite === false ? '' : 'checked'}> Munição infinita</label>
    ${a.ammoInfinite === false ? `<label class="field" title="Quando a munição acaba, a arma é descartada e o NPC luta com as mãos">Munição (a arma é descartada quando acaba)<input type="number" id="npcAmmo" min="1" max="9999" step="1" value="${a.ammo | 0 || 100}"></label>` : ''}` : ''}
    <label class="field">Comportamento
      <select id="npcRole">
        <option value="neutral" ${role === 'neutral' ? 'selected' : ''}>Neutro (fica onde está)</option>
        <option value="guard" ${role === 'guard' ? 'selected' : ''}>Protetor do jogador</option>
        <option value="enemy" ${role === 'enemy' ? 'selected' : ''}>Inimigo do jogador</option>
      </select></label>
    ${a.invulnerable ? '' : `<label class="field" title="Quanto dano o NPC aguenta (100 é a vida normal de um personagem)">Vida (1 a ${NPC_HEALTH_MAX})<input type="number" id="npcHealth" min="1" max="${NPC_HEALTH_MAX}" step="1" value="${npcHealth(a.health)}"></label>`}
    ${a.invulnerable ? '' : `<label class="field">Reaparecer depois de morrer (segundos, 0 = fica morto)<input type="number" id="npcRespawn" min="0" max="36000" step="1" value="${a.respawn | 0}"></label>`}
    ${role === 'neutral' ? '' : `<label class="check"><input type="checkbox" id="npcFollow" ${a.follow ? 'checked' : ''}> ${follow}</label>
    <label class="field">Velocidade ao correr até o jogador<select id="npcRun">
      <option value="fast" ${a.runFast === false ? '' : 'selected'}>Correr rápido</option>
      <option value="normal" ${a.runFast === false ? 'selected' : ''}>Correr normal</option>
    </select></label>
    <label class="field">Velocidade de movimento (100% a 200%)<input type="number" id="npcSpeed" min="100" max="200" step="5" value="${a.speedPct ?? 100}"></label>`}
    <p class="insp-note">${role === 'guard' ? 'Atira em quem ataca, mira ou atira no jogador ou no veículo dele (mesmo sem causar dano), em quem está atirando perto dele e em quem o jogo marca de vermelho contra ele. Personagens da história só quando marcados de vermelho. Sem a opção de seguir, protege o lugar onde está.'
      : role === 'enemy' ? 'Com arma de fogo atira no jogador; sem arma ou com arma branca, bate nele.' : 'Fica parado onde foi colocado, só com a animação, e não reage a nada.'}</p>
    ${role === 'guard' && a.follow ? '<p class="insp-note">Só entra no veículo do jogador depois que ele buzina dentro dele. Outra buzina, ou o jogador descer, faz os protetores descerem.</p>' : ''}
  </div>`;
}

export function bindNpc(a, project, rerender) {
  const set = (label, fn) => { project.updateItems(label, [a.uid], fn); rerender(); };
  const w = $('#npcWeapon');
  if (w) w.onchange = () => set('Alterar arma do NPC', (o) => { o.weapon = parseInt(w.value, 10) || 0; if (o.weapon) o.anim = null; });
  const r = $('#npcRole');
  if (r) r.onchange = () => {
    // Guards and enemies lower how many NPCs the project holds (see npcLimit)
    const roles = project.actors.map(o => (o.uid === a.uid ? r.value : npcRole(o)));
    const limit = npcLimit(roles);
    if (roles.length > limit && limit < npcLimit(project.actors.map(npcRole))) {
      r.value = npcRole(a);
      toast(t('Com esse comportamento o projeto aceita até {0} NPCs, e ele já tem {1}. Remova NPCs antes.', limit, roles.length), 'warn', 7000);
      return;
    }
    set('Alterar comportamento do NPC', (o) => { o.role = r.value; if (r.value === 'neutral') o.follow = false; });
  };
  const hp = $('#npcHealth');
  if (hp) hp.onchange = () => set('Alterar a vida do NPC', (o) => { o.health = npcHealth(hp.value); });
  const rs = $('#npcRespawn');
  if (rs) rs.onchange = () => set('Alterar o reaparecimento do NPC', (o) => { o.respawn = Math.max(0, Math.min(36000, Math.round(parseFloat(rs.value) || 0))); });
  const ai = $('#npcAmmoInf');
  if (ai) ai.onchange = () => set('Alterar a munição do NPC', (o) => { o.ammoInfinite = ai.checked; });
  const am = $('#npcAmmo');
  if (am) am.onchange = () => set('Alterar a munição do NPC', (o) => { o.ammo = Math.max(1, Math.min(9999, Math.round(parseFloat(am.value) || 100))); });
  const rn = $('#npcRun');
  if (rn) rn.onchange = () => set('Alterar a velocidade do NPC', (o) => { o.runFast = rn.value !== 'normal'; });
  const sp = $('#npcSpeed');
  if (sp) sp.onchange = () => set('Alterar a velocidade de movimento do NPC', (o) => { o.speedPct = Math.max(100, Math.min(200, Math.round(parseFloat(sp.value) || 100))); });
  const f = $('#npcFollow');
  if (f) f.onchange = () => set('Alterar o NPC seguir o jogador', (o) => { o.follow = f.checked; });
}

// ---------------------------------------------------------------------------  actions of checkpoints, pickups and areas
// One list for all of them (editor/areas.js says where each one works: ACTION_MODES, AREA_ONLY)
const TYPES = [
  ['none', 'Nenhuma (só o marcador)'], ['message', 'Mostrar uma mensagem'], ['health', 'Curar o jogador'], ['armour', 'Dar colete'],
  ['money', 'Dar dinheiro'], ['weapon', 'Dar uma arma'], ['ammo', 'Máximo de munição para armas equipadas'], ['skills', 'Máximo de skills para todas as armas'], ['wanted', 'Mudar o nível de procurado'],
  ['teleport', 'Teleportar o jogador'], ['vehicle', 'Dar um veículo'], ['repair', 'Consertar o veículo do jogador'], ['nitro', 'Instalar nitro no veículo'],
  ['jetpack', 'Dar um jetpack'], ['save', 'Salvar o jogo'], ['skin', 'Trocar a skin do jogador'], ['weather', 'Mudar o clima'], ['time', 'Mudar a hora'],
  ['explosion', 'Explosão (armadilha)'],
  ['statFat', 'Alterar gordura'], ['statMuscle', 'Alterar músculos'], ['statStamina', 'Alterar stamina'], ['statLung', 'Alterar fôlego'],
  ['statMaxHealth', 'Alterar saúde máxima'], ['statRespect', 'Alterar respeito'], ['statSex', 'Alterar sex appeal'],
  ['hungerOff', 'Remover a fome'],
  ['chat', 'Mensagem no chat'], ['disarm', 'Tirar a arma da mão'], ['proof', 'Invulnerável'], ['push', 'Empurrar para fora da área'],
  ['flip', 'Desvirar o veículo'], ['speed', 'Limitar a velocidade do veículo'], ['sound', 'Tocar um som do jogo'],
  ['audio', 'Tocar música ou rádio (link)'], ['audioStop', 'Parar a música ou o rádio'], ['gate', 'Abrir ou fechar portão ou objeto'],
  ['route', 'Mover objeto por etapas'],
  ['camera', 'Câmera'], ['density', 'Densidade de carros e pedestres'], ['items', 'Mostrar ou esconder itens'],
  ['boundsSet', 'Aplicar limites do mundo'], ['boundsClear', 'Tirar os limites do mundo'],
];
// The actions offered where: ctx.area (an area of ctx.mode; with ctx.seq, a step of a sequence) or a checkpoint, pickup or menu of the Singleplayer
// (in the Singleplayer only the gates move: their script takes the request)
const SP_NAME = { gate: 'Abrir ou fechar portão' };
export const typesFor = (ctx = {}) => TYPES.filter(([v]) => (ctx.seq ? seqActionOk(v, ctx.mode) : ctx.area ? areaActionOk(v, ctx.mode) : actionInMode(v, 'sp') && !AREA_ONLY.has(v)))
  .map(([v, n]) => [v, ((ctx.area ? ctx.mode : 'sp') === 'sp' && SP_NAME[v]) || n]);

// The game's color codes inside a text (as ~y~ in SA-MP): the code, its name and the color it shows
const COLORS = [['r', 'Vermelho', '#e0383e'], ['g', 'Verde', '#3fb950'], ['b', 'Azul', '#4d8cf5'], ['y', 'Amarelo', '#f2cf3b'], ['p', 'Roxo', '#b57edc'],
  ['w', 'Branco', '#ffffff'], ['l', 'Preto', '#111111'], ['s', 'Voltar à cor padrão', '#d8d8d8']];
const colorOf = new Map(COLORS.map(([c, , css]) => [c, css]));
function previewHtml(text) {
  let color = '#e8e8e8', out = '';
  for (const part of String(text || '').split(/(~[a-z]~)/)) {
    const m = /^~([a-z])~$/.exec(part);
    if (m) { color = colorOf.get(m[1]) || color; continue; }
    if (part) out += `<span style="color:${color}">${esc(part)}</span>`;
  }
  return out;
}

// (with the arrows that step it, bound by bindNumSteps on the section)
const field = (id, label, value, attrs = {}) => `<label class="field">${label}${numStep(`<input type="number" id="${id}" value="${value}" ${Object.entries(attrs).map(([k, v]) => k + '=' + v).join(' ')}>`)}</label>`;

export const actionName = (type, mode = app.project?.mode) => (mode === 'sp' && SP_NAME[type]) || (TYPES.find(([v]) => v === type) || TYPES[0])[1];

// A text for the game (menus): its font only draws plain letters. Cyrillic is written in Latin letters, accents go away (plainLetters);
// `codes` keeps the game's ~k~ codes (for the help text)
export function gameText(text, codes = false) {
  const out = plainLetters(text);
  return codes ? out.replace(/[^\x20-\x7e]/g, '').trim() : out.replace(MENU_BAD_CHARS, '').replace(/\s+/g, ' ').trim();
}

const SKIN_NOTE = 'Esta skin não existe no singleplayer (personagens da história e skins só do SA-MP): o jogo não a troca.';
const check = (id, label, on) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> ${label}</label>`;
const select = (id, label, opts, v) => `<label class="field">${label}<select id="${id}">${opts.map(([k, n]) => `<option value="${esc(String(k))}" ${String(k) === String(v) ? 'selected' : ''}>${esc(String(n))}</option>`).join('')}</select></label>`;
const textField = (id, label, v, max = 200, ph = '') => `<label class="field">${label}<input type="text" id="${id}" maxlength="${max}" value="${esc(v)}" spellcheck="false" ${ph ? `placeholder="${esc(ph)}"` : ''}></label>`;
const colorCodes = (P) => `<div class="color-codes" id="${P}-colors">${COLORS.map(([c, name, css]) => `<button type="button" class="btn small" data-code="${c}" title="${name}" style="color:${css}">~${c}~</button>`).join('')}</div>`;
// The objects an action can open or move: the gates and the objects that move
// (in the Singleplayer only the gates: their script takes the request, see formats/cleoGates.js)
const movers = () => (app.project?.objects || []).filter(o => isGate(o) || (o.move && app.project.mode !== 'sp'));
// The objects that move by stages (an old movement of two points is one once its route is edited)
const routeObjs = () => (app.project?.objects || []).filter(o => isRoute(o) && !isGate(o) && !o.attach);
const ROUTE_OP_NAMES = { start: 'Começar ou voltar', stop: 'Parar na próxima parada', next: 'Ir para a próxima parada', goto: 'Ir para a parada escolhida' };
const itemName = (o) => app.project?.list?.names?.get(o.uid) || o.comment || o.name || `#${o.model ?? ''}`;
const ITEM_KINDS = ['objects', 'pickups', 'labels', 'mapIcons', 'actors', 'vehicles'];
const LASTING_NOTE = { speed: 'Vale enquanto o jogador está na área.', proof: 'Vale enquanto o jogador está na área.', density: 'Vale enquanto o jogador está na área.', camera: 'Vale enquanto o jogador está na área.' };
function paramsHtml(act, P, ctx = {}) {
  const t = act.type, mp = ctx.mode === 'mp', area = !!ctx.area;
  let params = '';
  if (t === 'health') params = area ? field(P + '-heal', 'Quanto de vida (0 enche tudo)', act.heal, { min: 0, max: 1000, step: 5 })
    : `<p class="insp-note">Enche a vida até o máximo que o jogador tem agora.</p>`;
  else if (t === 'armour') params = field(P + '-amount', 'Quantidade', act.amount, { min: 1, max: 250, step: 1 });
  else if (STAT_RANGE[t] || t.startsWith('stat')) params = field(P + '-stat', STAT_RANGE[t] ? 'Valor (569 a 1000)' : 'Valor (0 a 1000)', act.statValue, { min: (STAT_RANGE[t] || [0])[0], max: 1000, step: 1 });
  else if (t === 'money') params = field(P + '-amount', 'Valor (US$)', act.amount, { min: 1, step: 100 });
  else if (t === 'weapon') params = `<label class="field">Arma<select id="${P}-weapon">${WEAPONS.map(w => `<option value="${w.id}" ${w.id === act.weapon ? 'selected' : ''}>${w.name}</option>`).join('')}</select></label>`
    + field(P + '-ammo', 'Munição', act.ammo, { min: 1, max: 99999, step: 10 });
  else if (t === 'wanted') params = select(P + '-wop', 'Como', [['set', 'Pôr este nível'], ['add', 'Dar estrelas'], ['sub', 'Tirar estrelas'], ['max', 'Não passar deste nível']], act.wantedOp)
    + field(P + '-stars', act.wantedOp === 'set' ? 'Estrelas (0 limpa)' : 'Estrelas', act.stars, { min: 0, max: 6, step: 1 });
  else if (t === 'teleport') params = `<div class="door-row">${field(P + '-x', 'X', act.x, { step: 0.1 })}${field(P + '-y', 'Y', act.y, { step: 0.1 })}${field(P + '-z', 'Z', act.z, { step: 0.1 })}${field(P + '-rot', 'Direção (°)', act.rot, { step: 1 })}</div>
    <div class="door-row">${field(P + '-int', 'Interior', act.interior, { min: 0, max: 255, step: 1 })}${mp ? field(P + '-vw', 'Mundo virtual', act.world, { min: 0, step: 1 }) : ''}</div>
    <button type="button" class="btn small" id="${P}-here">Usar a câmera</button>`;
  else if (t === 'message' && area) params = textField(P + '-text', 'Texto', act.text) + colorCodes(P)
    + (mp ? select(P + '-gts', 'Estilo do GameText', [0, 1, 2, 3, 4, 5, 6].map(k => [k, `${k}`]), act.gtStyle)
      : select(P + '-style', 'Estilo da mensagem', [['text', 'Texto na tela'], ['box', 'Caixa de ajuda (fundo preto)']], act.msgStyle))
    + field(P + '-time', 'Tempo na tela (ms)', act.time, { min: 100, max: 600000, step: 500 })
    + `<div class="msg-preview ${act.msgStyle === 'box' && !mp ? 'box' : ''}" id="${P}-preview" ${act.text ? '' : 'hidden'}>${previewHtml(act.text)}</div>`
    + (ctx.seq ? `<p class="insp-note">${mp ? '{speed}: a velocidade em km/h; {player}: o nome do jogador.' : '{speed}: a velocidade em km/h.'}</p>`
      : `<p class="insp-note">${mp ? '{speed}: a velocidade em km/h; {area}: o nome da área; {player}: o nome do jogador.' : '{speed}: a velocidade em km/h; {area}: o nome da área.'}</p>`);
  else if (t === 'chat') params = textField(P + '-text', 'Texto', act.text, 144) + `<label class="field">Cor<input type="color" id="${P}-color" value="#${((act.color >>> 8) & 0xFFFFFF).toString(16).padStart(6, '0')}"></label>`
    + `<p class="insp-note">${ctx.seq ? '{speed}: a velocidade em km/h; {player}: o nome do jogador.' : '{speed}: a velocidade em km/h; {area}: o nome da área; {player}: o nome do jogador.'}</p>`;
  else if (t === 'disarm') params = `<p class="insp-note">O jogador fica com as armas, mas sem nenhuma na mão.</p>`;
  else if (t === 'proof') params = select(P + '-on', 'Dano', [['1', 'Não toma dano'], ['0', 'Volta a tomar dano']], act.on ? '1' : '0');
  else if (t === 'push') params = `<p class="insp-note">Empurra o jogador (ou o veículo dele) para longe do meio da área.</p>`;
  else if (t === 'flip') params = `<p class="insp-note">Põe o veículo do jogador de pé, virado para onde estava.</p>`;
  else if (t === 'speed') params = field(P + '-speed', 'Velocidade máxima (km/h, 0 tira o limite)', act.speed, { min: 0, max: 400, step: 5 });
  else if (t === 'sound') params = field(P + '-sound', 'Som (ID)', act.sound, { min: 0, max: 99999, step: 1 });
  else if (t === 'audio') params = textField(P + '-url', 'Endereço (http:// ou https://)', act.url, 250, 'http://')
    + field(P + '-dist', 'Distância (m, 0 = em todo lugar)', act.dist, { min: 0, max: 10000, step: 5 });
  else if (t === 'audioStop') params = `<p class="insp-note">Para a música ou o rádio que o jogador está ouvindo.</p>`;
  else if (t === 'gate') {
    const list = movers();
    params = list.length ? select(P + '-target', 'Objeto', [['', '—'], ...list.map(o => [o.uid, `${itemName(o)} (${isGate(o) ? t2('portão') : t2('movimento')})`])], act.target)
      + select(P + '-gop', 'O que faz', [['open', 'Abrir'], ['close', 'Fechar'], ['toggle', 'Abrir ou fechar (troca)']], act.gateOp)
      : `<p class="insp-note warn">${app.project?.mode === 'sp' ? 'O projeto não tem portões.' : 'O projeto não tem portões nem objetos que se movem.'}</p>`;
  } else if (t === 'route') {
    const list = routeObjs(), o = list.find(x => x.uid === act.target);
    const stops = o ? routeStops(o, ctx.mode || 'sp') : [];
    params = list.length ? select(P + '-target', 'Objeto', [['', '—'], ...list.map(x => [x.uid, itemName(x)])], act.target)
      + select(P + '-rop', 'O que faz', ROUTE_OPS.map(k => [k, ROUTE_OP_NAMES[k]]), act.routeOp)
      + (act.routeOp === 'goto' && stops.length ? select(P + '-stop', 'Parada', stops.map((_, k) => [k, t2('Parada {0}', k + 1)]), act.stop) : '')
      : `<p class="insp-note warn">O projeto não tem objetos que se movem por etapas. Ligue o movimento no painel do objeto.</p>`;
  } else if (t === 'camera') {
    const c = app.project?.cameras || { shots: [], paths: [] };
    params = select(P + '-cam', 'Câmera', [['', 'Posição desta ação'], ...c.shots.map(x => [x.id, x.name]), ...c.paths.map(x => [x.id, t2('Movimento: {0}', x.name)])], act.cam)
      + (act.cam ? '' : `<div class="door-row">${field(P + '-x', 'X', act.x, { step: 0.1 })}${field(P + '-y', 'Y', act.y, { step: 0.1 })}${field(P + '-z', 'Z', act.z, { step: 0.1 })}</div>
      <div class="door-row">${field(P + '-lx', 'Olha para X', act.lx, { step: 0.1 })}${field(P + '-ly', 'Y', act.ly, { step: 0.1 })}${field(P + '-lz', 'Z', act.lz, { step: 0.1 })}</div>
      <button type="button" class="btn small" id="${P}-camhere">Usar a câmera</button>`)
      + field(P + '-time', 'Tempo (ms)', act.time, { min: 100, max: 600000, step: 500 })
      + `<p class="insp-note">Depois do tempo, a câmera volta para trás do jogador.</p>`;
  } else if (t === 'density') params = `<div class="door-row">${field(P + '-cars', 'Carros (1 = normal)', act.cars, { min: 0, max: 5, step: 0.1 })}${field(P + '-peds', 'Pedestres (1 = normal)', act.peds, { min: 0, max: 5, step: 0.1 })}</div>`;
  else if (t === 'items') {
    params = select(P + '-on', 'O que faz', [['1', 'Mostrar'], ['0', 'Esconder']], act.on ? '1' : '0')
      + `<p class="insp-note">${plural(act.items.length, 'item', 'itens')}</p><div class="door-row"><button type="button" class="btn small" id="${P}-items">Usar a seleção</button>`
      + `<button type="button" class="btn small" id="${P}-pick" ${act.items.length ? '' : 'disabled'}>Selecionar no mapa</button></div>`
      + `<p class="insp-note">${mp ? 'Com o Streamer, só para este jogador; sem ele, para todos (só objetos).' : 'Só objetos. A colisão do objeto escondido continua no lugar.'}</p>`;
  } else if (t === 'boundsSet') {
    const list = app.project?.bounds || [];
    params = list.length ? select(P + '-bound', 'Limites', [['', '—'], ...list.map(b => [b.uid, b.name])], act.bound)
      : `<p class="insp-note warn">Crie limites na aba Limites do mundo.</p>`;
  } else if (t === 'boundsClear') params = `<p class="insp-note">${'O jogador volta a andar pelo mapa todo.'}</p>`;
  else if (t === 'vehicle') params = field(P + '-model', 'Modelo do veículo (400 a 611)', act.model, { min: 400, max: 611, step: 1 });
  else if (t === 'skin') params = field(P + '-skin', 'Skin (0 a 311)', act.skin, { min: 0, max: 311, step: 1 })
    + `<p class="insp-note warn" id="${P}-skinbad" ${spSkinOk(act.skin) ? 'hidden' : ''}>${SKIN_NOTE}</p>`;
  else if (t === 'weather') params = field(P + '-weather', 'Clima (0 a 45)', act.weather, { min: 0, max: 45, step: 1, 'data-weather': 1 }) + (mp ? `<p class="insp-note">Só para este jogador.</p>` : '');
  else if (t === 'time') params = `<div class="door-row">${field(P + '-hour', 'Hora', act.hour, { min: 0, max: 23, step: 1 })}${field(P + '-minute', 'Minuto', act.minute, { min: 0, max: 59, step: 1 })}</div>` + (mp ? `<p class="insp-note">Só para este jogador.</p>` : '');
  else if (t === 'explosion') params = `<label class="field">Tipo<select id="${P}-explosion">${[[0, 'Granada'], [1, 'Molotov'], [2, 'Foguete'], [4, 'Carro']].map(([v, n]) => `<option value="${v}" ${v === act.explosion ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
  if (area && !ctx.seq && ctx.when !== 'leave' && LASTING.has(t)) params += check(P + '-until', LASTING_NOTE[t] ? 'Desfazer ao sair da área' : 'Tirar ao sair da área', act.untilLeave)
    + (LASTING_NOTE[t] && act.untilLeave ? `<p class="insp-note">${LASTING_NOTE[t]}</p>` : '');
  return params;
}
const t2 = (s, ...a) => t(s, ...a);

// The fields of one action of an area (P: the prefix of its ids): what it does and the wait before it
export function areaActionHtml(act, P, ctx) {
  return paramsHtml(act, P, { ...ctx, area: true }) + field(P + '-wait', 'Esperar antes (ms)', act.wait, { min: 0, max: 600000, step: 250 });
}
export const actionTypes = (ctx) => typesFor({ ...ctx, area: true });

function extrasHtml(act, P, once = true) {
  return `
    <div class="door-row">
      ${field(P + '-price', 'Preço (US$, 0 = de graça)', act.price, { min: 0, step: 10 })}
      ${once ? `<label class="check"><input type="checkbox" id="${P}-once" ${act.once ? 'checked' : ''}> Só uma vez</label>` : ''}
    </div>
    <label class="field">Mensagem (opcional)<input type="text" id="${P}-text" maxlength="200" value="${esc(act.text)}" spellcheck="false"></label>
    <div class="color-codes" id="${P}-colors">${COLORS.map(([c, name, css]) => `<button type="button" class="btn small" data-code="${c}" title="${name}" style="color:${css}">~${c}~</button>`).join('')}</div>
    <label class="field">Estilo da mensagem<select id="${P}-style"><option value="text" ${act.msgStyle !== 'box' ? 'selected' : ''}>Texto na tela</option><option value="box" ${act.msgStyle === 'box' ? 'selected' : ''}>Caixa de ajuda (fundo preto)</option></select></label>
    <div class="msg-preview ${act.msgStyle === 'box' ? 'box' : ''}" id="${P}-preview" ${act.text ? '' : 'hidden'}>${previewHtml(act.text)}</div>`;
}

export function actionSection(item) {
  if (!isSp()) return '';
  const act = item.action || makeAction(null);
  const t = act.type;
  const params = paramsHtml(act, 'act');
  const more = t === 'none' ? '' : params + extrasHtml(act, 'act');
  return `<div class="insp-section" id="actSection"><div class="insp-label">Ao entrar ou pegar</div>
    <label class="field">O que acontece<select id="actType">${typesFor().map(([v, n]) => `<option value="${v}" ${v === t ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    ${more}
  </div>`;
}

// An action of an area: its fields under the prefix P; save(fn, redraw) stores what fn returns
export const bindAreaAction = (P, save) => bindFields(P, save);

export function bindAction(item, project, rerender) {
  const uid = item.uid;
  const save = (fn, redraw = false) => {
    project.updateItems('Alterar ação', [uid], (o) => { o.action = makeAction({ ...(o.action || {}), ...fn(o.action || makeAction(null)) }); });
    if (redraw) rerender();
  };
  const type = wrapSelect($('#actType'));
  if (type) type.onchange = () => {
    const v = type.value;
    save(() => ({ type: v, statValue: 1000 }), true);                                          // a stat starts at the most
  };
  bindFields('act', save);
  if ($('#actSection')) bindNumSteps($('#actSection'));
}

// The fields of an action under the id prefix P; save(fn, redraw) stores what fn returns
function bindFields(P, save) {
  const num = (id) => { const el = $('#' + P + id); return el ? parseFloat(el.value) : NaN; };
  const bindNum = (id, key, int = true) => {
    const el = $('#' + P + id);
    if (el) el.onchange = () => { const v = num(id); if (Number.isFinite(v)) save(() => ({ [key]: int ? Math.round(v) : v })); };
  };
  bindNum('-amount', 'amount'); bindNum('-stat', 'statValue'); bindNum('-ammo', 'ammo'); bindNum('-stars', 'stars'); bindNum('-model', 'model');
  bindNum('-heal', 'heal'); bindNum('-int', 'interior'); bindNum('-vw', 'world'); bindNum('-time', 'time'); bindNum('-speed', 'speed'); bindNum('-sound', 'sound');
  bindNum('-dist', 'dist', false); bindNum('-cars', 'cars', false); bindNum('-peds', 'peds', false); bindNum('-wait', 'wait');
  bindNum('-lx', 'lx', false); bindNum('-ly', 'ly', false); bindNum('-lz', 'lz', false);
  const stop = $('#' + P + '-stop');
  if (stop) stop.onchange = () => save(() => ({ stop: +stop.value }));
  for (const [id, key, redraw] of [['-wop', 'wantedOp', true], ['-gop', 'gateOp'], ['-rop', 'routeOp', true], ['-target', 'target', true], ['-cam', 'cam', true], ['-bound', 'bound'], ['-gts', 'gtStyle']]) {
    const el = $('#' + P + id);
    if (el) el.onchange = () => save(() => ({ [key]: key === 'gtStyle' ? +el.value : el.value }), redraw);
  }
  const on = $('#' + P + '-on');
  if (on) on.onchange = () => save(() => ({ on: on.value === '1' }));
  const until = $('#' + P + '-until');
  if (until) until.onchange = () => save(() => ({ untilLeave: until.checked }), true);
  const url = $('#' + P + '-url');
  if (url) url.onchange = () => save(() => ({ url: url.value.trim() }));
  const color = $('#' + P + '-color');
  if (color) color.onchange = () => save(() => ({ color: ((parseInt(color.value.slice(1), 16) << 8) | 0xFF) >>> 0 }));
  const items = $('#' + P + '-items');
  if (items) items.onclick = () => {
    const sel = app.editor.selectedItems().filter(s => ITEM_KINDS.includes(s.kind)).map(s => s.uid);
    if (!sel.length) { toast('Selecione no mapa os itens que a ação mostra ou esconde', 'warn'); return; }
    save(() => ({ items: sel }), true);
    toast(plural(sel.length, 'item nesta ação', 'itens nesta ação'));
  };
  const pick = $('#' + P + '-pick');
  if (pick) pick.onclick = () => save((a) => { setTimeout(() => app.editor.select(a.items.filter(u => app.project.find(u))), 0); return {}; });
  const camHere = $('#' + P + '-camhere');
  if (camHere) camHere.onclick = () => {
    const cam = app.vp.camera, dir = cam.getWorldDirection(new cam.position.constructor());
    const r1 = (v) => Math.round(v * 10) / 10;
    save(() => ({ x: r1(cam.position.x), y: r1(cam.position.y), z: r1(cam.position.z), lx: r1(cam.position.x + dir.x * 10), ly: r1(cam.position.y + dir.y * 10), lz: r1(cam.position.z + dir.z * 10) }), true);
    toast('Câmera da ação posta onde está a câmera do editor');
  };
  const skin = $('#' + P + '-skin');
  if (skin) {
    const bad = $('#' + P + '-skinbad');
    skin.oninput = () => { if (bad) bad.hidden = spSkinOk(Math.round(num('-skin'))); };
    skin.onchange = () => {
      const v = Math.max(0, Math.min(311, Math.round(num('-skin')) || 0));
      skin.value = v;
      if (bad) bad.hidden = spSkinOk(v);
      save(() => ({ skin: v }));
    };
  }
  showWeathers($('#' + P + '-weather')?.parentElement || undefined);
  bindNum('-weather', 'weather'); bindNum('-hour', 'hour'); bindNum('-minute', 'minute'); bindNum('-price', 'price');
  bindNum('-x', 'x', false); bindNum('-y', 'y', false); bindNum('-z', 'z', false); bindNum('-rot', 'rot', false);
  for (const [id, key] of [['-weapon', 'weapon'], ['-explosion', 'explosion']]) {
    const el = $('#' + P + id);
    if (el) el.onchange = () => save(() => ({ [key]: parseInt(el.value, 10) || 0 }));
  }
  const once = $('#' + P + '-once');
  if (once) once.onchange = () => save(() => ({ once: once.checked }));
  const text = $('#' + P + '-text');
  const preview = () => { const p = $('#' + P + '-preview'); if (p && text) { p.hidden = !text.value; p.innerHTML = previewHtml(text.value); } };
  if (text) {
    text.onchange = () => save(() => ({ text: text.value }));
    text.addEventListener('input', preview);
  }
  const colors = $('#' + P + '-colors');
  if (colors) colors.onclick = (e) => {
    const b = e.target.closest('[data-code]');
    if (!b || !text) return;
    const at = text.selectionStart ?? text.value.length;
    text.value = (text.value.slice(0, at) + `~${b.dataset.code}~` + text.value.slice(text.selectionEnd ?? at)).slice(0, 200);
    text.focus();
    text.setSelectionRange(at + 3, at + 3);
    preview();
    save(() => ({ text: text.value }));
  };
  const style = $('#' + P + '-style');
  if (style) style.onchange = () => save(() => ({ msgStyle: style.value }), true);
  const here = $('#' + P + '-here');
  if (here) here.onclick = () => {
    const cam = app.vp.camera;
    const dir = cam.getWorldDirection(new cam.position.constructor());
    const rot = ((Math.atan2(-dir.x, dir.y) * 180 / Math.PI) + 360) % 360;
    const r1 = (v) => Math.round(v * 10) / 10;
    save(() => ({ x: r1(cam.position.x), y: r1(cam.position.y), z: r1(cam.position.z), rot: Math.round(rot) }), true);
    toast('Destino colocado onde está a câmera');
  };
}

// ---------------------------------------------------------------------------  the menu of checkpoints and pickups
// The options are actions too; the one being edited is remembered per item
const menuSel = new Map();
const BAD_NOTE = "O jogo só mostra letras sem acento, números, espaço e . , ! ? ' ( ) - + / : $";
const defaultLabel = (type) => gameText(t(actionName(type)));
// a new option takes the first action of the list that the menu does not have yet (the first one when it has all)
const nextType = (m) => { const free = typesFor().map(([v]) => v).filter(v => v !== 'none'); return free.find(v => !m.options.some(o => o.type === v)) || free[0]; };

export function menuSection(item) {
  if (!isSp()) return '';
  const m = item.menu || makeMenu({});
  let html = `<div class="insp-section" id="mnuSection"><div class="insp-label">Menu no jogo</div>
    <label class="check"><input type="checkbox" id="mnuOn" ${m.on ? 'checked' : ''}> Abrir um menu ao entrar ou pegar</label>`;
  if (m.on) {
    const k = Math.min(menuSel.get(item.uid) ?? 0, m.options.length - 1);
    html += `<label class="field">Título do menu<input type="text" id="mnuTitle" maxlength="${MENU_TEXT_MAX}" value="${esc(m.title)}" placeholder="${esc(gameText(t('Escolha')))}" spellcheck="false"></label>
    <p class="insp-note warn" id="mnuBad" hidden>${BAD_NOTE}</p>
    <ul class="menu-opts" id="mnuList">${m.options.map((o, i) => `<li class="menu-opt ${i === k ? 'sel' : ''}" data-k="${i}" draggable="true"><span>${esc(o.label || defaultLabel(o.type))}</span>`
      + `<button type="button" class="btn small icon" data-move="${i}" data-to="${i - 1}" title="Subir" ${i ? '' : 'disabled'}><svg><use href="#i-up"/></svg></button>`
      + `<button type="button" class="btn small icon" data-move="${i}" data-to="${i + 1}" title="Descer" ${i < m.options.length - 1 ? '' : 'disabled'}><svg><use href="#i-down"/></svg></button>`
      + `<button type="button" class="btn small icon" data-del="${i}" title="Remover opção"><svg><use href="#i-trash"/></svg></button></li>`).join('')}</ul>
    <button type="button" class="btn small" id="mnuAdd" ${m.options.length >= MENU_MAX ? 'disabled' : ''}><svg><use href="#i-plus"/></svg>Adicionar opção</button>
    <p class="insp-note">No jogo: setas para escolher, correr para confirmar, entrar no veículo para sair. Até ${MENU_MAX} opções.</p>`;
    const o = m.options[k];
    if (o) {
      html += `<div class="menu-edit">
        <label class="field">Opção ${k + 1}<select id="moType">${typesFor().filter(([v]) => v !== 'none').map(([v, n]) => `<option value="${v}" ${v === o.type ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="field">Nome no menu<input type="text" id="moLabel" maxlength="${MENU_TEXT_MAX}" value="${esc(o.label)}" placeholder="${esc(defaultLabel(o.type))}" spellcheck="false"></label>
        <p class="insp-note warn" id="moBad" hidden>${BAD_NOTE}</p>
        ${paramsHtml(o, 'mo')}${extrasHtml(o, 'mo', false)}
      </div>`;
    }
  }
  return html + '</div>';
}

export function bindMenu(item, project, rerender) {
  const uid = item.uid;
  const saveMenu = (fn, redraw = true) => {
    project.updateItems('Alterar menu', [uid], (o) => { const m = makeMenu(o.menu || {}); fn(m); o.menu = makeMenu(m); });
    if (redraw) rerender();
  };
  const on = $('#mnuOn');
  if (on) on.onchange = () => saveMenu((m) => {
    m.on = on.checked;
    if (m.on && !m.options.length) m.options.push(makeAction({ type: nextType(m) }));
  });
  // the game cannot draw some letters: they are taken out as they are typed
  const clean = (el, warn) => {
    if (!el) return;
    el.addEventListener('input', () => {
      const fixed = plainLetters(el.value).replace(MENU_BAD_CHARS, '').slice(0, MENU_TEXT_MAX); // accents become plain letters, the rest goes
      if (warn && fixed !== el.value) warn.hidden = false;
      if (fixed !== el.value) { const at = el.selectionStart; const p = Math.max(0, at - (el.value.length - fixed.length)); el.value = fixed; el.setSelectionRange(p, p); }
    });
  };
  const title = $('#mnuTitle');
  clean(title, $('#mnuBad'));
  if (title) title.onchange = () => saveMenu((m) => { m.title = menuText(title.value).trim(); }, false);
  const list = $('#mnuList');
  // an option moves to another place (the arrows, or dragged onto another row); the one being edited goes with it
  const move = (from, to) => {
    if (from === to || to < 0) return;
    saveMenu((m) => { if (to < m.options.length) m.options.splice(to, 0, ...m.options.splice(from, 1)); }, false);
    menuSel.set(uid, to);
    rerender();
  };
  if (list) {
    let drag = -1;
    list.ondragstart = (e) => { const li = e.target.closest('[data-k]'); drag = li ? +li.dataset.k : -1; if (li) e.dataTransfer.effectAllowed = 'move'; };
    list.ondragover = (e) => { if (drag >= 0 && e.target.closest('[data-k]')) e.preventDefault(); };
    list.ondrop = (e) => { const li = e.target.closest('[data-k]'); if (li && drag >= 0) { e.preventDefault(); move(drag, +li.dataset.k); } drag = -1; };
    list.ondragend = () => { drag = -1; };
  }
  if (list) list.onclick = (e) => {
    const mv = e.target.closest('[data-move]');
    if (mv) { move(+mv.dataset.move, +mv.dataset.to); return; }
    const del = e.target.closest('[data-del]');
    if (del) {
      const k = +del.dataset.del;
      saveMenu((m) => { m.options.splice(k, 1); if (!m.options.length) m.on = false; });
      menuSel.set(uid, Math.max(0, k - 1));
      return;
    }
    const li = e.target.closest('[data-k]');
    if (li) { menuSel.set(uid, +li.dataset.k); rerender(); }
  };
  const add = $('#mnuAdd');
  if (add) add.onclick = () => {
    let n = 0;
    saveMenu((m) => { if (m.options.length < MENU_MAX) m.options.push(makeAction({ type: nextType(m) })); n = m.options.length; }, false);
    menuSel.set(uid, n - 1);
    rerender();
  };
  const k = menuSel.get(uid) ?? 0;
  const saveOpt = (fn, redraw = false) => saveMenu((m) => { const o = m.options[Math.min(k, m.options.length - 1)]; if (o) Object.assign(o, fn(o)); }, redraw);
  const type = wrapSelect($('#moType'));
  if (type) type.onchange = () => saveOpt(() => ({ type: type.value, statValue: 1000 }), true);
  const label = $('#moLabel');
  clean(label, $('#moBad'));
  if (label) label.onchange = () => saveOpt(() => ({ label: menuText(label.value).trim() }), true);
  bindFields('mo', saveOpt);
  if ($('#mnuSection')) bindNumSteps($('#mnuSection'));
}
