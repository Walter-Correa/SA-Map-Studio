// SPDX-License-Identifier: MPL-2.0
// The map of what the editor does, for the AI: every function, in the mode of the project, with the command that does it, or where the user does it. An AI that
// does not know that the editor builds rooms by itself puts the walls one by one. A new tool of the top bar goes in here (unmapped(), which the check of the
// control by AI in resource_check.py asks for).
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { isRows, TOOLS } from '../ui/topbar.js';
import { AiError } from './link.js';
import { COMMANDS, TYPES } from './commands.js';
import { ACTIONS, actionHere } from './actions.js';

const MENUS = { create: () => t('Criar'), map: () => t('Mapa'), resources: () => t('Recursos'), settings: () => '' };
const right = (part) => `${t('Selecione um objeto')} > ${part}`;

// The commands, by what they are for: the ones that build whole things come first
const GROUPS = [
  ['Ready builders: they make the whole thing in one command, with what goes in it. Look here first', ['ready_place', 'rooms', 'house', 'furnish', 'terrain', 'maze', 'arena', 'fence', 'along_street', 'along_path', 'track', 'scatter', 'repeat', 'place_set', 'add_race']],
  ['On the screen of the player', ['add_textdraws', 'change_textdraws', 'arrange_textdraws']],
  ['Things of the game', ['entrance', 'sequence', 'npc', 'cameras', 'race_points', 'world_limits', 'park_vehicles', 'add_vehicles', 'add_people', 'add_pickups', 'add_checkpoints', 'add_areas', 'add_map_icons', 'add_3d_texts', 'add_gang_zones', 'draw_gang_zones', 'set_start']],
  ['The game itself, in the mod of a Singleplayer project (game_streets, game_water, game_sky... of editor_action show how it is)', ['set_world', 'sky', 'radar', 'add_street', 'change_streets', 'add_water', 'change_water', 'dry_area', 'ground_plants', 'set_zone', 'zone_traffic', 'from_mod', 'handling', 'weapon', 'view_distance', 'replace_texture']],
  ['Objects one by one, and what they do', ['add_objects', 'own_model', 'paint', 'gate', 'move_along', 'attach', 'change', 'change_model']],
  ['Arranging what is there', ['move', 'rotate', 'align', 'to_ground', 'duplicate', 'delete', 'group', 'ungroup', 'separate_faces', 'find_replace', 'organize', 'diagnosis', 'project_options', 'reference_image', 'remove_buildings', 'edit_buildings', 'restore_buildings', 'import_code', 'video_path']],
];

// The functions of the editor. tool: its button of the top bar (part: what in it); by: the commands or tools that do it, or null: the user does it, for: what for
// (only: the mode it exists in; the ones of the top bar say it themselves)
const FUNCTIONS = [
  { tool: 'btnBuilder', part: () => t('Cômodos'), by: ['rooms', 'house', 'furnish'] },
  { tool: 'btnBuilder', part: () => t('Caminho de peças'), by: ['along_path', 'fence', 'along_street', 'track', 'ready_place'] },
  { tool: 'btnBuilder', part: () => t('Repetir seleção'), by: ['repeat'] },
  { tool: 'btnBuilder', part: () => t('Terreno'), by: ['terrain', 'terrain_info'] },
  { tool: 'btnAutoCreate', by: ['house', 'maze', 'arena'] },
  { tool: 'btnBrush', by: ['scatter', 'delete', 'favorites'] },
  { tool: 'btnDemolish', by: ['remove_buildings', 'restore_buildings', 'ground_plants', 'project_options'] },
  { tool: 'btnAi', by: ['chat'] },
  { tool: 'btnTraffic', by: ['add_street', 'change_streets', 'game_streets', 'traffic_file', 'play'] },
  { tool: 'btnWater', by: ['add_water', 'change_water', 'dry_area', 'game_water'] },
  { tool: 'btnDoors', by: ['entrance'] },
  { tool: 'btnRaces', by: ['add_race', 'race_points', 'change', 'play', 'test_map', 'export_map'] },
  { tool: 'btnCheckpoints', by: ['add_checkpoints'] },
  { tool: 'btnMapIcons', by: ['add_map_icons'] },
  { tool: 'btnGangZones', by: ['add_gang_zones', 'draw_gang_zones'] },
  { tool: 'btnAreas', by: ['add_areas', 'world_limits', 'sequence'] },
  { tool: 'btnAreas', part: () => t('Zonas do jogo'), by: ['set_zone', 'zone_traffic', 'game_zones', 'from_mod'], only: 'sp' },
  { tool: 'btnTextDraws', by: ['add_textdraws', 'change_textdraws', 'arrange_textdraws', 'look_textdraws', 'textdraw_helps', 'import_code'] },
  { tool: 'btn3DText', by: ['add_3d_texts'] },
  { tool: 'btnGoto', by: ['query_map', 'go_to', 'references'] },
  { tool: 'btnView', by: ['view', 'photo_video', 'video_path', 'reference_image'] },
  { tool: 'btnDiagnosis', by: ['query_map', 'diagnosis', 'diagnosis_always'] },
  { tool: 'btnVersions', by: ['versions'] },
  { tool: 'btnMeasure', by: ['query_map'] },
  { tool: 'btnMods', by: ['game_mods', 'show_mods', 'mods_last'] },
  { tool: 'btnModels', by: ['own_model', 'own_models'] },
  { path: () => right(t('Exportar o modelo')), by: ['export_models'] },
  { path: () => `${t('Objetos')} > ${t('Favoritos')}`, by: ['favorites', 'find_models'] },
  { tool: 'btnSounds', by: ['sounds'] },
  { tool: 'btnColors', by: ['color'] },
  { tool: 'btnWorld', by: ['set_start', 'set_world', 'sky', 'game_sky', 'radar', 'game_radar', 'from_mod'] },
  { tool: 'btnData', by: ['handling', 'weapon', 'view_distance', 'replace_texture', 'game_data'] },
  { path: () => t('Projeto') + ' > ' + t('Vegetação removida'), by: ['ground_plants', 'game_plants'], only: 'sp' },
  { path: () => right(t('Materiais')), by: ['find_textures', 'paint'] },
  { path: () => right(t('Movimento')), by: ['move_along', 'play'] },
  { path: () => right(t('Portão ou porta')), by: ['gate', 'play'] },
  { path: () => right(t('Acoplar')), by: ['attach'] },
  { path: () => right(t('Grupo')), by: ['group', 'ungroup', 'organize'] },
  { path: () => right(t('Alinhar e distribuir')), by: ['align', 'rotate'] },
  { path: () => right(t('Animação')), by: ['change', 'npc', 'animations'] },
  { path: () => t('Projeto'), by: ['organize', 'map_list'] },
  { path: () => t('Projeto') + ' > ' + t('Localizar e substituir'), by: ['find_replace', 'find_in_project'] },
  { path: () => right(t('Salvar como conjunto')), by: ['sets', 'place_set'] },
  { path: () => right(t('NPC controlável (open.mp)')), by: ['npc', 'play'], only: 'mp' },
  { path: () => t('Câmeras'), by: ['cameras', 'play'], only: 'mp' },
  { path: () => t('Encaixe em grade'), by: ['editing'] },
  { path: () => `${t('Mover')}, ${t('Girar')}, ${t('Textura')}, ${t('Eixos das setas')}`, by: ['editing'] },
  { path: () => t('Importar'), by: ['import_code', 'import_map'] },
  { path: () => t('Exportar'), by: ['export_map'], only: 'mp' },
  { path: () => t('Exportar'), by: ['make_mod'], only: 'sp' },
  { path: () => t('Testar'), by: ['test_map', 'play_test', 'play_game', 'look_game', 'check_game'] },
  { path: () => t('Projetos'), by: ['projects'] },
  { path: () => `${t('Desfazer')}, ${t('Refazer')}`, by: ['undo_project'] },
  { tool: 'btnLanguage', by: ['settings'] },
  { tool: 'btnTheme', by: ['settings'] },
  { tool: 'btnHelp', by: ['settings'] },
  { path: () => t('Organizar a barra superior'), by: ['settings'] },
  { tool: 'btnAbout', by: ['use_window'] },
  { tool: 'btnLogs', by: ['messages', 'use_window'] },
];

// How the user asks, which is seldom by the name of a function, and what answers it. [what they say, what to do, the commands it needs (one of them exists in this mode: it is shown)]
const WAYS = [
  ['a whole place: a square, a military base, a police checkpoint or roadblock, a street closed by a gate, a camp, a market or fair', 'ready_place makes it at once; then change what they asked different (a wall in place of the fence, more of something). For another kind of closed place (a condo, a yard, a prison): fence with area and openings, a gate in the opening, and what goes in it', ['ready_place']],
  ['a room gets other furniture, becomes another kind of room, has more, less or no furniture', 'furnish with items (one uid of the construction) and rooms { "r1": "bathroom" }: the whole old set goes out and the new one comes in. Another arrangement of the same: another seed', ['furnish']],
  ['a room or a house bigger, smaller, with another shape, one more room, door or window, other walls or floor', 'query_map plan, then rooms with replace and the whole plan, changed: its furniture goes along. Never a second construction beside it or over it', ['rooms']],
  ['other things in place of these: other trees, another lamp, this car in another model', 'change_model (each one keeps its place); find_replace for all the project', ['change_model']],
  ['another color, another material, a text on it', 'paint for objects; rooms with replace for the walls and floors of a construction; change for vehicles, people and texts', ['paint']],
  ['more of these, the same over there, a row, a ring, stairs', 'duplicate, repeat, along_street, along_path', ['duplicate']],
  ['this straight, turned, a bit to the side, on the ground, touching the wall', 'move, rotate, align, to_ground on what is there: never a new one', ['move']],
  ['green, a garden, a wood, rubbish, an abandoned look', 'scatter with a mix, over the area', ['scatter']],
  ['a hill, a valley, an island, flat ground to build on', 'terrain; with terrain, it changes the one that is there', ['terrain']],
  ['empty this, clean the place, take the houses away', 'delete for what is of the project, remove_buildings for what the game has there (its vegetation of the ground goes with ground_plants)', ['remove_buildings']],
  ['a door or a gate that opens; a lift, something that moves', 'gate; move_along', ['gate']],
  ['a door into another place, going into a shop', 'entrance, with one of the interiors the game has', ['entrance']],
  ['when the player gets there..., a mission, a tutorial', 'add_areas for one place; sequence for steps', ['sequence']],
  ['cars parked in the street, in front of a house, police cars', 'park_vehicles: along the kerb, in one command; add_vehicles for exact places', ['park_vehicles']],
  ['a ramp to jump, a square, a pond, a base, a camp, a market, a street closed', 'ready_place: the whole thing in one command, in a place where it fits', ['ready_place']],
  ['a race, a lap around this block, a track', 'add_race: with block it finds the streets around the block by itself; track for one with walls of its own', ['add_race']],
  ['people, a guard, somebody who walks about, sits, dances, smokes', 'add_people, with anim (editor_action animations finds them by what they show); npc for one that walks or drives in a server of open.mp', ['add_people']],
  ['a drawing, a logo or a name on the radar', 'draw_gang_zones: a text, a picture or the shape of a building, as gang zones', ['draw_gang_zones']],
  ['bring this map of a file into the project, a big one', 'import_map: straight into the project, of any size; import_code: into your draft, up to 1000 items', ['import_code']],
  ['a panel, a logo, a menu, a bar on the screen', 'add_textdraws; change_textdraws and arrange_textdraws for the ones that are there', ['add_textdraws']],
  ['the cars and people of the streets, a gang, the police of a place', 'change_streets, set_zone, zone_traffic', ['zone_traffic']],
  ['a pool, a lake, the sea higher', 'add_water, change_water, dry_area', ['add_water']],
  ['another weather, time or hour on the screen: make it rain, night, 10 at night, fog, a sunny day', 'view with set { "weather": "rain", "time": "22:00" }: the map in the editor changes at once. While a test in the editor runs, play_test with set', ['view']],
  ['the weather or the hour of the game, of the mod, of a place of the map', 'set_world, sky (Singleplayer); add_areas with the actions weather and time, for one place', ['set_world', 'add_areas']],
  ['the cinematic movement of the camera off, the camera faster or slower, see farther, the collision, hide something of the map', 'view', ['view']],
  ['the snap to the grid, turn by 45 degrees, the arrows of the object or of the world, the tool to rotate', 'editing', ['editing']],
  ['another language, the light theme, another key, a button of the bar, the side panels', 'settings', ['settings']],
  ['show me, take me there, a photo, a video', 'go_to, photo_video, play', ['go_to']],
  ['another project: a new one, open one, rename this one, show one together with this one (coexist), join them, close or delete one', 'projects, with do', ['projects']],
  ['something of the other project that is on the map too, one that coexists with this one', 'run_commands with project and its name: move, paint, add, delete there as here, when the user may change it; editor_action projects, beside with editable makes it so', ['move']],
  ['it flickers, floats, is wrong, is heavy', 'query_map problems, then diagnosis, separate_faces, to_ground', ['diagnosis']],
  ['as it was before', 'undo for your draft; undo_project for what they accepted; versions for long ago', ['undo_project']],
  ['test it for me, walk there, does it work, does the gate open, try the race', 'test_map "editor", then play_test: it walks, drives (lap: around the block; go with street: anywhere) and presses the keys, tells what happens and shows the screen of the player', ['play_test']],
  ['open the game with it, open the game again, close it', 'test_map: game, again, stop; status tells how it goes', ['test_map']],
  ['test it in the game for me, try it in the real GTA yourself while I work', 'test_map: game with behind true: the GTA opens out of sight of the user, for you alone; status (the state of the player, the errors), again and stop as always; check_game checks the map there by itself, script by script, and keeps the report for the user; play_game walks, drives, shoots, opens gates and starts races there, with the steps of play_test; look_game shows what is on its screen, or a place', ['test_map', 'check_game', 'play_game']],
  ['take the game back, go on with the test in the game I took over, continue in the one that is open', 'test_map "game" with behind: the same game leaves the screen of the user, as it is, after one question to them; then check_game with run "all" does what was left', ['test_map', 'check_game']],
  ['how the map looks in the game, look at its pictures, does anything look wrong', 'test_map "game" with behind, then check_game with run "views", again until none is left: every part of the map beside the editor, and what is painted unlike its equals. Say what you saw in each with note, then tell the user', ['test_map', 'check_game', 'look_game']],
  ['test everything, is it all right, find what is wrong and correct it', 'test_map "game" with behind, then check_game with run "all"; correct in the draft what failed, test_map "again", and check_game with run "failed", until all is right', ['test_map', 'check_game']],
  ['does it look the same in the game, is something missing there', 'look_game with compare, at the place: the game and the editor side by side; before it, test_map "game" with behind', ['look_game']],
  ['a button, an option or a window they name and nothing else here does', 'use_window: with only its name it tells what is there; then set and press', ['use_window']],
  ['try it, save it, put it in my server or in my game', 'test_map; projects with save; export_map (Multiplayer) or make_mod (Singleplayer)', ['test_map']],
];
const MEANING = `How to understand the user:
- They name what they see, not the function: take the whole of it. "The furniture" is all the furniture of that room; "the house", its walls, roof and furniture; "the street", both sides of it.
- Change, swap, turn into, instead of, redo: what was there goes out in the same run. Add, more, also, another: what is there stays. What they did not speak of stays as it is.
- "This", "here", "this room": what they selected; else the place they marked; else the room or the building they are in or look at. editor_status and each message of the chat say it.
- After a proposal, "bigger", "another color", "not like this" is about what you just made: change it, do not put another one beside it.
- Before showing, compare it with the request: is what had to go gone, is what had to stay there?
- When they say it is wrong, believe it: see what is there (query_map items, look), correct it, and only then answer. Do not explain the editor to them, unless they ask.
- Between two meanings, do the likeliest one and say in a few words what you understood. Ask before only when it would take away something of theirs, or be long to do again.`;

const here = (f) => { const only = f.only || TOOLS[f.tool]?.only; return !only || only === (app.project?.mode === 'sp' ? 'sp' : 'mp'); };
// (the bar of two rows has every button at once, without the menus)
export const pathOf = (f) => (f.path ? f.path() : [!isRows() && MENUS[TOOLS[f.tool].menu](), TOOLS[f.tool].name(), f.part?.()].filter(Boolean).join(' > '));
export const commandHere = (name) => Object.hasOwn(COMMANDS, name) && (!COMMANDS[name].only || COMMANDS[name].only === (app.project?.mode === 'sp' ? 'sp' : 'mp'));

// What was left out of this map: tools of the top bar, commands in no group, names that do not exist, and functions that no command or action does
const NOT_COMMANDS = ['chat', 'query_map', 'find_textures', 'find_models', 'look'];       // (tools of their own)
export function unmapped() {
  const tools = new Set(FUNCTIONS.map(f => f.tool)), listed = new Set(GROUPS.flatMap(g => g[1])), known = (k) => COMMANDS[k] || ACTIONS[k] || NOT_COMMANDS.includes(k);
  return [...Object.keys(TOOLS).filter(id => !tools.has(id)), ...Object.keys(COMMANDS).filter(k => !listed.has(k)), ...[...listed].filter(k => !COMMANDS[k]),
    ...[...FUNCTIONS.flatMap(f => f.by || []), ...WAYS.flatMap(w => w[2])].filter(k => !known(k)), ...FUNCTIONS.filter(f => !f.by).map(f => `${f.tool || f.path()} (nobody does it)`)];
}

export async function findCommands(a) {
  if (!a.names?.length) {
    const mode = app.project?.mode === 'sp' ? 'Singleplayer' : 'Multiplayer', all = FUNCTIONS.filter(here), left = all.filter(f => f.for);
    return [
      `All that the editor does in this project (${mode}) is here. Before using one for the first time, ask for it with names.`,
      '\n' + MEANING,
      '\nWhat they ask for, and what does it:\n' + WAYS.filter(([, , by]) => by.some(k => commandHere(k) || actionHere(k))).map(([say, how]) => `- ${say}: ${how}`).join('\n'),
      '\nThe commands of run_commands (they go into the draft, and the user accepts them):',
      ...GROUPS.filter(([, names]) => names.some(commandHere)).map(([title, names]) => `\n${title}:\n` + names.filter(commandHere).map(k => `${k}: ${COMMANDS[k].about}`).join('\n')),
      '\nWith editor_action (at once, or only to look):\n' + Object.keys(ACTIONS).filter(actionHere).map(k => `${k}: ${ACTIONS[k].about}`).join('\n'),
      '\nWhere the user finds the same in the editor (to tell them): ' + all.filter(f => f.by).map(f => `${pathOf(f)} (${f.by.filter(k => commandHere(k) || actionHere(k) || NOT_COMMANDS.includes(k)).join(', ')})`).join('; ') + '.',
      ...(left.length ? ['\nOnly the user does these. Say where they are:\n' + left.map(f => `${pathOf(f)}: ${f.for}`).join('\n')] : []),
    ].join('\n');
  }
  const out = [], known = a.names.filter(n => commandHere(n) || (!Object.hasOwn(COMMANDS, n) && actionHere(n))), guessed = [];
  for (const n of a.names) {
    if (known.includes(n)) { out.push(await tellOf(n)); continue; }
    if (Object.hasOwn(COMMANDS, n) || Object.hasOwn(ACTIONS, n)) { out.push(`${n}: it does not exist in this mode of the game.`); continue; }
    if ([...NOT_COMMANDS, 'editor_status', 'proposal', 'undo'].includes(n)) { out.push(`${n}: it is a tool of its own, as run_commands is. Call it directly.`); continue; }
    const { text, best } = nearTo(n);
    out.push(`${n}: there is no such command.${text}`); guessed.push(...best);
  }
  // (what a guess most likely meant is told whole, so that it does not take one more question)
  const meant = [...new Map(guessed.sort((x, y) => y[1] - x[1])).keys()].filter(k => !known.includes(k)).slice(0, 2);
  for (const k of meant) out.push(await tellOf(k));
  return out.join('\n\n');
}
async function tellOf(n) {
  const act = !Object.hasOwn(COMMANDS, n), c = act ? ACTIONS[n] : COMMANDS[n];
  return `${n}${act ? ' (with editor_action)' : ''}: ${c.about}\n` + Object.entries(c.args).map(([k, [type, about]]) => `  ${k}${type.endsWith('!') ? ' (needed)' : ''}: ${sayType(type.replace('!', ''), about)}`).join('\n') + (c.more ? '\n  ' + await c.more() : '');
}
// A name that does not exist is often a guess ("set_weather"): what does it, by the words of the guess. best: [[name, points]], the likeliest ones
const COMMON = new Set(['set', 'get', 'add', 'new', 'make', 'create', 'change', 'edit', 'list', 'use', 'the', 'map', 'editor', 'all', 'with', 'and', 'for', 'item', 'items', 'object', 'objects', 'option', 'options', 'command', 'commands']);
const ALL_OF_THEM = ' Call find_commands without names: it lists them all, with what each one answers.';
function nearTo(name) {
  const words = [...new Set(String(name).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/))].filter(w => w.length > 2 && !COMMON.has(w)).map(w => new RegExp(`\\b${w}`, 'i'));
  if (!words.length) return { text: ALL_OF_THEM, best: [] };
  const points = (k, c) => words.reduce((n, w) => n + (w.test(k.replace(/_/g, ' ')) ? 4 : Object.keys(c.args).some(x => w.test(x)) ? 2 : w.test(c.about) ? 1 : 0), 0);
  const asked = WAYS.filter(([say, , by]) => words.some(w => w.test(say)) && by.some(k => commandHere(k) || actionHere(k))).slice(0, 3), ways = asked.map(([say, how]) => `\n- ${say}: ${how}`);
  const near = [...Object.keys(COMMANDS).filter(commandHere).map(k => [k, points(k, COMMANDS[k])]), ...Object.keys(ACTIONS).filter(actionHere).map(k => [k, points(k, ACTIONS[k])])]
    .filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 5);
  // (how people ask says more than a word that is in a name)
  const best = [...asked.slice(0, 1).flatMap(([, , by]) => by.filter(k => commandHere(k) || actionHere(k)).slice(0, 1).map(k => [k, 5])), ...near.filter(([, n]) => n >= 4)];
  return { text: !near.length && !ways.length ? ALL_OF_THEM : (near.length ? ` Near it: ${near.map(([k]) => (Object.hasOwn(COMMANDS, k) ? k : `${k} (with editor_action)`)).join(', ')}.` : '') + ways.join(''), best };
}
const sayType = (bare, about) => (bare.includes('|') ? bare.split('|').join(' or ') + (about ? '; ' + about : '') : about + (['points', 'area', 'items'].includes(bare) ? ` (${TYPES[bare][1]})` : '') || TYPES[bare][1]);
// (for a name that was guessed: what is near it, when something is)
export const nearText = (name) => { const { text } = nearTo(name); return text === ALL_OF_THEM ? '' : text + '\n'; };
export const noCommand = (name) => new AiError(Object.hasOwn(COMMANDS, name) ? `${name}: it does not exist in this mode of the game.` : `${name}: there is no such command.${nearText(name)} They are: ${Object.keys(COMMANDS).filter(commandHere).join(', ')}.`);
