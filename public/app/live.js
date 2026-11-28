// Tempo real (SSE) e atualização periódica de reserva
import { hasBlockingLayer, hasOpenLayer, toast } from '../ui.js';
import { $, boardEl, columns, findCard, state } from './state.js';
import { AuthError, clientId, refreshSession, session } from './session.js';
import { animateOut, cardEl, flash, flipCards, flipColumns, travelCard } from './motion.js';
import { renderSidebar } from './sidebar.js';
import { loadProjects } from './projects.js';
import { renderHeader } from './toolbar.js';
import { loadBoard, renderBoard } from './board.js';
import { activePanel } from './panel.js';
import { dragCardId, dragColId } from './dnd.js';
import { showLogin } from './login.js';
import { lousaAgent, lousaUpdated } from './whiteboard.js';

// ---------- Tempo real (SSE): mudanças feitas em outras abas, outros aparelhos e pelo MCP
// O stream é lido com fetch porque o EventSource não manda o header Authorization. Abas ocultas fecham a
// conexão depois de 30 s (em http o navegador abre só 6 conexões por servidor) e, ao voltar, retomam do último evento.
export const live = { ctrl: null, connected: false, lastId: null, retry: 0, timer: null, hideTimer: null, queue: [] };
export function stopLive() {
  clearTimeout(live.timer);
  live.ctrl?.abort();
  live.ctrl = null;
  live.connected = false;
}
export async function connectLive() {
  clearTimeout(live.timer);
  if (live.ctrl || !session.token || document.visibilityState !== 'visible') return;
  const ctrl = new AbortController();
  live.ctrl = ctrl;
  let quick = false; // conexão boa (ou token recém-renovado): reconecta logo
  try {
    const headers = { Authorization: `Bearer ${session.token}`, Accept: 'text/event-stream', 'X-Client-Id': clientId };
    if (live.lastId) headers['Last-Event-ID'] = live.lastId;
    const res = await fetch('/api/events', { headers, signal: ctrl.signal, cache: 'no-store' });
    if (res.status === 401) {
      await refreshSession().catch((e) => { if (e instanceof AuthError) showLogin('Sua sessão expirou. Entre de novo.'); throw e; });
      quick = true;
    } else if (res.ok && res.body) {
      live.connected = true;
      live.retry = 0;
      quick = true;
      await readLive(res.body);
    }
  } catch { /* rede caiu, servidor reiniciou ou a aba saiu de foco */ }
  if (live.ctrl !== ctrl) return; // parado (stopLive) ou substituído
  live.ctrl = null;
  live.connected = false;
  if (!session.token) return;
  live.retry = quick ? 0 : Math.min(live.retry + 1, 5);
  live.timer = setTimeout(connectLive, quick ? 300 : 1000 * 2 ** live.retry); // falhas seguidas: 2 s até 32 s
}
// Leitor do formato text/event-stream (id, event, data; linhas com ":" no início são heartbeat)
export async function readLive(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value.replace(/\r\n?/g, '\n');
    const blocks = buf.split('\n\n');
    buf = blocks.pop();
    for (const block of blocks) {
      const msg = { id: null, event: 'message', data: '' };
      for (const line of block.split('\n')) {
        if (!line || line[0] === ':') continue;
        const i = line.indexOf(':');
        const field = i < 0 ? line : line.slice(0, i);
        const val = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
        if (field === 'id') msg.id = val;
        else if (field === 'event') msg.event = val;
        else if (field === 'data') msg.data = msg.data ? `${msg.data}\n${val}` : val;
      }
      if (msg.id) live.lastId = msg.id;
      receiveLive(msg);
    }
  }
}
export function receiveLive({ event, data }) {
  // hello = primeira conexão; se o quadro já estava carregado, pode ter perdido algo no meio
  if (event === 'hello') { if (state.board && !state.loading) live.queue.push({ type: 'resync' }); }
  else if (event === 'resync') live.queue.push({ type: 'resync' });
  else if (event !== 'message') {
    let d;
    try { d = JSON.parse(data); } catch { return; }
    if (d.origin && d.origin === clientId) return; // eco da própria aba: a tela já mostra
    live.queue.push({ type: event, d });
  }
  flushLive();
}
// Enquanto a pessoa digita no quadro, arrasta ou está com menu/diálogo aberto, os eventos esperam na fila
export function liveBusy() {
  const typing = [...boardEl.querySelectorAll('.inline-form .input, .sub-input, .column-input, .card-rename')]
    .some((el) => el === document.activeElement || el.value.trim());
  return state.loading || typing || hasBlockingLayer() || dragCardId != null || dragColId != null;
}
export function flushLive() {
  if (!live.queue.length || liveBusy()) return;
  const batch = live.queue.splice(0);
  if (batch.length > 30 || batch.some((e) => e.type === 'resync')) { resyncLive(); return; }
  for (const e of batch) {
    try { applyLive(e.type, e.d); } catch (err) { console.error('tempo real:', err); resyncLive(); return; }
  }
}
export function resyncLive() {
  loadProjects().then(() => loadBoard({ silent: true })).then(() => activePanel?.sync({ comments: true })).catch(() => {});
  lousaUpdated();
}
export const projectItem = (id) => $(`#projects .project-item[data-project-id="${id}"]`);
export const columnEl = (id) => boardEl.querySelector(`.column[data-col-id="${id}"]`);

export function applyLive(type, d) {
  switch (type) {
    case 'project.created':
      if (state.projects.some((p) => p.id === d.project.id)) return;
      state.projects.push(d.project);
      renderSidebar();
      flash(projectItem(d.project.id), 'live-hint');
      return;
    case 'project.updated':
      state.projects = state.projects.map((p) => (p.id === d.project.id ? d.project : p));
      renderSidebar();
      flash(projectItem(d.project.id), 'live-hint');
      if (state.board?.project.id === d.project.id) { state.board.project = d.project; renderHeader(); flash($('#project-name'), 'live-hint'); }
      return;
    case 'project.deleted': {
      const gone = state.projects.find((p) => p.id === d.id);
      if (!gone) return;
      state.projects = state.projects.filter((p) => p.id !== d.id);
      if (d.id !== state.projectId) { renderSidebar(); return; }
      activePanel?.dlg.close(true);
      toast(`O projeto “${gone.name}” foi excluído em outro lugar.`, { type: 'warning' });
      state.projectId = null;
      state.board = null;
      loadProjects().then(() => loadBoard()).catch(() => {});
      return;
    }
    case 'whiteboard.updated':
      lousaUpdated();
      return;
    case 'whiteboard.agent':
      lousaAgent(d);
      return;
    default:
  }
  if (!state.board || d.project_id !== state.board.project.id) return; // evento de outro projeto
  const cols = columns();
  const colById = (id) => cols.find((c) => c.id === id);
  switch (type) {
    case 'column.created':
      if (colById(d.column.id)) return;
      cols.push({ ...d.column, cards: [] });
      flipColumns(renderBoard);
      return;
    case 'column.updated': {
      const col = colById(d.column.id);
      if (!col || col.title === d.column.title) return;
      col.title = d.column.title;
      renderBoard();
      flash(columnEl(col.id)?.querySelector('.column-title'), 'live-hint');
      if (activePanel && col.cards.some((c) => c.id === activePanel.id)) activePanel.sync(); // status no painel
      return;
    }
    case 'column.deleted': {
      const col = colById(d.id);
      if (!col) return;
      if (activePanel && col.cards.some((c) => c.id === activePanel.id)) {
        activePanel.dlg.close(true);
        toast('A tarefa aberta foi excluída junto com a coluna.', { type: 'warning' });
      }
      state.board.columns = cols.filter((c) => c !== col);
      animateOut(columnEl(col.id), { duration: 220 }).then(() => flipColumns(renderBoard, { enter: false }));
      return;
    }
    case 'columns.reordered': {
      const order = new Map(d.ids.map((id, i) => [id, i]));
      if (cols.every((c, i) => order.get(c.id) === i)) return;
      cols.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
      flipColumns(renderBoard, { duration: 320 });
      return;
    }
    case 'cards.moved': {
      const to = colById(d.column_id);
      const found = d.ids.map((id) => findCard(id));
      if (!to || found.some((f) => !f.card)) { resyncLive(); return; }
      const crossed = found.filter((f) => f.col !== to).map((f) => f.card.id);
      if (!crossed.length && d.ids.every((id, i) => to.cards[i]?.id === id)) return;
      const ids = new Set(d.ids);
      const mutate = () => {
        for (const f of found) if (f.col !== to) f.col.cards = f.col.cards.filter((c) => c.id !== f.card.id);
        for (const f of found) f.card.column_id = to.id;
        to.cards = [...found.map((f) => f.card), ...to.cards.filter((c) => !ids.has(c.id))];
        renderBoard();
      };
      // uma tarefa trocou de coluna: ela viaja em arco até o destino, como no "Mover para"
      if (crossed.length === 1) travelCard(crossed[0], mutate);
      else { flipCards(mutate, { duration: 380 }); crossed.forEach((id) => flash(cardEl(id), 'landed')); }
      if (activePanel && crossed.includes(activePanel.id)) activePanel.sync();
      return;
    }
    case 'card.created': {
      const to = colById(d.card.column_id);
      if (!to) { resyncLive(); return; }
      if (findCard(d.card.id).card) return;
      to.cards.push(d.card);
      flipCards(renderBoard); // a tarefa nova entra animada e o contador da coluna pulsa
      return;
    }
    case 'card.updated':
    case 'subtask.created':
    case 'subtask.updated':
    case 'subtask.deleted': {
      const { card, col } = findCard(d.card.id);
      if (!card || col.id !== d.card.column_id) { resyncLive(); return; }
      const prioChanged = card.priority !== d.card.priority;
      Object.assign(card, d.card);
      flipCards(renderBoard);
      const el = cardEl(card.id);
      const completed = type === 'subtask.updated' && card.subtasks.find((s) => s.id === d.subtask_id)?.done && card.subtasks.every((s) => s.done);
      flash(el, completed ? 'celebrate' : 'landed');
      if (prioChanged) flash(el?.querySelector('.pill'), 'pop');
      if (activePanel?.id === card.id) activePanel.sync();
      return;
    }
    case 'card.deleted': {
      const { card, col } = findCard(d.id);
      if (!card) return;
      if (activePanel?.id === d.id) {
        activePanel.dlg.close(true);
        toast(`A tarefa “${card.title}” foi excluída em outro lugar.`, { type: 'warning' });
      }
      col.cards = col.cards.filter((c) => c.id !== d.id);
      animateOut(cardEl(d.id)).then(() => flipCards(renderBoard, { enter: false }));
      return;
    }
    case 'comment.created':
    case 'comment.deleted': {
      const { card } = findCard(d.card_id);
      if (!card) return;
      card.comment_count = d.comment_count;
      renderBoard();
      flash(cardEl(card.id)?.querySelector('.card-foot'), 'live-hint');
      if (activePanel?.id === card.id) activePanel.sync({ comments: true, newComment: type === 'comment.created' });
      return;
    }
    default:
  }
}

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  // ---------- Atualização periódica: só enquanto o tempo real estiver desconectado (reserva)
  setInterval(() => {
    const editing = hasOpenLayer() || dragCardId != null || dragColId != null
      || boardEl.querySelector('.inline-form, .sub-input, .column-input, .card-rename')
      || document.activeElement?.matches('input, textarea');
    if (!editing && !live.connected && session.token && document.visibilityState === 'visible' && state.board) {
      loadProjects().then(() => loadBoard({ silent: true })).catch(() => {});
    }
  }, 15000);
  setInterval(flushLive, 700);
  document.addEventListener('visibilitychange', () => {
    clearTimeout(live.hideTimer);
    if (document.visibilityState === 'visible') { connectLive(); return; }
    live.hideTimer = setTimeout(() => { if (document.visibilityState === 'hidden') stopLive(); }, 30_000);
  });
  window.addEventListener('online', () => connectLive());
}
