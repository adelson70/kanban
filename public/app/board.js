// Quadro e colunas: carregar, desenhar, criar, renomear, mover e excluir
import { confirmDialog, h, icon, openMenu, promptDialog, toast, withLoading } from '../ui.js';
import { $, COLUMN_PAGE, activeFilterCount, boardEl, columnLimit, columns, matches, replaceCard, state } from './state.js';
import { api, safe } from './session.js';
import { EASE_OUT, animateOut, flash, flipCards, flipColumns, prevCounts, reduceMotion, staggerIn } from './motion.js';
import { loadProjects } from './projects.js';
import { clearFilters, renderHeader, runSearch } from './toolbar.js';
import { renderCard } from './card.js';
import { activePanel, markActiveCard } from './panel.js';
import { placeholder, setupCardDrop, setupColumnDrag } from './dnd.js';

// ---------- Estados de tela
export function emptyState(ic, title, text, action) {
  return h('div', { className: 'empty' }, h('span', { className: 'empty-ico' }, icon(ic)), h('div', { className: 'empty-title' }, title),
    text ? h('p', { className: 'empty-text' }, text) : '', action || '');
}
export function errorState(message, retry) {
  return h('div', { className: 'empty error' }, h('span', { className: 'empty-ico' }, icon('alert')), h('div', { className: 'empty-title' }, 'Não foi possível carregar'),
    h('p', { className: 'empty-text' }, message),
    h('button', { type: 'button', className: 'btn secondary', onclick: retry }, icon('refresh'), 'Tentar novamente'));
}
export function skeletonRows(n) {
  return Array.from({ length: n }, () => h('li', { className: 'sk-row', 'aria-hidden': 'true' }, h('span', { className: 'sk sk-circle' }),
    h('span', { className: 'sk-lines' }, h('span', { className: 'sk sk-line' }), h('span', { className: 'sk sk-line short' }))));
}
export function skeletonBoard() {
  return [3, 2, 1, 2].map((n) => h('section', { className: 'column', 'aria-hidden': 'true' },
    h('div', { className: 'column-head' }, h('span', { className: 'sk sk-title' })),
    h('div', { className: 'cards' }, Array.from({ length: n }, () => h('div', { className: 'card sk-card' },
      h('span', { className: 'sk sk-pill' }), h('span', { className: 'sk sk-line' }), h('span', { className: 'sk sk-line short' }),
      h('span', { className: 'sk sk-circle' }))))));
}

// ---------- Quadro
export async function loadBoard({ silent = false } = {}) {
  if (!state.projectId) return;
  if (!silent) { state.loading = true; state.error = null; renderBoard(); }
  try {
    state.board = await api('GET', `/api/projects/${state.projectId}/board`);
    state.error = null;
    // o quadro traz só o resumo; o card aberto no painel precisa continuar completo
    if (activePanel) api('GET', `/api/cards/${activePanel.id}`).then(replaceCard).catch(() => {});
    if (state.filters.search) runSearch();
  } catch (e) {
    if (silent && state.board) throw e;
    state.error = e.message;
  } finally {
    state.loading = false;
  }
  renderHeader();
  renderBoard();
  if (!silent) {
    staggerIn();
    if (!reduceMotion.matches) $('#project-name').animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE_OUT });
  }
}

export function renderBoard() {
  boardEl.setAttribute('aria-busy', String(state.loading));
  const notice = $('#board-notice');
  notice.replaceChildren();
  if (state.loading) { boardEl.replaceChildren(...skeletonBoard()); return; }
  if (state.error) { boardEl.replaceChildren(errorState(state.error, () => loadProjects().then(() => loadBoard()).catch((e) => toast(e.message, { type: 'error' })))); return; }
  const cols = columns();
  if (!cols.length) {
    boardEl.replaceChildren(emptyState('columns', 'Este projeto ainda não tem colunas',
      'Crie colunas para organizar as etapas do trabalho, como “A fazer” e “Concluído”.',
      h('button', { type: 'button', className: 'btn primary', onclick: () => newColumnDialog() }, icon('plus'), 'Adicionar coluna')));
    return;
  }
  const filtering = activeFilterCount() > 0;
  const total = cols.reduce((s, c) => s + c.cards.length, 0);
  const visible = cols.reduce((s, c) => s + c.cards.filter(matches).length, 0);
  if (filtering && total && !visible) {
    notice.append(h('div', { className: 'notice', role: 'status' }, icon('info'), h('span', {}, `Nenhuma tarefa encontrada para “${state.filters.search}”.`),
      h('button', { type: 'button', className: 'btn ghost sm', onclick: clearFilters }, 'Limpar busca')));
  }
  const sx = boardEl.scrollLeft;
  boardEl.replaceChildren(...cols.map((c, i) => renderColumn(c, i)), renderAddColumn());
  boardEl.scrollLeft = sx;
  if (activePanel) markActiveCard();
}

// ---------- Coluna
export function countBadge(col, visibleCount, filtering) {
  const prev = prevCounts.get(col.id);
  prevCounts.set(col.id, col.cards.length);
  const changed = prev != null && prev !== col.cards.length;
  return h('span', { className: `count${changed ? ' bump' : ''}`, 'aria-label': `${col.cards.length} tarefas` },
    filtering ? `${visibleCount}/${col.cards.length}` : String(col.cards.length));
}

export function renderColumn(col, index) {
  const visible = col.cards.filter(matches);
  const filtering = activeFilterCount() > 0;
  const limit = columnLimit.get(col.id) || COLUMN_PAGE;
  const cardsEl = h('div', { className: 'cards', dataset: { colId: col.id }, role: 'list', 'aria-label': `Tarefas em ${col.title}` }, visible.slice(0, limit).map(renderCard));
  if (visible.length > limit) {
    const rest = visible.length - limit;
    cardsEl.append(h('button', {
      type: 'button', className: 'link-btn show-more',
      onclick: () => { columnLimit.set(col.id, limit + COLUMN_PAGE); flipCards(renderBoard); },
    }, `Mostrar mais ${Math.min(rest, COLUMN_PAGE)} de ${rest.toLocaleString('pt-BR')}`));
  }
  if (!visible.length) {
    cardsEl.append(h('div', { className: 'column-empty' }, filtering && col.cards.length ? 'Nenhuma tarefa encontrada' : 'Nenhuma tarefa'));
  }
  setupCardDrop(cardsEl, col.id);

  const title = h('h2', { className: 'column-title', title: col.title }, col.title);
  let colEl;
  const head = h('div', { className: 'column-head', draggable: true },
    title,
    countBadge(col, visible.length, filtering),
    h('button', {
      type: 'button', className: 'icon-btn sm', 'aria-label': `Ações da coluna ${col.title}`, 'data-tip': 'Ações da coluna', 'aria-haspopup': 'menu',
      onclick: (e) => openMenu(e.currentTarget, [
        { label: 'Renomear coluna', icon: 'pencil', onSelect: () => renameColumnInline(col, head, title) },
        { label: 'Adicionar tarefa', icon: 'plus', onSelect: () => colEl.querySelector('.add-task-btn')?.click() },
        { separator: true },
        { label: 'Mover para a esquerda', icon: 'arrow-left', disabled: index === 0, onSelect: () => moveColumn(col, -1) },
        { label: 'Mover para a direita', icon: 'arrow-right', disabled: index === columns().length - 1, onSelect: () => moveColumn(col, 1) },
        { separator: true },
        { label: 'Excluir coluna', icon: 'trash', danger: true, onSelect: () => deleteColumn(col) },
      ], { label: `Ações da coluna ${col.title}` }),
    }, icon('dots-v')));
  title.addEventListener('dblclick', () => renameColumnInline(col, head, title));

  colEl = h('section', { className: 'column', dataset: { colId: col.id }, 'aria-label': col.title }, head, cardsEl, renderAddTask(col));
  setupColumnDrag(colEl, head, col.id);
  return colEl;
}

export function renameColumnInline(col, head, title) {
  const input = h('input', { className: 'input sm column-input', value: col.title, maxlength: 100, 'aria-label': 'Nome da coluna' });
  let done = false;
  const finish = safe(async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== col.title) {
      await api('PATCH', `/api/columns/${col.id}`, { title: v });
      col.title = v;
      toast('Coluna renomeada.', { type: 'success' });
    }
    renderBoard();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  head.draggable = false;
  title.replaceWith(input);
  input.focus();
  input.select();
}

export const moveColumn = safe(async (col, dir) => {
  const cols = columns();
  const i = cols.indexOf(col);
  const j = i + dir;
  if (j < 0 || j >= cols.length) return;
  [cols[i], cols[j]] = [cols[j], cols[i]];
  flipColumns(renderBoard, { duration: 320 });
  await api('PUT', '/api/columns/order', { ids: cols.map((c) => c.id) });
});

export function deleteColumn(col) {
  const n = col.cards.length;
  confirmDialog({
    title: 'Excluir coluna?', danger: true, confirmLabel: 'Excluir coluna',
    message: n ? `A coluna “${col.title}” e suas ${n} tarefa(s), com subtarefas e comentários, serão excluídas. Esta ação não pode ser desfeita.`
      : `A coluna “${col.title}” será excluída. Esta ação não pode ser desfeita.`,
    onConfirm: async () => {
      await api('DELETE', `/api/columns/${col.id}`);
      await animateOut(boardEl.querySelector(`.column[data-col-id="${col.id}"]`), { duration: 220 });
      state.board.columns = columns().filter((c) => c.id !== col.id);
      flipColumns(renderBoard, { enter: false });
      renderHeader();
      toast('Coluna excluída.', { type: 'success' });
    },
  });
}

export function newColumnDialog() {
  promptDialog({
    title: 'Nova coluna', label: 'Nome da coluna', placeholder: 'Ex.: Em revisão', confirmLabel: 'Criar coluna',
    onSubmit: async (title) => {
      state.board.columns.push(await api('POST', '/api/columns', { project_id: state.projectId, title }));
      flipColumns(renderBoard);
      boardEl.scrollTo({ left: boardEl.scrollWidth, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      toast('Coluna criada.', { type: 'success' });
    },
  });
}

// Formulário inline reutilizável (tarefa / coluna)
export function inlineForm({ placeholder, submitLabel, multiline, onSubmit, onCancel, ariaLabel }) {
  const field = multiline
    ? h('textarea', { className: 'input', rows: 2, placeholder, maxlength: 300, 'aria-label': ariaLabel })
    : h('input', { className: 'input', placeholder, maxlength: 100, 'aria-label': ariaLabel });
  const error = h('div', { className: 'field-error', role: 'alert' });
  const submitBtn = h('button', { type: 'submit', className: 'btn primary sm' }, submitLabel);
  const form = h('form', { className: 'inline-form', novalidate: true }, field, error,
    h('div', { className: 'row' }, submitBtn, h('button', { type: 'button', className: 'btn ghost sm', onclick: onCancel }, 'Cancelar')));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = field.value.trim();
    if (!v) { error.textContent = 'Informe um título.'; field.classList.add('invalid'); field.focus(); return; }
    await withLoading(submitBtn, async () => {
      try {
        await onSubmit(v);
        field.value = '';
        error.textContent = '';
        field.classList.remove('invalid');
      } catch (err) { error.textContent = err.message; }
    });
    if (field.isConnected) field.focus();
  });
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
  });
  field.addEventListener('input', () => { error.textContent = ''; field.classList.remove('invalid'); });
  requestAnimationFrame(() => field.focus());
  return form;
}

export function renderAddTask(col) {
  const wrap = h('div', { className: 'add-task' });
  const showButton = () => wrap.replaceChildren(h('button', { type: 'button', className: 'link-btn add-task-btn', onclick: showForm }, icon('plus'), 'Adicionar tarefa'));
  function showForm() {
    wrap.replaceChildren(inlineForm({
      placeholder: 'Título da tarefa', submitLabel: 'Adicionar', multiline: true, ariaLabel: `Nova tarefa em ${col.title}`,
      onCancel: showButton,
      onSubmit: async (title) => {
        const card = await api('POST', '/api/cards', { column_id: col.id, title });
        col.cards.push(card);
        const colEl = boardEl.querySelector(`.column[data-col-id="${col.id}"]`);
        const list = colEl.querySelector('.cards');
        list.querySelector('.column-empty')?.remove();
        if (matches(card)) {
          const el = renderCard(card);
          list.append(el);
          if (!reduceMotion.matches) el.animate([{ opacity: 0, transform: 'translateY(-6px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE_OUT });
        }
        const count = colEl.querySelector('.count');
        count.textContent = String(col.cards.length);
        prevCounts.set(col.id, col.cards.length);
        flash(count, 'bump');
        list.scrollTo({ top: list.scrollHeight, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      },
    }));
  }
  showButton();
  return wrap;
}

export function renderAddColumn() {
  const wrap = h('div', { className: 'add-column' });
  const showButton = () => wrap.replaceChildren(h('button', { type: 'button', className: 'link-btn', onclick: showForm }, icon('plus'), 'Adicionar coluna'));
  function showForm() {
    wrap.replaceChildren(inlineForm({
      placeholder: 'Nome da coluna', submitLabel: 'Adicionar coluna', ariaLabel: 'Nova coluna',
      onCancel: showButton,
      onSubmit: async (title) => {
        state.board.columns.push(await api('POST', '/api/columns', { project_id: state.projectId, title }));
        flipColumns(renderBoard);
        boardEl.scrollTo({ left: boardEl.scrollWidth, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        boardEl.querySelector('.add-column .link-btn')?.click();
      },
    }));
  }
  showButton();
  return wrap;
}
