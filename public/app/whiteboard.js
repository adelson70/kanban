// Lousa: whiteboard (Excalidraw) para esboçar ideias, sem vínculo com projetos ou tarefas.
// O pacote do Excalidraw (React incluso) só é baixado na primeira abertura. A cena é salva sozinha
// pouco depois de cada mudança; outra aba ou aparelho que salvar avisa pelo tempo real.
import { h, toast } from '../ui.js';
import { $, appEl } from './state.js';
import { AuthError, api } from './session.js';
import { errorState } from './board.js';
import { renderSidebar } from './sidebar.js';
import { renderHeader } from './toolbar.js';
import { createAgentPlayer, loadFonts } from './lousa-agent.js';

const BASE = new URL('../vendor/excalidraw/', import.meta.url).href;
const SAVE_DELAY = 800;
const lousaEl = $('#lousa');
const lousa = { open: false, seq: 0, lib: null, api: null, unmount: null, saved: '', timer: null, saving: false, again: false, failed: false, rev: 0 };
// alterações do agente (MCP) esperando a vez de serem encenadas; enquanto isso a Lousa não salva
const agent = { player: createAgentPlayer(), queue: [], current: null, busy: false, gen: 0 };
class Conflict extends Error {}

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

// Salvamento recusado (409): o agente mudou a lousa depois da última sincronia e o evento ainda não chegou.
// Junta a cena do servidor com a local (por id, vence a versão maior; o que só existe de um lado fica) e tenta de novo.
async function mergeServer() {
  const [lib, data] = await Promise.all([lousa.lib, api('GET', '/api/whiteboard')]);
  const a = lousa.api;
  if (!a) return;
  const local = new Map(a.getSceneElementsIncludingDeleted().map((e) => [e.id, e]));
  for (const e of lib.restoreElements(data.scene?.elements || [], null, { repairBindings: true, refreshDimensions: true })) {
    const l = local.get(e.id);
    if (!l || e.version > l.version) local.set(e.id, e);
  }
  const files = Object.values(data.scene?.files || {});
  if (files.length) a.addFiles(files);
  a.updateScene({ elements: [...local.values()], captureUpdate: lib.CaptureUpdateAction.NEVER });
  lousa.rev = data.rev;
}

async function save() {
  clearTimeout(lousa.timer);
  lousa.timer = null;
  if (!lousa.api || agent.busy) return; // o fim da encenação salva
  if (lousa.saving) { lousa.again = true; return; }
  const json = await serialize();
  if (json === lousa.saved) return;
  lousa.saving = true;
  try {
    const { elements, appState, files } = JSON.parse(json);
    const put = (base) => api('PUT', '/api/whiteboard', { scene: { elements, appState, files }, base })
      .catch((e) => { throw e.status === 409 ? new Conflict(e.message) : e; });
    try {
      lousa.rev = (await put(lousa.rev)).rev;
      lousa.saved = json;
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      await mergeServer();
      lousa.again = true; // grava a cena mesclada logo em seguida
    }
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
    lousa.rev = data.rev;
    lousa.unmount = lib.mountExcalidraw(host, {
      initialData: data.scene ? { ...data.scene, scrollToContent: true } : null,
      onApi: async (a) => {
        if (seq !== lousa.seq || !a) return;
        lousa.api = a;
        // a primeira mudança depois de montar não deve regravar a cena que acabou de chegar
        await new Promise(requestAnimationFrame);
        if (seq !== lousa.seq) return;
        lousa.saved = await serialize();
        // textos criados pelo agente com a Lousa fechada têm o tamanho estimado pelo servidor: mede de novo,
        // com a fonte já carregada (a correção vai junto no próximo salvamento)
        const els = a.getSceneElementsIncludingDeleted();
        if (!els.some((e) => e.type === 'text')) return;
        await loadFonts(els);
        if (seq !== lousa.seq || agent.busy) return;
        a.updateScene({ elements: lib.restoreElements(a.getSceneElementsIncludingDeleted(), null, { repairBindings: true, refreshDimensions: true }), captureUpdate: lib.CaptureUpdateAction.NEVER });
      },
      onChange: () => { if (seq === lousa.seq && lousa.api && lousa.saved && !agent.busy) scheduleSave(); },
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
  if (agent.busy) finishAgent().then(save); // o agente estava desenhando: grava o resultado final
  else if (lousa.timer || lousa.saving) save(); // grava o que ficou pendente antes de desmontar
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
  if (!lousa.open || !lousa.api || lousa.timer || lousa.saving || agent.busy) return;
  const seq = lousa.seq;
  try {
    const [lib, data] = await Promise.all([lousa.lib, api('GET', '/api/whiteboard')]);
    if (seq !== lousa.seq || !lousa.api || lousa.timer || lousa.saving || agent.busy || !data.scene) return;
    const files = Object.values(data.scene.files || {});
    if (files.length) lousa.api.addFiles(files);
    await loadFonts(data.scene.elements);
    if (seq !== lousa.seq || !lousa.api || lousa.timer || lousa.saving || agent.busy) return;
    lousa.api.updateScene({ elements: lib.restoreElements(data.scene.elements, null, { repairBindings: true, refreshDimensions: true }) });
    if (data.scene.appState?.viewBackgroundColor) applyBackground(lousa.api, lib, data.scene.appState.viewBackgroundColor);
    lousa.rev = data.rev;
    lousa.saved = await serialize();
  } catch { /* fica com a cena atual; a próxima gravação vence */ }
}

// Cor de fundo do canvas, vinda do agente ou de outra aba
function applyBackground(a, lib, color) {
  if (color && a.getAppState().viewBackgroundColor !== color) a.updateScene({ appState: { viewBackgroundColor: color }, captureUpdate: lib.CaptureUpdateAction.NEVER });
}

// O agente (MCP) mudou a lousa: encena com o cursor dele, um evento por vez, e salva no fim
// (o navegador mede os textos de verdade). Com a Lousa fechada não há o que mostrar: a cena vem ao abrir.
export function lousaAgent(d) {
  if (!lousa.open || !lousa.api || !(d.rev > lousa.rev)) return;
  agent.queue.push(d);
  if (!agent.busy) runAgent();
}

async function runAgent() {
  const seq = lousa.seq;
  const gen = ++agent.gen;
  const a = lousa.api;
  const cancelled = () => seq !== lousa.seq || lousa.api !== a || gen !== agent.gen;
  agent.busy = true;
  try {
    const lib = await lousa.lib;
    while (agent.queue.length && !cancelled()) {
      const d = agent.queue.shift();
      agent.current = d;
      // fila grande (aba estava oculta, por exemplo): aplica direto em vez de encenar tudo
      if (d.action === 'background') applyBackground(a, lib, d.background);
      else await agent.player.play(a, lib, d, { cancelled, fast: agent.queue.length > 6 || document.visibilityState !== 'visible' });
      if (cancelled()) return;
      agent.current = null;
      lousa.rev = Math.max(lousa.rev, d.rev);
    }
  } catch (e) {
    console.error('lousa (agente):', e);
    if (!cancelled()) { finishAgent(); return; }
  }
  if (cancelled()) return; // finishAgent já cuidou
  agent.busy = false;
  agent.player.idle(a);
  save();
}

// Termina na hora (Lousa fechando, aba saindo de foco, erro): aplica o resultado do que estava sendo
// encenado e do que faltava, e interrompe a encenação em curso
function finishAgent() {
  const a = lousa.api;
  const pending = [agent.current, ...agent.queue.splice(0)].filter(Boolean);
  agent.gen++;
  agent.current = null;
  agent.busy = false;
  agent.player.reset();
  if (!a || !pending.length) return Promise.resolve();
  return lousa.lib.then(async (lib) => {
    for (const d of pending) {
      if (lousa.api !== a) return;
      if (d.action === 'background') applyBackground(a, lib, d.background);
      else await agent.player.apply(a, lib, d);
      lousa.rev = Math.max(lousa.rev, d.rev);
    }
  });
}

export function init() {
  // aba saindo de foco (ou fechando): grava já o que estiver pendente
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    if (agent.busy) finishAgent().then(save);
    else if (lousa.timer) save();
  });
}
