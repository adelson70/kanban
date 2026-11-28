// Lousa: whiteboard (Excalidraw) para esboçar ideias, sem vínculo com projetos ou tarefas.
// O pacote do Excalidraw (React incluso) só é baixado na primeira abertura. A cena é salva sozinha
// pouco depois de cada mudança; outra aba ou aparelho que salvar avisa pelo tempo real.
import { h, toast } from '../ui.js';
import { $, appEl } from './state.js';
import { AuthError, api } from './session.js';
import { errorState } from './board.js';
import { renderSidebar } from './sidebar.js';
import { renderHeader } from './toolbar.js';

const BASE = new URL('../vendor/excalidraw/', import.meta.url).href;
const SAVE_DELAY = 800;
const lousaEl = $('#lousa');
const lousa = { open: false, seq: 0, lib: null, api: null, unmount: null, saved: '', timer: null, saving: false, again: false, failed: false };

export const isLousaOpen = () => lousa.open;

function loadLib() {
  if (!lousa.lib) {
    window.EXCALIDRAW_ASSET_PATH = BASE; // fontes servidas pelo próprio app (a CSP não deixa usar CDN)
    document.head.append(h('link', { rel: 'stylesheet', href: `${BASE}excalidraw.css` }));
    lousa.lib = import(`${BASE}excalidraw.js`).catch((e) => { lousa.lib = null; throw e; });
  }
  return lousa.lib;
}

// Cena no formato de arquivo .excalidraw (só os arquivos usados por algum elemento)
async function serialize() {
  const lib = await lousa.lib;
  const a = lousa.api;
  return lib.serializeAsJSON(a.getSceneElements(), a.getAppState(), a.getFiles(), 'local');
}

async function save() {
  clearTimeout(lousa.timer);
  lousa.timer = null;
  if (!lousa.api) return;
  if (lousa.saving) { lousa.again = true; return; }
  const json = await serialize();
  if (json === lousa.saved) return;
  lousa.saving = true;
  try {
    const { elements, appState, files } = JSON.parse(json);
    await api('PUT', '/api/whiteboard', { scene: { elements, appState, files } });
    lousa.saved = json;
    if (lousa.failed) { lousa.failed = false; toast('Lousa salva.', { type: 'success' }); }
  } catch (e) {
    if (!(e instanceof AuthError) && !lousa.failed) toast(`Não foi possível salvar a lousa: ${e.message}`, { type: 'error' });
    lousa.failed = true;
    lousa.timer = setTimeout(save, 5000); // tenta de novo
  } finally {
    lousa.saving = false;
    if (lousa.again) { lousa.again = false; save(); }
  }
}

function scheduleSave() {
  clearTimeout(lousa.timer);
  lousa.timer = setTimeout(save, SAVE_DELAY);
}

function setView(open) {
  appEl.classList.toggle('view-lousa', open);
  lousaEl.hidden = !open;
  if (open) localStorage.setItem('kanban.view', 'lousa'); else localStorage.removeItem('kanban.view');
  renderSidebar();
  renderHeader();
}

export async function openLousa() {
  if (lousa.open) return;
  lousa.open = true;
  setView(true);
  const seq = ++lousa.seq;
  lousaEl.setAttribute('aria-busy', 'true');
  lousaEl.replaceChildren(h('div', { className: 'lousa-loading' }, h('span', { className: 'sk sk-line' }), h('span', { className: 'sk sk-line short' })));
  try {
    const [lib, data] = await Promise.all([loadLib(), api('GET', '/api/whiteboard')]);
    if (seq !== lousa.seq) return; // fechada (ou reaberta) enquanto carregava
    const host = h('div', { className: 'lousa-host' });
    lousaEl.replaceChildren(host);
    lousa.saved = '';
    lousa.unmount = lib.mountExcalidraw(host, {
      initialData: data.scene ? { ...data.scene, scrollToContent: true } : null,
      onApi: async (a) => {
        if (seq !== lousa.seq || !a) return;
        lousa.api = a;
        // a primeira mudança depois de montar não deve regravar a cena que acabou de chegar
        await new Promise(requestAnimationFrame);
        if (seq === lousa.seq) lousa.saved = await serialize();
      },
      onChange: () => { if (seq === lousa.seq && lousa.api && lousa.saved) scheduleSave(); },
    });
  } catch (e) {
    if (e instanceof AuthError || seq !== lousa.seq) return;
    lousaEl.replaceChildren(errorState(e.message, () => { closeLousa(); openLousa(); }));
  } finally {
    if (seq === lousa.seq) lousaEl.removeAttribute('aria-busy');
  }
}

export function closeLousa() {
  if (!lousa.open) return;
  if (lousa.timer || lousa.saving) save(); // grava o que ficou pendente antes de desmontar
  lousa.seq++;
  lousa.open = false;
  const unmount = lousa.unmount;
  lousa.unmount = null;
  // o salvamento pendente ainda lê a cena; desmonta logo depois
  queueMicrotask(() => setTimeout(() => { unmount?.(); if (!lousa.open) { lousa.api = null; lousaEl.replaceChildren(); } }, 0));
  setView(false);
}

// Outra aba ou aparelho salvou a lousa: traz a cena nova, a menos que haja mudança local ainda não salva
// (nesse caso vale a última gravação)
export async function lousaUpdated() {
  if (!lousa.open || !lousa.api || lousa.timer || lousa.saving) return;
  const seq = lousa.seq;
  try {
    const [lib, data] = await Promise.all([lousa.lib, api('GET', '/api/whiteboard')]);
    if (seq !== lousa.seq || !lousa.api || lousa.timer || lousa.saving || !data.scene) return;
    const files = Object.values(data.scene.files || {});
    if (files.length) lousa.api.addFiles(files);
    lousa.api.updateScene({ elements: lib.restoreElements(data.scene.elements, null) });
    lousa.saved = await serialize();
  } catch { /* fica com a cena atual; a próxima gravação vence */ }
}

export function init() {
  // aba saindo de foco (ou fechando): grava já o que estiver pendente
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && lousa.timer) save(); });
}
