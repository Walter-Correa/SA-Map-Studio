// SPDX-License-Identifier: MPL-2.0
// Notice of a newer release: asked once per version, then only the alert on the version history button remains
import { $ } from './common.js';
import { t, uiLocale } from './i18n.js';
import { saveNow } from './projects.js';

let info = null;

// The newer release found by the server, or null when there is none (or it could not be checked)
export const getUpdate = () => (info && info.ok && info.newer ? info : null);

export const updateDownloadUrl = (u) => u.download || u.url;

function refreshBadge() {
  const btn = $('#btnAbout');
  if (!btn) return;
  const u = getUpdate();
  const title = u ? `Update History - version ${u.version} available` : 'Update History';
  btn.classList.toggle('has-update', !!u);
  btn.title = title;
  btn.setAttribute('aria-label', title);
}

async function remember(version) {
  if (info) info.acknowledged = version;
  try {
    await fetch('/api/update_ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }) });
  } catch { /* asked again next time */ }
}

export async function initUpdateCheck() {
  try { info = await (await fetch('/api/update_check', { cache: 'no-store' })).json(); } catch { return; }
  const u = getUpdate();
  refreshBadge();
  if (!u || info.acknowledged === u.version) return;
  openUpdateDialog();
}

// Messages for the codes the server gives when updating from inside the editor
const UPDATE_ERRORS = {
  hash: 'O arquivo baixado não confere com o SHA-256 publicado na versão. Nada foi trocado.',
  exehash: 'O executável dentro do pacote não confere com o SHA-256 publicado. Nada foi trocado.',
  package: 'O pacote da versão não tem o executável esperado. Nada foi trocado.',
  notexe: 'O pacote da versão não tem um programa do Windows. Nada foi trocado.',
  nopackage: 'Essa versão não tem um pacote conferível para atualizar por aqui.',
  network: 'Não foi possível baixar a versão nova. Verifique a internet e tente de novo.',
  disk: 'Não foi possível gravar na pasta do programa. Nada foi trocado.',
  inuse: 'Uma cópia antiga do programa ainda está aberta. Feche-a e tente de novo.',
};
const updateError = (code) => UPDATE_ERRORS[code] || 'Não foi possível atualizar. Use Baixar agora.';

// The notice of a newer release. When the release has a checked package and the editor was opened by its launcher,
// "Atualizar agora" downloads it, checks its SHA-256 and installs it (the editor closes and opens again).
export function openUpdateDialog() {
  const u = getUpdate();
  const dlg = $('#dlgUpdate');
  if (!u || !dlg || dlg.open) return;
  const self = !!u.selfUpdate;
  const msg = $('#updMsg'), bar = $('#updBar'), fill = $('#updBarFill'), install = $('#updInstall'), now = $('#updNow'), later = $('#updLater');
  msg.textContent = self
    ? t('A versão {0} do SA Map Studio já está disponível (você usa a {1}). O editor pode baixar, conferir e instalar sozinho.', u.version, info.current)
    : t('A versão {0} do SA Map Studio já está disponível (você usa a {1}). Deseja baixar agora?', u.version, info.current);
  bar.hidden = true;
  $('#updHint').hidden = false;
  install.hidden = !self; install.disabled = false; install.textContent = install.dataset.ready === '1' ? 'Reiniciar e atualizar' : 'Atualizar agora';
  now.disabled = later.disabled = false;
  let answered = false, busy = false;
  const answer = (download) => {
    if (answered || busy) return;
    answered = true;
    remember(u.version);
    dlg.close();
    if (download) window.open(updateDownloadUrl(u), '_blank', 'noopener');
  };
  now.onclick = () => answer(true);
  later.onclick = () => answer(false);
  const fail = (code) => {
    busy = false;
    bar.hidden = true;
    msg.textContent = updateError(code);
    install.hidden = true;
    now.disabled = later.disabled = false;
  };
  const restart = async () => {
    install.disabled = true;
    msg.textContent = 'Salvando os projetos e fechando para atualizar.';
    try { await saveNow(); } catch { /* the window close saves again */ }
    try {
      const r = await (await fetch('/api/update_apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
      if (!r.ok) fail(r.error);
    } catch { /* the editor is closing */ }
  };
  install.onclick = async () => {
    if (busy) return;
    if (install.dataset.ready === '1') { restart(); return; }
    busy = true;
    remember(u.version);
    now.disabled = later.disabled = install.disabled = true;
    $('#updHint').hidden = true;
    bar.hidden = false; fill.style.width = '0%';
    let st;
    try { st = await (await fetch('/api/update_download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json(); } catch { fail('network'); return; }
    while (st && (st.phase === 'downloading' || st.phase === 'checking')) {
      const pct = st.total ? Math.min(100, 100 * st.done / st.total) : 0;
      fill.style.width = pct + '%';
      const mb = (n) => (n / 1048576).toLocaleString(uiLocale(), { maximumFractionDigits: 1 });
      msg.textContent = st.phase === 'checking' ? t('Conferindo o SHA-256 da versão {0}.', u.version) : t('Baixando a versão {0}: {1} de {2} MB.', u.version, mb(st.done), mb(st.total));
      await new Promise(r => setTimeout(r, 500));
      try { st = await (await fetch('/api/update_progress', { cache: 'no-store' })).json(); } catch { fail('network'); return; }
    }
    if (st?.phase !== 'ready') { fail(st?.error); return; }
    busy = false;
    fill.style.width = '100%';
    msg.textContent = t('A versão {0} foi baixada e conferida. O editor vai salvar, fechar e abrir já atualizado.', u.version);
    install.dataset.ready = '1';
    install.textContent = 'Reiniciar e atualizar';
    install.disabled = false;
  };
  dlg.oncancel = (e) => { if (busy) { e.preventDefault(); return; } answered || remember(u.version); answered = true; };
  dlg.showModal();
}
