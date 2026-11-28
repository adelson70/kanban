// Arrastar e soltar: tarefas e colunas
import { h } from '../ui.js';
import { $, boardEl, columns, findCard, state } from './state.js';
import { api, safe } from './session.js';
import { EASE_OUT, cardEl, flash, flipCards, flipColumns, reduceMotion } from './motion.js';
import { renderBoard } from './board.js';

// ---------- Arrastar e soltar: tarefas
export let dragCardId = null;
export let placeholder = null;
export let dropTarget = null; // { container, after } atual, para animar só quando muda
export function setupCardDrag(el, id) {
  el.addEventListener('dragstart', (e) => {
    if (e.target !== el) return;
    e.stopPropagation();
    dragCardId = id;
    dropTarget = null;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `card:${id}`);
    placeholder = h('div', { className: 'drop-placeholder', style: { height: `${el.offsetHeight}px` } });
    boardEl.classList.add('is-dragging');
    // depois que o navegador captura a imagem do arraste, o card dá lugar ao espaço reservado
    setTimeout(() => {
      if (dragCardId !== id) return;
      el.parentNode.insertBefore(placeholder, el);
      el.classList.add('dragging');
    });
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    placeholder?.remove();
    placeholder = null;
    dragCardId = null;
    dropTarget = null;
    boardEl.classList.remove('is-dragging');
    document.querySelectorAll('.drag-over').forEach((x) => x.classList.remove('drag-over'));
    document.querySelectorAll('.column-empty.hidden').forEach((x) => x.classList.remove('hidden'));
  });
}
export function cardAfter(container, y) {
  return [...container.querySelectorAll('.card:not(.dragging)')].find((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
}
export function setupCardDrop(container, colId) {
  container.addEventListener('dragover', (e) => {
    if (dragCardId == null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const after = cardAfter(container, e.clientY);
    if (dropTarget && dropTarget.container === container && dropTarget.after === after) return;
    const entering = placeholder.parentNode !== container;
    dropTarget = { container, after };
    document.querySelectorAll('.drag-over').forEach((x) => { if (x !== container) x.classList.remove('drag-over'); });
    container.classList.add('drag-over');
    container.querySelector('.column-empty')?.classList.add('hidden');
    flipCards(() => { container.insertBefore(placeholder, after || container.querySelector('.show-more')); }, { duration: 180, enter: false });
    if (entering && !reduceMotion.matches) {
      placeholder.animate([{ height: '0px', opacity: 0 }, { height: placeholder.style.height, opacity: 1 }], { duration: 180, easing: EASE_OUT });
    }
  });
  container.addEventListener('dragleave', (e) => {
    if (!container.contains(e.relatedTarget)) {
      container.classList.remove('drag-over');
      if (!container.contains(placeholder)) container.querySelector('.column-empty')?.classList.remove('hidden');
    }
  });
  container.addEventListener('drop', safe(async (e) => {
    if (dragCardId == null) return;
    e.preventDefault();
    const id = dragCardId;
    const landing = placeholder?.getBoundingClientRect();
    const visibleIds = [...container.children].map((el) => (el === placeholder ? id : Number(el.dataset.cardId))).filter((x) => x && !Number.isNaN(x));
    const { card, col: from } = findCard(id);
    const to = columns().find((c) => c.id === colId);
    from.cards = from.cards.filter((c) => c.id !== id);
    const idx = visibleIds.indexOf(id);
    const prevId = visibleIds[idx - 1];
    const nextId = visibleIds[idx + 1];
    let insertAt = to.cards.length;
    if (prevId) insertAt = to.cards.findIndex((c) => c.id === prevId) + 1;
    else if (nextId) insertAt = to.cards.findIndex((c) => c.id === nextId);
    card.column_id = colId;
    to.cards.splice(Math.max(0, insertAt), 0, card);
    const seed = new Map(landing ? [[`c${id}`, landing]] : []);
    flipCards(renderBoard, { duration: 200, seed });
    flash(cardEl(id), 'settle');
    await api('PUT', `/api/columns/${colId}/cards`, { ids: to.cards.map((c) => c.id) });
  }));
}

// ---------- Arrastar e soltar: colunas
export let dragColId = null;
export function setupColumnDrag(colEl, head, id) {
  head.addEventListener('dragstart', (e) => {
    if (e.target !== head) return;
    dragColId = id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `col:${id}`);
    e.dataTransfer.setDragImage?.(colEl, 24, 16);
    requestAnimationFrame(() => colEl.classList.add('dragging'));
  });
  head.addEventListener('dragend', safe(async () => {
    colEl.classList.remove('dragging');
    if (dragColId == null) return;
    dragColId = null;
    const ids = [...boardEl.querySelectorAll('.column')].map((c) => Number(c.dataset.colId));
    state.board.columns.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    await api('PUT', '/api/columns/order', { ids });
  }));
}

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  boardEl.addEventListener('dragover', (e) => {
    if (dragColId == null) return;
    e.preventDefault();
    const dragging = boardEl.querySelector(`.column[data-col-id="${dragColId}"]`);
    const after = [...boardEl.querySelectorAll('.column:not(.dragging)')].find((c) => { const r = c.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    const ref = after || boardEl.querySelector('.add-column');
    if (dragging.nextElementSibling === ref) return;
    flipColumns(() => boardEl.insertBefore(dragging, ref), { duration: 220, enter: false });
  });
  boardEl.addEventListener('drop', (e) => { if (dragColId != null) e.preventDefault(); });
}
