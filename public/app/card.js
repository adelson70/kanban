// Cartão de tarefa: desenho, menu, renomear, mover, excluir, nova tarefa
import { confirmDialog, createSelect, fmtDateShort, h, icon, openContextMenu, openDialog, openMenu, toast, withLoading } from '../ui.js';
import {
  $, PRIORITIES, PRIO_LABEL, SUBTASK_PREVIEW, boardEl, columns, findCard, isOverdue, prioPill, replaceCard,
  state,
} from './state.js';
import { api, safe } from './session.js';
import { animateOut, cardEl, flash, flipCards, travelCard } from './motion.js';
import { renderHeader } from './toolbar.js';
import { renderBoard } from './board.js';
import { openCard } from './panel.js';
import { placeholder, setupCardDrag } from './dnd.js';

// ---------- Cartão de tarefa
export const patchCard = async (id, data) => { const up = await api('PATCH', `/api/cards/${id}`, data); replaceCard(up); return up; };

export function renderCard(card) {
  const done = card.subtasks.filter((s) => s.done).length;
  const expanded = state.expanded.has(card.id);
  const subs = expanded ? card.subtasks : card.subtasks.slice(0, SUBTASK_PREVIEW);

  const subList = h('ul', { className: 'subtasks' }, subs.map((s) => h('li', {},
    h('label', { className: `check${s.done ? ' done' : ''}` },
      h('input', {
        type: 'checkbox', checked: s.done, className: 'checkbox',
        onchange: safe(async (e) => {
          const box = e.target;
          box.closest('.check').classList.toggle('done', box.checked);
          if (box.checked) { flash(box, 'just-checked'); flash(box.closest('.check'), 'just-done'); }
          s.done = box.checked;
          const cardNode = box.closest('.card');
          const total = card.subtasks.length;
          const doneNow = card.subtasks.filter((x) => x.done).length;
          cardNode.querySelector('.sub-count').textContent = `${doneNow}/${total} subtarefas`;
          if (box.checked && doneNow === total) flash(cardNode, 'celebrate');
          replaceCard(await api('PATCH', `/api/subtasks/${s.id}`, { done: box.checked }));
        }),
      }),
      h('span', {}, s.title)))));

  const subHead = h('div', { className: 'sub-head' },
    h('span', { className: 'sub-count' }, card.subtasks.length ? `${done}/${card.subtasks.length} subtarefas` : 'Subtarefas'),
    h('button', {
      type: 'button', className: 'icon-btn xs', 'aria-label': 'Adicionar subtarefa', 'data-tip': 'Adicionar subtarefa',
      onclick: () => {
        if (subList.querySelector('.sub-input')) return;
        const input = h('input', { className: 'input xs sub-input', placeholder: 'Nova subtarefa', maxlength: 300, 'aria-label': 'Nova subtarefa' });
        let busy = false;
        const finish = safe(async (save) => {
          if (busy) return;
          busy = true;
          const v = input.value.trim();
          if (save && v) {
            replaceCard(await api('POST', `/api/cards/${card.id}/subtasks`, { title: v }));
            state.expanded.add(card.id);
          }
          renderBoard();
          if (save && v) boardEl.querySelector(`.card[data-card-id="${card.id}"] .sub-head .icon-btn`)?.click();
        });
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); finish(true); }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
        subList.append(h('li', {}, input));
        input.focus();
      },
    }, icon('plus')));

  const more = card.subtasks.length > SUBTASK_PREVIEW ? h('button', {
    type: 'button', className: 'link-btn xs',
    onclick: () => { if (expanded) state.expanded.delete(card.id); else state.expanded.add(card.id); flipCards(renderBoard); },
  }, expanded ? 'Mostrar menos' : `Mostrar mais ${card.subtasks.length - SUBTASK_PREVIEW}`) : '';

  const foot = [
    card.due_date ? h('span', { className: `meta-item${isOverdue(card.due_date) ? ' overdue' : ''}`, 'data-tip': isOverdue(card.due_date) ? 'Entrega atrasada' : 'Data de entrega' },
      icon('clock'), fmtDateShort(card.due_date)) : null,
    (card.has_description ?? !!card.description) ? h('span', { className: 'meta-item', 'data-tip': 'Possui descrição' }, icon('text')) : null,
    card.comment_count ? h('span', { className: 'meta-item', 'data-tip': 'Comentários' }, icon('comment'), `${card.comment_count} comentário${card.comment_count > 1 ? 's' : ''}`) : null,
  ].filter(Boolean);

  const el = h('article', {
    className: 'card', draggable: true, tabIndex: 0, role: 'listitem', dataset: { cardId: card.id },
    'aria-label': `${card.title}${card.priority ? `, prioridade ${PRIO_LABEL[card.priority]}` : ''}`,
    onclick: (e) => { if (!e.target.closest('button, input, label, a, [role="button"]')) openCard(card.id); },
    onkeydown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter') openCard(card.id);
      if (e.key === 'F2') { e.preventDefault(); renameCardInline(card.id); }
    },
    oncontextmenu: (e) => cardContextMenu(e, card),
  },
  card.priority ? h('div', { className: 'card-top' }, prioPill(card.priority)) : '',
  h('button', {
      type: 'button', className: 'icon-btn xs card-menu', 'aria-label': `Ações da tarefa ${card.title}`, 'data-tip': 'Ações', 'aria-haspopup': 'menu',
      onclick: (e) => cardMenu(e.currentTarget, card),
    }, icon('dots-h')),
  h('h3', { className: 'card-title' }, card.title),
  h('div', { className: 'card-subtasks' }, subHead, subList, more),
  foot.length ? h('div', { className: 'card-foot' }, foot) : '');
  setupCardDrag(el, card.id);
  return el;
}

// Itens do menu da tarefa (botão ⋯ e clique direito)
export function cardMenuItems(card) {
  const { col } = findCard(card.id);
  return [
    { label: 'Editar', icon: 'pencil', onSelect: () => openCard(card.id) },
    { label: 'Renomear', icon: 'text', onSelect: () => renameCardInline(card.id) },
    {
      label: 'Mover para', icon: 'arrow-right',
      submenu: columns().map((c) => ({ label: c.title, checked: c.id === col?.id, disabled: c.id === col?.id, onSelect: () => moveCardTo(card.id, c.id) })),
    },
    {
      label: 'Prioridade', icon: 'priority',
      submenu: [{ value: '', label: 'Sem prioridade' }, ...PRIORITIES].map((p) => ({
        label: p.label, checked: card.priority === p.value,
        onSelect: safe(async () => { await patchCard(card.id, { priority: p.value }); flipCards(renderBoard); flash(cardEl(card.id)?.querySelector('.pill'), 'pop'); }),
      })),
    },
    { separator: true },
    { label: 'Excluir', icon: 'trash', danger: true, onSelect: () => deleteCard(card.id) },
  ];
}
export function cardMenu(anchor, card) {
  openMenu(anchor, cardMenuItems(card), { label: 'Ações da tarefa' });
}
export function cardContextMenu(e, card) {
  e.preventDefault();
  const el = e.currentTarget;
  let x = e.clientX;
  let y = e.clientY;
  if (!x && !y) { const r = el.getBoundingClientRect(); x = r.left + 16; y = r.top + 16; } // aberto pelo teclado
  el.classList.add('ctx-open');
  openContextMenu(x, y, cardMenuItems(card), { label: `Ações da tarefa ${card.title}`, onClose: () => el.classList.remove('ctx-open') });
}

// Renomear direto no card (Enter salva, Esc cancela)
export function renameCardInline(id) {
  const el = cardEl(id);
  const { card } = findCard(id);
  if (!el || !card) return;
  const titleEl = el.querySelector('.card-title');
  const input = h('textarea', { className: 'input sm card-rename', rows: 2, maxlength: 300, 'aria-label': 'Novo nome da tarefa' });
  input.value = card.title;
  el.draggable = false;
  let done = false;
  const finish = safe(async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== card.title) {
      await patchCard(id, { title: v });
      renderBoard();
      flash(cardEl(id));
      toast('Tarefa renomeada.', { type: 'success' });
    } else renderBoard();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  titleEl.replaceWith(input);
  input.focus();
  input.select();
}

export const moveCardTo = safe(async (id, toId) => {
  const { card, col: from } = findCard(id);
  const to = columns().find((c) => c.id === toId);
  if (!card || !to || from === to) return;
  from.cards = from.cards.filter((c) => c.id !== id);
  card.column_id = toId;
  travelCard(id, () => { to.cards.push(card); renderBoard(); });
  await api('PUT', `/api/columns/${toId}/cards`, { ids: to.cards.map((c) => c.id) });
  toast(`Tarefa movida para “${to.title}”.`, { type: 'success' });
});

export function deleteCard(id, after) {
  const { card } = findCard(id);
  if (!card) return;
  confirmDialog({
    title: 'Excluir tarefa?', danger: true, confirmLabel: 'Excluir tarefa',
    message: `“${card.title}” será excluída com suas subtarefas e comentários. Esta ação não pode ser desfeita.`,
    onConfirm: async () => {
      await api('DELETE', `/api/cards/${id}`);
      after?.();
      await animateOut(cardEl(id));
      const { col } = findCard(id);
      if (col) col.cards = col.cards.filter((c) => c.id !== id);
      flipCards(renderBoard, { enter: false });
      renderHeader();
      toast('Tarefa excluída.', { type: 'success' });
    },
  });
}

export function newTaskDialog() {
  const cols = columns();
  if (!cols.length) return;
  let colId = cols[0].id;
  const input = h('input', { className: 'input', id: 'nt-title', placeholder: 'O que precisa ser feito?', maxlength: 300 });
  const error = h('div', { className: 'field-error', role: 'alert' });
  const colSelect = createSelect({ options: cols.map((c) => ({ value: c.id, label: c.title })), value: colId, ariaLabel: 'Coluna', onChange: (v) => { colId = v; } });
  const form = h('form', { className: 'form', novalidate: true },
    h('div', { className: 'field' }, h('label', { className: 'label', for: 'nt-title' }, 'Título'), input, error),
    h('div', { className: 'field' }, h('span', { className: 'label' }, 'Coluna'), colSelect));
  let dlg;
  const submit = async (btn) => {
    const title = input.value.trim();
    if (!title) { error.textContent = 'Informe um título.'; input.classList.add('invalid'); input.focus(); return; }
    await withLoading(btn, async () => {
      try {
        const card = await api('POST', '/api/cards', { column_id: colId, title });
        columns().find((c) => c.id === colId).cards.push(card);
        renderBoard();
        dlg.close(true);
        toast('Tarefa criada.', { type: 'success' });
        openCard(card.id);
      } catch (e) { error.textContent = e.message; }
    });
  };
  input.addEventListener('input', () => { error.textContent = ''; input.classList.remove('invalid'); });
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(dlg.footer.querySelector('.btn.primary')); });
  dlg = openDialog({
    title: 'Nova tarefa', size: 'sm', content: form, initialFocus: input,
    actions: [
      { label: 'Cancelar', variant: 'secondary', onClick: () => dlg.close() },
      { label: 'Criar tarefa', variant: 'primary', onClick: (e) => submit(e.currentTarget) },
    ],
  });
}
