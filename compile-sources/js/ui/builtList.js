// SPDX-License-Identifier: MPL-2.0
// The list on top of each tab of Montar: what that tab already made in the project, to open again, find on the map, rename or delete.
// What it lists and the rules of the names: editor/builtNames.js.
import { app, esc, plural, toast, showPrompt } from './common.js';
import { t } from './i18n.js';
import { builtGroups, builtItems, nameTaken, renameBuilt, NAME_MAX } from '../editor/builtNames.js';

const HEADS = { path: 'Caminhos do projeto', repeat: 'Repetições do projeto', rooms: 'Construções do projeto', terrain: 'Terrenos do projeto' };
const OPEN = { path: 'Seleciona as peças deste caminho', repeat: 'Abre esta repetição para mudar', rooms: 'Abre a planta desta construção para mudar', terrain: 'Abre este terreno para mudar' };
const icon = (act, id, name, text, on = '') => `<button type="button" class="btn icon small" data-bl="${act}" data-id="${id}" title="${esc(text)}" aria-label="${esc(text)}"${on}><svg><use href="#i-${name}"/></svg></button>`;

export const listBox = (kind) => `<div class="built-list" data-built="${kind}" hidden></div>`;

// box: the element of listBox; current: the one being changed in the tab
export function drawList(box, current = null) {
  if (!box) return;
  const kind = box.dataset.built, list = builtGroups(app.project, kind);
  const html = !list.length ? '' : `<b>${esc(t(HEADS[kind]))} <span>(${list.length})</span></b><ul>${list.map(g => `
    <li${g.id === current ? ' class="on"' : ''}><button type="button" class="bl-name" data-bl="open" data-id="${g.id}" title="${esc(t(OPEN[kind]))}"${g.id === current ? ' aria-current="true"' : ''}><span translate="no">${esc(g.name || '-')}</span> <small>${esc(plural(g.uids.length, 'peça', 'peças'))}</small></button>
      ${icon('focus', g.id, 'focus', t('Mostrar no mapa'))}${icon('rename', g.id, 'edit', t('Renomear'))}${icon('delete', g.id, 'trash', t('Apagar do projeto'))}</li>`).join('')}</ul>`;
  box.hidden = !list.length;
  if (box._html !== html) { box._html = html; box.innerHTML = html; }
}

// The name typed for one, when it can have it (null: no, and why was said)
export function goodName(p, text, id = null) {
  const name = String(text || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  if (!name) { toast(t('O nome não pode ficar vazio'), 'warn'); return null; }
  const who = nameTaken(p, name, id);
  if (who) { toast(who === 'model' ? t('Já existe um modelo com o nome "{0}" neste projeto', name) : t('Já existe outro item do Montar com o nome "{0}"', name), 'warn', 4500); return null; }
  return name;
}

export async function askName(p, id) {
  const was = p.objects.find(o => o.group?.id === id)?.group.name || '';
  const text = await showPrompt({ title: t('Renomear'), desc: t('Novo nome para "{0}":', was), value: was });
  if (text === null || text === undefined || text === was) return;
  const name = goodName(p, text, id);
  if (name) renameBuilt(p, id, name);
}

export function showOnMap(p, id) {
  const uids = builtItems(p, id);
  app.editor.frameOn(() => ({ nodes: uids.map(u => app.editor.nodes.get(u)).filter(Boolean) }));
}

// on: { open(id), forget(id): the one being changed is going to be deleted }
export function bindList(box, on) {
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bl]');
    if (!b) return;
    const p = app.project, id = b.dataset.id, a = b.dataset.bl;
    if (a === 'open') on.open(id);
    else if (a === 'focus') showOnMap(p, id);
    else if (app.editor.isProjectReadonly(p)) toast('Esse projeto está como não editável', 'warn');
    else if (a === 'rename') await askName(p, id);
    else {
      const uids = builtItems(p, id), name = p.objects.find(o => o.group?.id === id)?.group.name || '';
      on.forget?.(id);
      p.removeItems(t('Apagar "{0}"', name), uids);
      app.editor.syncAll();
      toast(t('"{0}" apagado (Ctrl+Z traz de volta)', name), 'ok');
    }
  });
}
