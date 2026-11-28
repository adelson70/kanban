// Topo (busca e botão Novo) e cabeçalho do projeto
import { hasOpenLayer, icon, openMenu, toast } from '../ui.js';
import { $, appEl, columns, state } from './state.js';
import { AuthError, api } from './session.js';
import { flipCards } from './motion.js';
import { newProject } from './projects.js';
import { newColumnDialog, renderBoard } from './board.js';
import { newTaskDialog } from './card.js';

// ---------- Topo: busca, Novo, usuário
export const searchEl = $('#search');
export let searchSeq = 0;
// Busca no servidor (inclui a descrição, que não vem no resumo do quadro); ignora respostas antigas
export async function runSearch() {
  const q = searchEl.value.trim();
  const seq = ++searchSeq;
  if (!q) { state.filters.search = ''; state.searchIds = null; flipCards(renderBoard); return; }
  try {
    const { ids } = await api('GET', `/api/projects/${state.projectId}/search?q=${encodeURIComponent(q)}`);
    if (seq !== searchSeq) return;
    state.filters.search = q;
    state.searchIds = new Set(ids);
    flipCards(renderBoard);
  } catch (e) { if (!(e instanceof AuthError)) toast(e.message, { type: 'error' }); }
}
export let searchTimer;
// ---------- Cabeçalho do projeto
export function renderHeader() {
  const p = state.board?.project;
  const onLousa = appEl.classList.contains('view-lousa');
  $('#project-name').textContent = p?.name || '';
  $('#crumb-project').textContent = p?.name || '';
  $('#crumb-root').textContent = onLousa ? 'Lousa' : 'Projetos';
  document.title = onLousa ? 'Lousa · Kanban' : p ? `${p.name} · Kanban` : 'Kanban';
}

export function clearFilters() {
  state.filters.search = '';
  state.searchIds = null;
  searchSeq++;
  searchEl.value = '';
  $('#search-clear').hidden = true;
  renderBoard();
}

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  searchEl.addEventListener('input', () => {
    $('#search-clear').hidden = !searchEl.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 200);
  });
  $('#search-clear').addEventListener('click', () => {
    searchEl.value = '';
    $('#search-clear').hidden = true;
    state.filters.search = '';
    state.searchIds = null;
    searchSeq++;
    renderBoard();
    searchEl.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !hasOpenLayer() && !appEl.classList.contains('view-lousa') && !e.target.matches('input, textarea, [contenteditable]')) { e.preventDefault(); searchEl.focus(); }
  });
  $('#new-btn').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: 'Nova tarefa', icon: 'list-checks', disabled: !columns().length, onSelect: () => newTaskDialog() },
    { label: 'Nova coluna', icon: 'columns', onSelect: () => newColumnDialog() },
    { separator: true },
    { label: 'Novo projeto', icon: 'folder', onSelect: newProject },
  ], { label: 'Criar' }));
}
