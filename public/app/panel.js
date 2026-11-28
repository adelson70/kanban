// Painel de detalhes da tarefa: título, status, descrição, subtarefas e comentários
import { avatar, confirmDialog, fmtDate, fmtDateTime, h, icon, openDatePicker, openDialog, openMenu, toast, withLoading } from '../ui.js';
import { createRichEditor, isEmptyValue, renderRich } from '../rich.js';
import { clearDraft, draftSaver, getDraft, timeAgo } from '../drafts.js';
import { $, PRIORITIES, PRIO_LABEL, appEl, boardEl, columns, findCard, isOverdue, replaceCard, state } from './state.js';
import { AuthError, api, safe } from './session.js';
import { EASE_OUT, animateOut, cardEl, flash, reduceMotion } from './motion.js';
import { renderBoard, skeletonRows } from './board.js';
import { moveCardTo, patchCard } from './card.js';
import { placeholder } from './dnd.js';

// ---------- Detalhes da tarefa (diálogo)
export let activePanel = null; // { id, dlg } do painel de detalhes aberto
export function markActiveCard() {
  boardEl.querySelectorAll('.card.active').forEach((c) => c.classList.remove('active'));
  if (activePanel) cardEl(activePanel.id)?.classList.add('active');
}
export function openCard(id) {
  if (activePanel) {
    if (activePanel.id === id) { activePanel.dlg.el.querySelector('.title-input')?.focus(); return; }
    const prev = activePanel;
    const closing = prev.dlg.close();
    // com texto não salvo, espera a confirmação; se a pessoa continuar editando, não troca
    if (activePanel === prev) { closing.then(() => { if (activePanel !== prev) openCard(id); }); return; }
  }
  if (!findCard(id).card) return;
  const seq = ++openSeq;
  const el = cardEl(id);
  el?.classList.add('opening');
  api('GET', `/api/cards/${id}`)
    .then((full) => { if (seq === openSeq) { replaceCard(full); renderPanel(id, full); } })
    .catch((e) => { if (!(e instanceof AuthError)) toast(e.message, { type: 'error' }); })
    .finally(() => cardEl(id)?.classList.remove('opening'));
}
export let openSeq = 0; // só o último clique abre o painel

// Bloco de texto rico renderizado de forma assíncrona (o Tiptap pode ainda estar carregando)
export function richBlock(value, className) {
  const el = h('div', { className });
  renderRich(value).then((r) => el.replaceChildren(r));
  return el;
}

export function renderPanel(id, initial) {
  const get = () => findCard(id).card || initial;
  let descEditing = false;

  const titleInput = h('textarea', { className: 'title-input', rows: 1, maxlength: 300, 'aria-label': 'Título da tarefa' });
  titleInput.value = initial.title;
  const grow = () => { titleInput.style.height = 'auto'; titleInput.style.height = `${titleInput.scrollHeight}px`; };
  titleInput.addEventListener('input', grow);
  titleInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); titleInput.blur(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); titleInput.value = get().title; grow(); titleInput.blur(); }
  });
  titleInput.addEventListener('blur', safe(async () => {
    const v = titleInput.value.trim();
    if (!v) { titleInput.value = get().title; grow(); return; }
    if (v !== get().title) { await patchCard(id, { title: v }); renderBoard(); toast('Título atualizado.', { type: 'success' }); }
  }));

  const chipsSlot = h('div', { className: 'detail-chips' });
  const header = h('div', { className: 'detail-header', id: `card-${id}-title` }, chipsSlot, titleInput);

  // Aviso suave de rascunho salvo (some sozinho)
  function flashStatus(el) {
    el.textContent = 'Rascunho salvo neste navegador';
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function draftNotice(draft, onDiscard) {
    const n = h('div', { className: 'draft-notice', role: 'status' }, icon('draft'),
      h('span', { className: 'grow' }, `Rascunho restaurado (${timeAgo(draft.t)}).`),
      h('button', { type: 'button', className: 'btn ghost xs', onclick: () => { n.remove(); onDiscard(); } }, 'Descartar rascunho'));
    return n;
  }

  // descrição: visualização (texto rico) x edição (Tiptap), com rascunho local
  const descKey = `desc:${id}`;
  const descSlot = h('div', { className: 'desc' });
  let descEditor = null;
  let descSaver = null;
  let descSeq = 0;
  async function renderDesc(fromDraft = false) {
    const seq = ++descSeq;
    const c = get();
    descSaver?.flush();
    descEditor?.destroy();
    descEditor = null;
    if (!descEditing) {
      const empty = isEmptyValue(c.description);
      const view = h('div', {
        className: `desc-view${empty ? ' is-empty' : ''}`, role: 'button', tabIndex: 0, 'aria-label': 'Editar descrição',
        onclick: (e) => { if (!e.target.closest('a')) startDesc(); },
        onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); startDesc(); } },
      }, empty ? 'Adicionar uma descrição…' : '');
      if (!empty) view.append(await renderRich(c.description));
      if (seq === descSeq) descSlot.replaceChildren(view);
      return;
    }
    const draft = fromDraft ? getDraft(descKey) : null;
    const status = h('span', { className: 'draft-status', 'aria-live': 'polite' });
    descSaver = draftSaver(descKey, 600, () => flashStatus(status));
    const save = h('button', { type: 'button', className: 'btn primary sm' }, 'Salvar');
    const ed = await createRichEditor({
      value: draft ? draft.v : c.description, placeholder: 'Descreva a tarefa…', ariaLabel: 'Descrição',
      onUpdate: () => descSaver.save(ed.getValue()),
      onSubmit: () => save.click(),
    });
    if (seq !== descSeq) { ed.destroy(); return; }
    descEditor = ed;
    save.addEventListener('click', () => withLoading(save, safe(async () => {
      descSaver.cancel();
      await patchCard(id, { description: ed.isEmpty() ? '' : ed.getValue() });
      clearDraft(descKey);
      descEditing = false;
      renderDesc();
      renderBoard();
      toast('Descrição salva.', { type: 'success' });
    })));
    const cancel = h('button', { type: 'button', className: 'btn ghost sm', onclick: () => { descSaver.cancel(); clearDraft(descKey); cancelDesc(); } }, 'Cancelar');
    descSlot.replaceChildren(
      draft ? draftNotice(draft, () => { descSaver.cancel(); clearDraft(descKey); ed.setValue(get().description); }) : '',
      ed.el, h('div', { className: 'row' }, save, cancel, status));
    ed.focus();
  }
  function startDesc() { descEditing = true; renderDesc(false); }
  function cancelDesc() { descEditing = false; renderDesc().then(() => descSlot.querySelector('.desc-view')?.focus()); }
  // rascunho pendente de outra visita: abre já em edição
  { const d = getDraft(descKey); if (d && d.v !== initial.description) descEditing = 'draft'; }

  // subtarefas
  const subCount = h('span', { className: 'section-count' });
  const subList = h('ul', { className: 'detail-subtasks' });
  const bar = h('span');
  const progress = h('div', { className: 'progress', role: 'progressbar', 'aria-label': 'Progresso das subtarefas', 'aria-valuemin': '0', 'aria-valuemax': '100' }, bar);
  function updateProgress(celebrate = false) {
    const c = get();
    const done = c.subtasks.filter((s) => s.done).length;
    subCount.textContent = c.subtasks.length ? `${done} de ${c.subtasks.length}` : '';
    progress.hidden = !c.subtasks.length;
    const pct = c.subtasks.length ? Math.round((done / c.subtasks.length) * 100) : 0;
    bar.style.width = `${pct}%`;
    progress.setAttribute('aria-valuenow', String(pct));
    progress.classList.toggle('complete', pct === 100);
    if (celebrate && pct === 100) { flash(progress, 'celebrate'); toast('Todas as subtarefas concluídas.', { type: 'success' }); }
  }
  function renderSubs(newId) {
    updateProgress();
    subList.replaceChildren(...get().subtasks.map((s) => {
      const li = h('li', {},
        h('label', { className: `check${s.done ? ' done' : ''}` },
          h('input', {
            type: 'checkbox', className: 'checkbox', checked: s.done,
            onchange: safe(async (e) => {
              const box = e.target;
              box.closest('.check').classList.toggle('done', box.checked);
              if (box.checked) { flash(box, 'just-checked'); flash(box.closest('.check'), 'just-done'); }
              s.done = box.checked;
              updateProgress(box.checked);
              replaceCard(await api('PATCH', `/api/subtasks/${s.id}`, { done: box.checked }));
              renderBoard();
            }),
          }),
          h('span', {}, s.title)),
        h('button', {
          type: 'button', className: 'icon-btn xs danger-hover', 'aria-label': `Excluir subtarefa ${s.title}`, 'data-tip': 'Excluir subtarefa',
          onclick: safe(async () => {
            const updated = await api('DELETE', `/api/subtasks/${s.id}`);
            await animateOut(li, { duration: 150 });
            replaceCard(updated);
            renderSubs();
            renderBoard();
          }),
        }, icon('trash')));
      if (s.id === newId && !reduceMotion.matches) li.animate([{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE_OUT });
      return li;
    }));
  }
  const subInput = h('input', { className: 'input sm', placeholder: 'Adicionar subtarefa', maxlength: 300, 'aria-label': 'Nova subtarefa' });
  const subBtn = h('button', { type: 'submit', className: 'btn secondary sm' }, icon('plus'), 'Adicionar');
  const subForm = h('form', { className: 'row', novalidate: true }, subInput, subBtn);
  subForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = subInput.value.trim();
    if (!v) { subInput.focus(); return; }
    withLoading(subBtn, safe(async () => {
      const updated = await api('POST', `/api/cards/${id}/subtasks`, { title: v });
      replaceCard(updated);
      subInput.value = '';
      renderSubs(updated.subtasks[updated.subtasks.length - 1]?.id);
      renderBoard();
      subInput.focus();
    }));
  });

  // comentários (Tiptap compacto, com rascunho local)
  const commentKey = `comment:${id}`;
  const commentList = h('ul', { className: 'comments' }, skeletonRows(2));
  const commentHost = h('div', { className: 'comment-editor' }, h('div', { className: 'sk sk-editor' }));
  const commentStatus = h('span', { className: 'draft-status', 'aria-live': 'polite' });
  const commentNoticeSlot = h('div');
  const commentBtn = h('button', { type: 'submit', className: 'btn primary sm' }, 'Comentar');
  const commentSaver = draftSaver(commentKey, 600, () => flashStatus(commentStatus));
  let commentEd = null;
  const commentForm = h('form', { className: 'comment-form', novalidate: true },
    h('div', { className: 'grow' }, commentNoticeSlot, commentHost, h('div', { className: 'row end' }, commentStatus, commentBtn)));
  (async () => {
    const draft = getDraft(commentKey);
    const ed = await createRichEditor({
      value: draft?.v || '', placeholder: 'Escreva um comentário… (Ctrl+Enter envia)', compact: true, ariaLabel: 'Novo comentário',
      onUpdate: () => { if (ed.isEmpty()) { commentSaver.cancel(); clearDraft(commentKey); } else commentSaver.save(ed.getValue()); },
      onSubmit: () => commentForm.requestSubmit(),
    });
    commentEd = ed;
    commentHost.replaceChildren(ed.el);
    if (draft) commentNoticeSlot.replaceChildren(draftNotice(draft, () => { commentSaver.cancel(); clearDraft(commentKey); ed.clear(); }));
  })();
  commentForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!commentEd || commentEd.isEmpty()) { commentEd?.focus(); return; }
    withLoading(commentBtn, safe(async () => {
      commentSaver.cancel();
      await api('POST', `/api/cards/${id}/comments`, { body: commentEd.getValue(), author: state.me || 'Anônimo' });
      clearDraft(commentKey);
      commentEd.clear();
      commentNoticeSlot.replaceChildren();
      get().comment_count++;
      renderBoard();
      await loadComments(true);
    }));
  });
  async function loadComments(animateFirst = false) {
    try {
      const list = await api('GET', `/api/cards/${id}/comments`);
      commentList.replaceChildren(...(list.length ? list.map((c) => h('li', { className: 'comment' },
        avatar(c.author),
        h('div', { className: 'grow' },
          h('div', { className: 'comment-head' }, h('strong', {}, c.author), h('span', { className: 'meta' }, fmtDateTime(c.created_at)),
            h('button', {
              type: 'button', className: 'icon-btn xs danger-hover', 'aria-label': 'Excluir comentário', 'data-tip': 'Excluir comentário',
              onclick: () => confirmDialog({
                title: 'Excluir comentário?', danger: true, confirmLabel: 'Excluir comentário',
                message: 'O comentário será removido permanentemente.',
                onConfirm: async () => {
                  await api('DELETE', `/api/comments/${c.id}`);
                  get().comment_count--;
                  renderBoard();
                  await loadComments();
                },
              }),
            }, icon('trash'))),
          richBlock(c.body, 'comment-text')))) : [h('li', { className: 'muted' }, 'Nenhum comentário ainda.')]));
      if (animateFirst && !reduceMotion.matches && commentList.firstElementChild) {
        commentList.firstElementChild.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE_OUT });
      }
    } catch (e) {
      commentList.replaceChildren(h('li', { className: 'field-error' }, e.message));
    }
  }

  // status, prioridade e entrega como badges no topo do painel
  const chipBtn = (cls, label, content, onclick) => h('button', {
    type: 'button', className: `chip-btn ${cls}`, 'aria-haspopup': 'true', 'aria-label': label, 'data-tip': label, onclick,
  }, content);
  let lastPrio = initial.priority;
  let chipsShown = false;
  function renderChips() {
    const c = get();
    const col = columns().find((x) => x.id === c.column_id);
    const status = chipBtn('chip-status', 'Status', [icon('columns'), h('span', {}, col?.title || '—'), icon('chevron-down', 'chip-chev')],
      (e) => openMenu(e.currentTarget, columns().map((x) => ({
        label: x.title, checked: x.id === c.column_id,
        onSelect: async () => { if (x.id !== c.column_id) { await moveCardTo(id, x.id); renderChips(); } },
      })), { placement: 'bottom-start', label: 'Status' }));
    const prio = chipBtn(`chip-prio ${c.priority ? `prio-${c.priority}` : 'is-none'}`, 'Prioridade',
      [icon('priority'), h('span', {}, c.priority ? PRIO_LABEL[c.priority] : 'Sem prioridade'), icon('chevron-down', 'chip-chev')],
      (e) => openMenu(e.currentTarget, [{ value: '', label: 'Sem prioridade' }, ...PRIORITIES].map((p) => ({
        label: p.label, checked: c.priority === p.value,
        onSelect: safe(async () => { await patchCard(id, { priority: p.value }); renderChips(); renderMeta(); renderBoard(); }),
      })), { placement: 'bottom-start', label: 'Prioridade' }));
    const overdue = isOverdue(c.due_date);
    const due = chipBtn(`chip-due${c.due_date ? '' : ' is-none'}${overdue ? ' overdue' : ''}`, overdue ? 'Entrega atrasada' : 'Data de entrega',
      [icon('calendar'), h('span', {}, c.due_date ? fmtDate(c.due_date) : 'Sem data de entrega')],
      (e) => openDatePicker(e.currentTarget, {
        mode: 'single', value: c.due_date,
        onChange: safe(async (v) => { await patchCard(id, { due_date: v }); renderChips(); renderMeta(); renderBoard(); }),
      }));
    chipsSlot.replaceChildren(status, prio, due);
    if (chipsShown && c.priority !== lastPrio) flash(prio, 'pop');
    lastPrio = c.priority;
    chipsShown = true;
  }
  const meta = h('div', { className: 'meta detail-meta' });
  header.append(meta);
  const renderMeta = () => { const c = get(); meta.textContent = `Criada em ${fmtDateTime(c.created_at)} · Atualizada em ${fmtDateTime(c.updated_at)}`; };

  const content = h('div', { className: 'detail' },
    h('div', { className: 'detail-main' },
      h('section', { className: 'detail-section' }, h('h3', { className: 'section-title' }, icon('text'), 'Descrição'), descSlot),
      h('section', { className: 'detail-section' }, h('h3', { className: 'section-title' }, icon('list-checks'), 'Subtarefas', subCount), progress, subList, subForm),
      h('section', { className: 'detail-section' }, h('h3', { className: 'section-title' }, icon('comment'), 'Comentários'), commentForm, commentList)),
  );

  const dlg = openDialog({
    header, size: 'panel', modal: false, content, className: 'card-panel',
    initialFocus: '.desc-view',
    // texto não salvo vira rascunho no navegador: fechar não perde nada
    beforeClose: () => {
      descSaver?.flush();
      commentSaver.flush();
      if ((descEditor && descEditing) || (commentEd && !commentEd.isEmpty())) toast('Rascunho guardado neste navegador.', { type: 'info', duration: 2500 });
      return true;
    },
    onClose: () => {
      descEditor?.destroy();
      commentEd?.destroy();
      if (activePanel?.dlg === dlg) { activePanel = null; appEl.classList.remove('panel-open'); markActiveCard(); }
      if (location.hash === `#card-${id}`) history.replaceState(null, '', location.pathname);
    },
  });
  // Mudança vinda de outro lugar (tempo real): recarrega o card e redesenha o painel sem atrapalhar o que está sendo editado
  async function sync({ comments = false, newComment = false } = {}) {
    try {
      const full = await api('GET', `/api/cards/${id}`);
      if (activePanel?.dlg !== dlg) return;
      replaceCard(full);
      if (document.activeElement !== titleInput && titleInput.value !== full.title) { titleInput.value = full.title; grow(); flash(titleInput, 'live-hint'); }
      renderChips();
      renderMeta();
      renderSubs();
      if (!descEditing) renderDesc();
    } catch { /* a tarefa pode ter sido excluída: o evento de exclusão fecha o painel */ }
    if (comments && activePanel?.dlg === dlg) loadComments(newComment);
  }
  activePanel = { id, dlg, sync };
  appEl.classList.add('panel-open');
  markActiveCard();
  history.replaceState(null, '', `#card-${id}`);
  requestAnimationFrame(grow);
  renderChips();
  renderDesc(descEditing === 'draft');
  renderSubs();
  renderMeta();
  loadComments();
}
