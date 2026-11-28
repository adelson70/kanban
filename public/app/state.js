// Estado da tela, constantes e helpers de domínio
import { h, todayISO } from '../ui.js';

export const PRIORITIES = [
  { value: 'critica', label: 'Crítica' },
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'baixa', label: 'Baixa' },
];
export const PRIO_LABEL = Object.fromEntries(PRIORITIES.map((p) => [p.value, p.label]));
export const SUBTASK_PREVIEW = 3;
export const COLUMN_PAGE = 100; // cards desenhados por coluna antes do "Mostrar mais" (quadros enormes)
export const columnLimit = new Map();

export const $ = (sel, el = document) => el.querySelector(sel);
export const boardEl = $('#board');
export const state = {
  projects: [],
  projectId: Number(localStorage.getItem('kanban.project')) || null,
  board: null,
  loading: true,
  error: null,
  me: localStorage.getItem('kanban.me') || '',
  filters: { search: '' },
  expanded: new Set(), // cards com subtarefas expandidas
};

export const appEl = $('#app');
// ---------- Helpers de domínio
export const columns = () => state.board?.columns || [];
export function findCard(id) {
  for (const col of columns()) {
    const card = col.cards.find((c) => c.id === id);
    if (card) return { card, col };
  }
  return {};
}
export function replaceCard(updated) {
  const { col } = findCard(updated.id);
  if (col) col.cards = col.cards.map((c) => (c.id === updated.id ? updated : c));
}
export const isOverdue = (d) => d && d < todayISO();
export const activeFilterCount = () => (state.filters.search ? 1 : 0);
export function matches(card) {
  const f = state.filters;
  if (f.search && state.searchIds && !state.searchIds.has(card.id)) return false;
  return true;
}
export function prioPill(p) {
  return p ? h('span', { className: `pill prio-${p}` }, PRIO_LABEL[p]) : null;
}
