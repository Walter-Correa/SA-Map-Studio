// SPDX-License-Identifier: MPL-2.0
// A file of the streets of the computer of the user (NODES*.DAT of a mod, or the GPS.dat of the plugins of SA-MP) opened by the AI in the Traffic window, as the user
// does: it is changed apart from the project, with its own steps, and written only when the user allows it.
import { app } from '../ui/common.js';
import { t } from '../ui/i18n.js';
import { leaveTrafficFile, openTrafficFile, putTrafficFile, saveTrafficFile, trafficFile, undoTrafficFile } from '../ui/trafficPanel.js';
import { ACTIONS } from './actions.js';
import { checkArgs, COMMANDS, pick } from './commands.js';
import { copyData } from '../editor/project.js';
import { allowFiles, FILE_ABOUT, nameOf } from './files.js';
import { streetsText } from './gameLand.js';
import { Land } from './land.js';
import { AiError } from './link.js';

// The project, with the streets of the file in place of its own
const asProject = (f, traffic, more = {}) => Object.assign(Object.create(app.project), { traffic, trafficNet: f.net, ...more });
const stateOf = (f) => `${f.name}: ${f.changes} changes${f.dirty ? ', not saved' : ', all saved'}.${f.more > 0 ? ` The other ${f.more} files of points of its folder are changed and saved with it.` : ''}${f.gps ? ' This kind of file keeps no traffic lights, parking places or amount of traffic.' : ''}`;

ACTIONS.traffic_file = {
  look: (a) => Object.entries(a).every(([k, v]) => k === 'list' || v === undefined || v === null || v === false),
  about: 'a file of streets of the computer of the user, changed in place and not in the project: NODES*.DAT of a mod, or GPS.dat of the SA-MP plugins. Without arguments, says how it is', only: 'sp',
  args: { open: ['text', FILE_ABOUT.replace('C:/maps/tower.glb', 'C:/mod/NODES54.DAT')], list: ['any', 'what is in it: { at, radius, area, kind }, as game_streets'], add: ['any', 'a new street: the arguments of the command add_street'],
    change: ['any', 'the arguments of the command change_streets'], undo: ['yes', 'takes the last change of it back'], save: ['yes', 'writes the changes in the file (the one of before stays beside it, .bak)'], close: ['yes', 'the changes that were not saved are lost'] },
  ask(a) {
    const f = trafficFile(), n = Object.keys(a).filter(k => a[k] !== undefined && a[k] !== null && a[k] !== false);
    if (n.length > 1) throw new AiError('traffic_file: one thing at a time.');
    if (!f && n.length && n[0] !== 'open') throw new AiError('traffic_file: no file is open.');
    if (a.open && f?.dirty) throw new AiError(`traffic_file: ${f.name} is open, with changes that were not saved. Save it or close it first.`);
    if (a.save) return t('A IA quer salvar as mudanças no arquivo {0}. O de antes fica ao lado dele, com .bak no fim.', f.path);
    return a.close && f.dirty ? t('Fechar {0} sem salvar? As mudanças nele se perdem.', f.name) : '';
  },
  async run(a, job) {
    if (a.open) {
      const one = { path: a.open, kind: 'nodes' };
      await allowFiles('traffic_file', [one], job);
      if (!await openTrafficFile(one.path)) throw new AiError(`traffic_file: ${JSON.stringify(nameOf(one.path))} was not found, or it is not a file of points of the streets.`);
      return `Open. ${stateOf(trafficFile())}`;
    }
    const f = trafficFile();
    if (!f) return 'No file is open.';
    if (a.list) { checkArgs('traffic_file: list', ACTIONS.game_streets.args, a.list); return streetsText(asProject(f, f.traffic), a.list); }
    if (a.undo) return undoTrafficFile() ? `Taken back. ${stateOf(trafficFile())}` : 'There is nothing to take back.';
    if (a.save) { const r = await saveTrafficFile(); return `${r.ok ? '' : 'ERROR: '}${r.text}${r.out ? ` What changed in other areas was not saved, because their files are not in this folder (${r.out.map(n => `NODES${n}.DAT`).join(', ')}): streets that go from one area to another may end there.` : ''}`; }
    if (a.close) { leaveTrafficFile(); return 'Closed.'; }
    const name = a.add ? 'add_street' : a.change ? 'change_streets' : '';
    if (!name) return stateOf(f);
    const args = { ...(a.add || a.change) }, notes = [], lights = args.do === 'lights';
    checkArgs(name, COMMANDS[name].args, args);
    if (lights) args.pole = 0;                   // (the poles are objects of the map, and the file has none)
    const traffic = copyData(f.traffic), p = asProject(f, traffic, lights ? { objects: [] } : {}), draft = { names: new Map(), built: new Set(), live: app.project, rows: () => new Map() };
    const c = { p, draft, job, land: Land.of(app.project), touched: [], note: (x) => notes.push(x), add: () => [], trust() {} };
    c.pick = (v, o) => pick(c, v, o);
    await COMMANDS[name].run(c, args);
    putTrafficFile(p.traffic);
    return [...notes, stateOf(trafficFile())].join('\n');
  },
};
