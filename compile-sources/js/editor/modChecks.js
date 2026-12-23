// SPDX-License-Identifier: MPL-2.0
// Map diagnosis: the project beside the other mods of the player's Modloader folder (Singleplayer): files both change, ids two models
// want and models the project takes from a mod. Who wins is told as the Modloader decides it (world/gameMods.js).
import { registerCheck } from './diagnosis.js';
import { t } from '../ui/i18n.js';
import { fileName } from '../world/gameMods.js';
import { beatsEditor, modIsShown, modScan, putEditorLast, showMod } from '../ui/gameMods.js';
import { gameFilesOf, hasInstalled, installedIds, limitsHit, LIMITS_NAME, LIMITS_URL, newModels, sceneWinner } from '../ui/singleplayer.js';

const names = (mods) => [...new Set(mods.map(m => m.folder))].join(', ');
const files = (set) => { const a = [...set]; return a.slice(0, 5).join(', ') + (a.length > 5 ? ` +${a.length - 5}` : ''); };
const activeMods = () => (modScan()?.mods || []).filter(m => !m.off);
// The items of the project with a model of a mod
const itemsOf = (p) => [...p.objects, ...p.vehicles, ...(p.pickups || []), ...(p.actors || [])];
const modelOf = (o) => o.skin ?? o.model;

// The same file changed by the project and by another mod
registerCheck('mod-files', 'sp', (ctx) => {
  const mine = gameFilesOf(ctx.project), later = new Map(), again = new Map(), unseen = new Map(), lost = new Map();
  if (!mine.size) return [];
  for (const m of activeMods()) for (const [rel, , , flag] of m.files) {
    const name = fileName(rel.toLowerCase());
    if (!mine.has(name) || name === 'water.dat') continue;            // (the Modloader joins the water of both)
    const scene = /\.(ipl|zon)$/.test(name) && !flag;                     // (the order of these is another: see readOrder in world/gameMods.js)
    if (scene && lost.get(name) === undefined) lost.set(name, hasInstalled(modScan(), ctx.project, name) ? sceneWinner(modScan(), ctx.project, name) : '');
    const to = scene ? (lost.get(name) === m.folder ? again : modIsShown(m.folder) ? null : unseen) : beatsEditor(m) ? later : modIsShown(m.folder) ? null : unseen;
    if (to) { if (!to.has(m)) to.set(m, new Set()); to.get(m).add(name); }
  }
  const out = [], list = (map) => new Set([...map.values()].flatMap(s => [...s]));
  if (later.size) {
    const mods = [...later.keys()];
    out.push({ level: 'warn', kind: 'later', uids: [],
      text: t('O projeto e outro mod mudam o mesmo arquivo ({0}), e no jogo vale o do mod: {1}. As suas mudanças nesse arquivo não vão aparecer. Dê mais prioridade aos mods do editor e instale o seu de novo.', files(list(later)), names(mods)),
      fix: { label: t('Dar prioridade aos mods do editor'), run: () => putEditorLast(mods) } });
  }
  if (again.size) {
    out.push({ level: 'warn', kind: 'again', uids: [],
      text: t('O projeto instalado e outro mod mudam o mesmo arquivo ({0}), e no jogo vale o do mod: {1}. Instale o projeto de novo: o editor arruma os arquivos para valer o seu.', files(list(again)), names([...again.keys()])) });
  }
  if (unseen.size) {
    const mods = [...unseen.keys()];
    out.push({ level: 'warn', kind: 'unseen', uids: [],
      text: t('O projeto muda um arquivo que outro mod também muda ({0}), e esse mod está escondido no editor: {1}. No jogo vale o do projeto, feito sem as mudanças do mod. Mostre o mod e instale o seu de novo para ter as duas.', files(list(unseen)), names(mods)),
      fix: { label: t('Mostrar o mod'), run: () => mods.forEach(m => showMod(m.folder)) } });
  }
  return out;
}, { slow: true });

// Models of other mods: the player of the project needs them; one that is gone or whose id has another model now
registerCheck('mod-models', 'sp', (ctx) => {
  const p = ctx.project, gd = ctx.gd, out = [], uses = new Map(), gone = new Map(), other = new Map(), asleep = new Map();
  for (const o of itemsOf(p)) {
    const id = modelOf(o), def = gd.models.get(id), was = p.modModels[id];
    const put = (map, key) => { if (!map.has(key)) map.set(key, { uids: [], ids: new Set() }); map.get(key).uids.push(o.uid); map.get(key).ids.add(id); };
    if (was?.mod === 'SA-MP') continue;                                // (see mod-ids)
    if (was && def?.model !== was.model) {
      if (activeMods().some(m => m.folder === was.mod) && !modIsShown(was.mod)) put(asleep, was.mod);
      else put(def ? other : gone, was.mod);
    }
    else if (def?.mod) put(uses, def.mod);
  }
  for (const [mod, e] of gone) out.push({ level: 'error', kind: 'gone', uids: e.uids, text: t('O projeto usa modelos do mod {0}, que não está ligado no jogo ({1}): eles não aparecem. Instale o mod na pasta modloader ou troque os modelos.', mod, files(e.ids)) });
  for (const [mod, e] of other) out.push({ level: 'error', kind: 'other', uids: e.uids, text: t('O ID era de um modelo do mod {0} e agora é de outro modelo ({1}): no jogo aparece o errado. Confira os mods ligados ou troque os modelos.', mod, files(e.ids)) });
  for (const [mod, e] of asleep) out.push({ level: 'hint', kind: 'asleep', uids: e.uids, text: t('O projeto usa modelos do mod {0}, que está escondido no editor ({1}).', mod, files(e.ids)), fix: { label: t('Mostrar o mod'), run: () => showMod(mod) } });
  for (const [mod, e] of uses) out.push({ level: 'hint', kind: 'uses', uids: e.uids, text: t('O projeto usa modelos do mod {0}: quem instalar o seu mod precisa ter esse também, senão o jogo fecha ao carregar.', mod) });
  return out;
});

// Ids: of the project installed in the game and another mod, and of two mods with each other
registerCheck('mod-ids', 'sp', (ctx) => {
  const out = [], ids = ctx.gd.modIds;
  if (!ids?.size) return out;
  // (an IDE the game does not load does not count: see the notes of the mod)
  const on = (list) => list.filter(e => !e.off && !ctx.gd.layer?.notes.get(e.mod)?.some(n => n.file === e.file)), mine = [];
  // (a model of SA-MP goes into the mod with its own id, so installing again does not help)
  const p = ctx.project, samp = new Map();
  for (const o of itemsOf(p)) {
    const id = modelOf(o), e = p.modModels[id]?.mod === 'SA-MP' ? on(ids.get(id) || []) : [];
    if (e.length) samp.set(id, { mods: e.map(x => x.mod), uids: [...(samp.get(id)?.uids || []), o.uid] });
  }
  for (const [id, e] of samp) {
    out.push({ level: 'error', kind: 'samp', uids: e.uids,
      text: t('O modelo {0} do SA-MP usa o ID {1}, que é de outro modelo no mod {2}: no jogo só um deles aparece. Troque o objeto por outro ou desligue o mod.', p.modModels[id].model, id, [...new Set(e.mods)].join(', ')) });
  }
  for (const id of installedIds(p)) { if (samp.has(id)) continue; const e = on(ids.get(id) || []); if (e.length) mine.push([id, e]); }
  if (mine.length) {
    out.push({ level: 'error', kind: 'mine',
      text: t('O mod deste projeto, instalado no jogo, usa um ID que outro mod também usa ({0}): {1}. Instale o projeto de novo e o editor escolhe outro ID.', files(new Set(mine.map(([id]) => id))), [...new Set(mine.flatMap(([, e]) => e.map(x => x.mod)))].join(', ')) });
  }
  const twice = new Map();
  for (const [id, list] of ids) {
    const now = ctx.gd.models.get(id), e = on(list);
    if (e.length < 2 || !now?.mod || new Set(e.map(x => x.model)).size < 2) continue;
    const key = [...new Set(e.map(x => x.mod))].join(', ');
    if (!twice.has(key)) twice.set(key, { ids: new Set(), wins: now.mod });
    twice.get(key).ids.add(id);
  }
  for (const [mods, e] of twice) {
    out.push({ level: 'warn', kind: 'twice',
      text: t('Mods do jogo usam o mesmo ID para modelos diferentes ({0}): {1}. Só aparece o modelo de {2}. Desligue um deles ou procure uma versão com outros IDs.', files(e.ids), mods, e.wins) });
  }
  return out;
});

// More new models than the game has room for without a limit adjuster (see MODEL_ROOM): the game closes while it loads
registerCheck('model-room', 'sp', (ctx) => {
  const n = modScan()?.limits ? null : newModels(ctx.project);
  if (!n?.over || n.common + n.timed === n.parts.mods) return [];
  return [{ level: 'error', uids: [], link: { url: LIMITS_URL, text: LIMITS_NAME },
    text: t('Passa dos limites do jogo original: {0}. Sem um ampliador de limites na pasta do jogo, como o {1}, ele fecha ao carregar. Contam os modelos próprios, os objetos do SA-MP, cada objeto com textura ou cor trocada, as distâncias de visão alteradas e os modelos dos outros mods.', limitsHit(n).join('; '), LIMITS_NAME) }];
});
