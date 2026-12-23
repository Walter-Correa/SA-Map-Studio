// SPDX-License-Identifier: MPL-2.0
// Gates and doors: any object can open (to a second position and rotation) when the player presses a key near it,
// and close again on its own after a while. The closed position is the object's own one.
// Shared by the editor (inspector and test), the Pawn export and import, the test server and the singleplayer mod.

import { turnLift } from './moveRoute.js';

// The keys SA-MP lets a script read (OnPlayerKeyStateChange): constant, value, default keys of the PC on foot and in a vehicle ('' = none there)
export const GATE_MP_KEYS = [
  ['KEY_ACTION', 1, 'Tab', 'LCtrl / AltGr / Num0'], ['KEY_CROUCH', 2, 'C', 'H / CapsLock'], ['KEY_FIRE', 4, 'LCtrl / LMB', 'LAlt'],
  ['KEY_SPRINT', 8, 'Space', 'W'], ['KEY_SECONDARY_ATTACK', 16, 'Enter / F', 'Enter / F'], ['KEY_JUMP', 32, 'LShift', 'S'],
  ['KEY_LOOK_RIGHT', 64, '', 'E'], ['KEY_HANDBRAKE', 128, 'RMB', 'Space'], ['KEY_LOOK_LEFT', 256, '', 'Q'],
  ['KEY_SUBMISSION', 512, 'Num1 / MMB', '2 / Num+'], ['KEY_WALK', 1024, 'LAlt', ''],
  ['KEY_ANALOG_UP', 2048, 'Num8', 'Num8'], ['KEY_ANALOG_DOWN', 4096, 'Num2', 'Num2'], ['KEY_ANALOG_LEFT', 8192, 'Num4', 'Num4'],
  ['KEY_ANALOG_RIGHT', 16384, 'Num6', 'Num6'], ['KEY_YES', 65536, 'Y', 'Y'], ['KEY_NO', 131072, 'N', 'N'], ['KEY_CTRL_BACK', 262144, 'H', 'H'],
];
const FOOT = 2, CAR = 3;                                     // columns of the list
const KEY_ALIASES = { KEY_AIM: 'KEY_HANDBRAKE', KEY_LOOK_BEHIND: 'KEY_SUBMISSION', KEY_HORN: 'KEY_CROUCH' };
const MP_KEY = new Map(GATE_MP_KEYS.map(k => [k[0], k[1]]));
const MP_ALL = GATE_MP_KEYS.reduce((s, k) => s | k[1], 0);
const HORN_SP = 72;                                          // H, the horn of the game before the player changes its keys

// When the key opens the gate. Older gates could also have the horn: now it is the key of the horn, in a vehicle
const GATE_TRIGGERS = ['key', 'foot', 'vehicle'];
const OLD_TRIGGERS = ['key', 'horn', 'foot', 'vehicle'];      // numbers of the scripts that older versions exported

// Singleplayer: the keyboard keys and mouse buttons CLEO reads (0AB0, Windows virtual-key codes)
const span = (first, n, name) => Array.from({ length: n }, (_, i) => [first + i, name(i)]);
export const SP_NAMES = new Map([
  ...span(65, 26, i => String.fromCharCode(65 + i)), ...span(48, 10, String),
  [9, 'Tab'], [13, 'Enter'], [16, 'Shift'], [17, 'Ctrl'], [18, 'Alt'], [20, 'CapsLock'], [32, 'Space'], [8, 'Backspace'], [38, 'Up'], [40, 'Down'],
  [37, 'Left'], [39, 'Right'], [45, 'Insert'], [46, 'Delete'], [36, 'Home'], [35, 'End'], [33, 'PageUp'], [34, 'PageDown'],
  ...span(96, 10, i => 'Num' + i), [107, 'Num+'], [109, 'Num-'], [106, 'Num*'], [111, 'Num/'], ...span(112, 12, i => 'F' + (i + 1)),
  [1, 'LMB'], [2, 'RMB'], [4, 'MMB'],
]);

// A key of SA-MP as the gate keeps it: the constant when its value has one, else the number (a sum: all of them held). null when it is not one
const mpKey = (key) => {
  const name = KEY_ALIASES[key] || key;
  if (MP_KEY.has(name)) return name;
  const n = Number(key);
  if (!Number.isInteger(n) || n <= 0 || (n & ~MP_ALL)) return null;
  return GATE_MP_KEYS.find(k => k[1] === n)?.[0] || n;
};
const spKey = (key) => {
  const v = Number([].concat(key).pop());
  return Number.isInteger(v) && v >= 1 && v <= 254 ? v : null;
};
const valueOf = (key) => MP_KEY.get(key) || +key || 0;
const keysIn = (value) => GATE_MP_KEYS.filter(k => value & k[1]);
const existsIn = (value, col) => value > 0 && keysIn(value).every(k => k[col]);
const pressed = (name, col) => GATE_MP_KEYS.find(k => k[col].split(' / ').includes(name))?.[1] || 0;

// The keys of a gate on foot and in a vehicle (0: it does not open there). They are the same one unless the gate has a key of its own for the vehicle
export const gateKeyValues = (g) => ({
  foot: g.trigger === 'vehicle' ? 0 : valueOf(g.key),
  car: g.trigger === 'foot' ? 0 : valueOf(g.trigger === 'key' && g.carKey ? g.carKey : g.key),
});
// Puts them in the gate
function setValues(g, foot, car) {
  g.key = mpKey(g.trigger === 'vehicle' ? car : foot) || GATE_DEFAULTS.key;
  if (g.trigger === 'key' && car && car !== foot) g.carKey = mpKey(car); else delete g.carKey;
}

// What the keys of a gate are on the keyboard: [on foot?, names of the keys of the PC, constants]
export function gateKeyText(g) {
  const v = gateKeyValues(g);
  return [[FOOT, v.foot], [CAR, v.car]].filter(x => x[1]).map(([col, value]) => {
    const list = keysIn(value);
    return [col === FOOT, list.map(k => k[col] || '-').join(' + '), list.map(k => k[0]).join(' + ')];
  });
}

// A key that was pressed (its name in the lists above) or a value that was typed, for the trigger of the gate. side: 'foot' or 'car' to change only that one
// (with the same key in both, a new one on foot goes to the vehicle too, when it exists there).
// Returns null when it is done, or why not: 'unknown', 'foot' (it only exists on foot) or 'car' (it only exists in a vehicle)
export function setGateKey(g, { name, value, side }) {
  const now = gateKeyValues(g);
  if (side === 'foot' && now.foot === now.car && existsIn(valueOf(mpKey(value)), FOOT) && existsIn(valueOf(mpKey(value)), CAR)) side = undefined;
  const wants = [['foot', FOOT], ['car', CAR]].filter(([s]) => (side ? s === side : s === 'foot' ? g.trigger !== 'vehicle' : g.trigger !== 'foot'));
  const got = { foot: now.foot, car: now.car };
  for (const [s, col] of wants) {
    const of = (c) => { if (name) return pressed(name, c); const v = valueOf(mpKey(value)); return existsIn(v, c) ? v : 0; };
    got[s] = of(col);
    if (!got[s]) return of(col === FOOT ? CAR : FOOT) ? (col === FOOT ? 'car' : 'foot') : 'unknown';
  }
  setValues(g, got.foot, got.car);
  return null;
}

// Another trigger: the same key of the keyboard goes on, with the value that it has there
export function setGateTrigger(g, trigger) {
  const v = gateKeyValues(g);
  g.trigger = trigger;
  const same = (value, from, to) => {
    const k = GATE_MP_KEYS.find(x => x[1] === value);
    for (const name of k ? k[from].split(' / ').filter(Boolean) : []) { const w = pressed(name, to); if (w) return w; }
    return existsIn(value, to) ? value : MP_KEY.get(GATE_DEFAULTS.key);
  };
  setValues(g, v.foot || same(v.car, CAR, FOOT), v.car || same(v.foot, FOOT, CAR));
}

// Singleplayer: the code that was typed (or the name of the key), null when it is not one
export const readSpKey = (text) => spKey(/^\s*\d+\s*$/.test(text) ? text : [...SP_NAMES].find(k => k[1].toLowerCase() === String(text).trim().toLowerCase())?.[0]);
export const spKeyName = (v) => SP_NAMES.get(v) || `#${v}`;

const fin = (v, d) => (v !== undefined && v !== null && v !== '' && Number.isFinite(+v) ? +v : d);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const GATE_DEFAULTS = { time: 2000, closeDelay: 5000, range: 10, key: 'KEY_YES', spKey: 89, trigger: 'key', sound: true };

function triggerAndKeys(g) {
  if (g.trigger === 'horn') return { trigger: 'vehicle', key: 'KEY_CROUCH', spKey: HORN_SP };
  const trigger = GATE_TRIGGERS.includes(g.trigger) ? g.trigger : 'key', key = mpKey(g.key) || GATE_DEFAULTS.key;
  const car = trigger === 'key' ? mpKey(g.carKey) : null;
  return { trigger, key, ...(car && car !== key ? { carKey: car } : {}), spKey: spKey(g.spKey) || GATE_DEFAULTS.spKey };
}

// obj: the object the gate belongs to (its position is the closed one)
export function normalizeGate(g, obj = {}) {
  return {
    ox: fin(g.ox, +obj.x || 0), oy: fin(g.oy, +obj.y || 0), oz: fin(g.oz, +obj.z || 0),
    orx: fin(g.orx, +obj.rx || 0), ory: fin(g.ory, +obj.ry || 0), orz: fin(g.orz, +obj.rz || 0),
    time: clamp(Math.round(fin(g.time, GATE_DEFAULTS.time)), 100, 60000),
    closeDelay: clamp(Math.round(fin(g.closeDelay, GATE_DEFAULTS.closeDelay)), 0, 600000),
    range: clamp(fin(g.range, GATE_DEFAULTS.range), 1, 100),
    ...triggerAndKeys(g),
    sound: g.sound !== false && g.sound !== 0,
  };
}

// A new gate: opens sliding 5 m to the object's side
export function newGate(o) {
  const a = (o.rz || 0) * Math.PI / 180;
  return normalizeGate({ ox: o.x + Math.cos(a) * 5, oy: o.y + Math.sin(a) * 5, oz: o.z, orx: o.rx, ory: o.ry, orz: o.rz }, o);
}

// The open rotation written so a straight interpolation turns the short way (350 -> 10 becomes 350 -> 370)
const shortTo = (from, to) => from + ((((to - from) % 360) + 540) % 360 - 180);
export function gateOpenRot(o) {
  const g = o.gate;
  return { rx: shortTo(o.rx || 0, g.orx), ry: shortTo(o.ry || 0, g.ory), rz: shortTo(o.rz || 0, g.orz) };
}

// Where the gate is at t (0 = closed, 1 = open): position and rotation interpolated like MoveObject does
export function gatePose(o, t) {
  const g = o.gate, r = gateOpenRot(o);
  const l = (a, b) => a + (b - a) * t;
  return { x: l(o.x, g.ox), y: l(o.y, g.oy), z: l(o.z, g.oz), rx: l(o.rx || 0, r.rx), ry: l(o.ry || 0, r.ry), rz: l(o.rz || 0, r.rz) };
}

export const gateDistance = (o) => Math.hypot(o.gate.ox - o.x, o.gate.oy - o.y, o.gate.oz - o.z);
export const isGate = (o) => !!o.gate && !o.attach;

// ---------------------------------------------------------------------------  Pawn
export const gateIdent = (id) => `Gate_${id}`;
export const gateVar = (id, k) => `${gateIdent(id)}_Obj[${k}]`;

// The gate system for the export: settings, state and the functions that open and close.
// gates: the gate objects in export order; id: the map name for the identifiers; dynamic: streamer objects;
// center: subtracted from positions (relative export); fmt: number formatting; server: for each gate, true when it is a server
// object even with the Streamer (a NPC surfs on it); tr: the comments in the language of the Pawn (pawnText.js).
// A key pressed near it opens it (OnPlayerKeyStateChange); the end of each move comes in OnObjectMoved / OnDynamicObjectMoved, and
// only the wait before it closes is a timer. hooks: the lines of those callbacks (see gameScripts.js).
export function gatePawn(gates, { id, dynamic, server = [], center, fmt, tr }) {
  if (!gates.length) return { decl: '', code: '', usage: [], hooks: {} };
  const G = gateIdent(id), n = gates.length;
  const mixed = dynamic && gates.some((o, k) => server[k]);
  const anySrv = !dynamic || gates.some((o, k) => server[k]), anyDyn = dynamic && gates.some((o, k) => !server[k]);
  // Streamer and server gates together: each one moves with the functions of its kind
  const srvObj = mixed ? `_:${G}_Obj[gate]` : `${G}_Obj[gate]`;
  const byKind = (srv, dyn) => (mixed ? [`if (${G}_Srv[gate]) ${srv}`, `else ${dyn}`] : [dynamic ? dyn : srv]);
  const L = [];
  L.push('// ================================================================');
  L.push(`// ${tr('Portões e portas: abrem com uma tecla perto deles e fecham sozinhos.')}`);
  L.push('// ================================================================');
  L.push(`// ${tr('Fechado X, Y, Z, RX, RY, RZ, aberto X, Y, Z, RX, RY, RZ, velocidade, alcance')}`);
  L.push(`stock const Float:${G}_Pos[${n}][14] = {`);
  gates.forEach((o, k) => {
    const g = o.gate, r = gateOpenRot(o);
    const dist = gateDistance(o);
    // MoveObject turns while it moves: a gate that only turns goes up a little (turnLift) so the turn takes its time
    const lift = dist < 0.001 ? turnLift(g.time, o.z) : 0;
    const oz = g.oz + lift;
    const speed = Math.max(dist, lift) / (g.time / 1000);
    const v = [o.x - center.x, o.y - center.y, o.z - center.z, o.rx || 0, o.ry || 0, o.rz || 0,
      g.ox - center.x, g.oy - center.y, oz - center.z, r.rx, r.ry, r.rz].map(x => fmt(x));
    // a slow speed keeps more decimals: 4 would make the turn up to 5% shorter or longer
    v.push(fmt(+speed.toFixed(lift ? 6 : 4)), fmt(g.range));
    L.push(`    {${v.join(', ')}}${k < n - 1 ? ',' : ''}${o.comment ? ` // ${o.comment}` : ''}`);
  });
  L.push('};');
  L.push(`// ${tr('Tecla a pé e tecla num veículo (0 = não abre assim): a constante, ou a soma das teclas apertadas juntas')}`);
  L.push(`stock const ${G}_Keys[${n}][2] = {`);
  gates.forEach((o, k) => {
    const v = gateKeyValues(o.gate), one = (x) => (x ? (MP_KEY.has(mpKey(x)) ? `_:${mpKey(x)}` : String(x)) : '0');
    const sums = [...new Set([v.foot, v.car])].filter(x => x && !MP_KEY.has(mpKey(x))).map(x => `${x} = ${keysIn(x).map(i => i[0]).join(' + ')}`);
    L.push(`    {${one(v.foot)}, ${one(v.car)}}${k < n - 1 ? ',' : ''}${sums.length ? ` // ${sums.join(', ')}` : ''}`);
  });
  L.push('};');
  L.push(`// ${tr('Tempo do movimento (ms), espera para fechar (ms), som (1 = sim)')}`);
  L.push(`stock const ${G}_Cfg[${n}][3] = {`);
  gates.forEach((o, k) => L.push(`    {${o.gate.time}, ${o.gate.closeDelay}, ${o.gate.sound ? 1 : 0}}${k < n - 1 ? ',' : ''}`));
  L.push('};');
  L.push(`stock ${dynamic ? 'STREAMER_TAG_OBJECT:' : ''}${G}_Obj[${n}];`);
  L.push(`stock ${G}_State[${n}]; // ${tr('0 fechado, 1 abrindo, 2 aberto, 3 fechando')}`);
  if (mixed) L.push(`stock const bool:${G}_Srv[${n}] = {${gates.map((o, k) => (server[k] ? 'true' : 'false')).join(', ')}}; // ${tr('true: objeto do servidor (um NPC anda em cima dele)')}`);
  const decl = L.splice(0).join('\n');
  L.push(`stock ${G}_Key(playerid, {KEY, _}:newkeys, {KEY, _}:oldkeys)`);
  L.push('{');
  L.push('    new where = IsPlayerInAnyVehicle(playerid) ? 1 : 0;');
  L.push(`    for (new i = 0; i < sizeof(${G}_Obj); i++)`);
  L.push('    {');
  L.push(`        if (${G}_State[i] != 0) continue; // ${tr('só um portão fechado abre')}`);
  L.push(`        new key = ${G}_Keys[i][where];`);
  L.push(`        if (key == 0 || (_:newkeys & key) != key || (_:oldkeys & key) == key) continue; // ${tr('todas as teclas apertadas, agora')}`);
  L.push(`        if (!IsPlayerInRangeOfPoint(playerid, ${G}_Pos[i][13], ${G}_Pos[i][0], ${G}_Pos[i][1], ${G}_Pos[i][2])) continue;`);
  L.push(`        ${G}_Move(i, true);`);
  L.push('    }');
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`stock ${G}_Move(gate, bool:open)`);
  L.push('{');
  L.push('    new p = open ? 6 : 0;');
  L.push(`    if (${G}_Cfg[gate][2]) ${G}_Sound(gate, 1153);`);
  L.push(`    ${G}_State[gate] = open ? 1 : 3;`);
  const to = `${G}_Pos[gate][p], ${G}_Pos[gate][p + 1], ${G}_Pos[gate][p + 2], ${G}_Pos[gate][12], ${G}_Pos[gate][p + 3], ${G}_Pos[gate][p + 4], ${G}_Pos[gate][p + 5]`;
  for (const l of byKind(`MoveObject(${srvObj}, ${to});`, `MoveDynamicObject(${G}_Obj[gate], ${to});`)) L.push(`    ${l}`);
  L.push('    return 1;');
  L.push('}');
  L.push('');
  L.push(`// ${tr('O som toca onde o portão está quando ele começa e quando para')}`);
  L.push(`stock ${G}_Sound(gate, soundid)`);
  L.push('{');
  L.push('    new Float:x, Float:y, Float:z;');
  for (const l of byKind(`GetObjectPos(${srvObj}, x, y, z);`, `GetDynamicObjectPos(${G}_Obj[gate], x, y, z);`)) L.push(`    ${l}`);
  L.push('    for (new p = 0; p < MAX_PLAYERS; p++)');
  L.push('    {');
  L.push('        if (IsPlayerConnected(p)) PlayerPlaySound(p, soundid, x, y, z);');
  L.push('    }');
  L.push('    return 1;');
  L.push('}');
  L.push('');
  // The end of a move: OnObjectMoved (server object) or OnDynamicObjectMoved (Streamer); server: which of the two called
  L.push(`// ${tr('Fim de um movimento (OnObjectMoved ou OnDynamicObjectMoved): aberto, espera e fecha; fechado, pronto para abrir de novo')}`);
  L.push(`stock ${G}_Moved(${['objectid', ...(mixed ? ['bool:server'] : [])].join(', ')})`);
  L.push('{');
  L.push(`    for (new gate = 0; gate < sizeof(${G}_Obj); gate++)`);
  L.push('    {');
  L.push(`        if (_:${G}_Obj[gate] != objectid${mixed ? ` || ${G}_Srv[gate] != server` : ''}) continue;`);
  L.push(`        if (${G}_Cfg[gate][2]) ${G}_Sound(gate, 1154);`);
  L.push(`        if (${G}_State[gate] == 1)`);
  L.push('        {');
  L.push(`            ${G}_State[gate] = 2;`);
  L.push(`            SetTimerEx("${G}_Close", ${G}_Cfg[gate][1], false, "i", gate);`);
  L.push('        }');
  L.push(`        else ${G}_State[gate] = 0;`);
  L.push('        return 1;');
  L.push('    }');
  L.push('    return 0;');
  L.push('}');
  L.push('');
  L.push(`forward ${G}_Close(gate);`);
  L.push(`public ${G}_Close(gate)`);
  L.push('{');
  L.push(`    if (${G}_State[gate] == 2) ${G}_Move(gate, false);`);
  L.push('    return 1;');
  L.push('}');
  const hooks = { OnPlayerKeyStateChange: [`${G}_Key(playerid, newkeys, oldkeys);`] };
  if (anySrv) hooks.OnObjectMoved = [`${G}_Moved(${['objectid', ...(mixed ? ['true'] : [])].join(', ')});`];
  if (anyDyn) hooks.OnDynamicObjectMoved = [`${G}_Moved(${['_:objectid', ...(mixed ? ['false'] : [])].join(', ')});`];
  return { decl, code: L.join('\n'), usage: [], hooks };
}

// Import: reads the settings arrays of exported gates and gives the gate to the objects created into Gate_<id>_Obj[k].
// masked: the source with the comments blanked; vars: variable name -> imported object.
export function importGates(masked, vars) {
  const rows = (body) => [...body.matchAll(/\{([^{}]*)\}/g)].map(m => m[1].split(',').map(s => s.trim()));
  const table = (name, cols) => new Map([...masked.matchAll(new RegExp(`\\b(Gate_\\w+)_${name}\\s*\\[[^\\]]*\\]\\s*\\[\\s*${cols}\\s*\\]\\s*=\\s*\\{([\\s\\S]*?)\\}\\s*;`, 'g'))].map(m => [m[1], rows(m[2])]));
  const cfgs = table('Cfg', 3), keys = table('Keys', 2), old = table('Cfg', 5);       // older versions: key, when, move time, close delay, sound in one array
  const token = (x) => String(x || '').replace(/^_\s*:\s*/, '');
  let count = 0;
  for (const m of masked.matchAll(/\b(Gate_\w+)_Pos\s*\[[^\]]*\]\s*\[\s*14\s*\]\s*=\s*\{([\s\S]*?)\}\s*;/g)) {
    const was = old.get(m[1]);
    const cfg = was ? was.map(c => c.slice(2)) : cfgs.get(m[1]) || [];
    rows(m[2]).forEach((p, k) => {
      const o = vars.get(`${m[1]}_Obj[${k}]`);
      if (!o || p.length < 14) return;
      const v = p.map(Number);
      const c = cfg[k] || [];
      const [foot, car] = (keys.get(m[1])?.[k] || []).map(token);
      const opens = was ? { trigger: token(was[k]?.[0]) === 'KEY_HORN' ? 'horn' : OLD_TRIGGERS[+was[k]?.[1]], key: token(was[k]?.[0]) }
        : foot === '0' ? { trigger: 'vehicle', key: car } : car === '0' ? { trigger: 'foot', key: foot } : { trigger: 'key', key: foot, carKey: car };
      const dist = Math.hypot(v[6] - v[0], v[7] - v[1], v[8] - v[2]), dz = v[8] - v[2];
      const time = c[0] !== undefined ? +c[0] : (v[12] > 0 ? Math.max(dist, 0.001) / v[12] * 1000 : undefined);
      // a gate that only turns went up a little (turnLift; 1 mm up to 4.6.0): it stays where it is
      const turns = dist <= 0.0011 || (Math.hypot(v[6] - v[0], v[7] - v[1]) < 0.0001 && dz > 0 && time > 0
        && [o.z, v[2]].some(z => Math.abs(dz - turnLift(time, z)) < 0.0005));
      o.gate = normalizeGate({
        ox: v[6] - v[0] + o.x, oy: v[7] - v[1] + o.y, oz: (turns ? v[2] : v[8]) - v[2] + o.z,
        orx: v[9], ory: v[10], orz: v[11], range: v[13],
        time,
        closeDelay: c[1], sound: c[2] === undefined ? true : +c[2] !== 0, ...opens,
      }, o);
      o.move = null;
      count++;
    });
  }
  return count;
}

// ---------------------------------------------------------------------------  test server (map.txt)
// K|object index|closed x|y|z|rx|ry|rz|open x|y|z|rx|ry|rz|move time|close delay|key on foot|key in a vehicle (0 = none)|range|sound
export function gateTestLine(o, objIdx) {
  const g = o.gate, r = gateOpenRot(o), keys = gateKeyValues(g);
  const p = [o.x, o.y, o.z].map(v => v.toFixed(5)).concat([o.rx || 0, o.ry || 0, o.rz || 0].map(v => v.toFixed(4)),
    [g.ox, g.oy, g.oz].map(v => v.toFixed(5)), [r.rx, r.ry, r.rz].map(v => v.toFixed(4)));
  return `K|${objIdx}|${p.join('|')}|${g.time}|${g.closeDelay}|${keys.foot}|${keys.car}|${g.range.toFixed(2)}|${g.sound ? 1 : 0}`;
}
