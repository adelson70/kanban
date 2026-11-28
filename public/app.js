// Kanban — telas do domínio (sidebar, topo, cabeçalho, filtros, quadro, detalhes da tarefa)
import {
  h, icon, avatar, todayISO, fmtDate, fmtDateShort, fmtDateTime,
  openMenu, openContextMenu, createSelect, openDatePicker,
  openDialog, confirmDialog, promptDialog, withLoading, toast, hasOpenLayer, hasBlockingLayer,
} from './ui.js';
import { createRichEditor, renderRich, isEmptyValue } from './rich.js';
import { getDraft, clearDraft, draftSaver, purgeDrafts, timeAgo } from './drafts.js';

const PRIORITIES = [
  { value: 'critica', label: 'Crítica' },
  { value: 'alta', label: 'Alta' },
  { value: 'media', label: 'Média' },
  { value: 'baixa', label: 'Baixa' },
];
const PRIO_LABEL = Object.fromEntries(PRIORITIES.map((p) => [p.value, p.label]));
const SUBTASK_PREVIEW = 3;
const COLUMN_PAGE = 100; // cards desenhados por coluna antes do "Mostrar mais" (quadros enormes)
const columnLimit = new Map();

const $ = (sel, el = document) => el.querySelector(sel);
const boardEl = $('#board');
const state = {
  projects: [],
  projectId: Number(localStorage.getItem('kanban.project')) || null,
  board: null,
  loading: true,
  error: null,
  me: localStorage.getItem('kanban.me') || '',
  filters: { search: '' },
  expanded: new Set(), // cards com subtarefas expandidas
};

// ---------- API
// ---------- Sessão (access token só em memória; refresh token em cookie httpOnly, rotacionado a cada uso)
const session = { token: null, user: null, timer: null, refreshing: null };
// id desta aba: vai em toda requisição para a aba ignorar o eco das próprias alterações no tempo real
// (crypto.randomUUID exige HTTPS; getRandomValues funciona em http)
const clientId = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
class AuthError extends Error {}
async function rawFetch(url, opts) {
  try { return await fetch(url, opts); } catch { throw new Error('Não foi possível conectar ao servidor. Verifique a rede e tente novamente.'); }
}
function applySession(data) {
  session.token = data.access_token;
  session.user = data.user;
  clearTimeout(session.timer);
  // renova um minuto antes de expirar
  session.timer = setTimeout(() => refreshSession().catch(() => showLogin('Sua sessão expirou. Entre de novo.')), Math.max(30, data.expires_in - 60) * 1000);
}
// Uma renovação por vez: chamadas simultâneas compartilham a mesma promessa (evita reuso do refresh token)
function refreshSession() {
  if (!session.refreshing) {
    session.refreshing = (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await rawFetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' });
        if (res.ok) { applySession(await res.json()); return true; }
        if (res.status === 409) { await new Promise((r) => setTimeout(r, 400)); continue; } // outra aba renovou agora
        session.token = null;
        throw new AuthError((await res.json().catch(() => ({}))).error || 'sessão expirada');
      }
      throw new AuthError('não foi possível renovar a sessão');
    })().finally(() => { session.refreshing = null; });
  }
  return session.refreshing;
}

async function api(method, url, body, retry = true) {
  const headers = body ? { 'Content-Type': 'application/json', 'X-Client-Id': clientId } : { 'X-Client-Id': clientId };
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  const res = await rawFetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && retry) {
    try { await refreshSession(); } catch (e) { showLogin('Sua sessão expirou. Entre de novo.'); throw e; }
    return api(method, url, body, false);
  }
  if (res.status === 401) { showLogin('Sua sessão expirou. Entre de novo.'); throw new AuthError('não autenticado'); }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error ? `Não foi possível concluir: ${err.error}.` : `Erro ${res.status} no servidor.`);
  }
  return res.status === 204 ? null : res.json();
}
// Executa ação; em falha informa e recarrega o quadro (reverte estado otimista)
const safe = (fn) => async (...args) => {
  try { return await fn(...args); } catch (e) { if (e instanceof AuthError) return undefined; toast(e.message, { type: 'error' }); await loadBoard({ silent: true }).catch(() => {}); return undefined; }
};

// ---------- Helpers de domínio
const columns = () => state.board?.columns || [];
function findCard(id) {
  for (const col of columns()) {
    const card = col.cards.find((c) => c.id === id);
    if (card) return { card, col };
  }
  return {};
}
function replaceCard(updated) {
  const { col } = findCard(updated.id);
  if (col) col.cards = col.cards.map((c) => (c.id === updated.id ? updated : c));
}
const isOverdue = (d) => d && d < todayISO();
const activeFilterCount = () => (state.filters.search ? 1 : 0);
function matches(card) {
  const f = state.filters;
  if (f.search && state.searchIds && !state.searchIds.has(card.id)) return false;
  return true;
}
function prioPill(p) {
  return p ? h('span', { className: `pill prio-${p}` }, PRIO_LABEL[p]) : null;
}

// ---------- Movimento (FLIP, entradas e saídas). Respeita prefers-reduced-motion.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const EASE_OUT = 'cubic-bezier(.2, .8, .2, 1)';
const keyOf = (el) => (el.dataset.cardId ? `c${el.dataset.cardId}` : `k${el.dataset.colId}`);
const cardEls = () => boardEl.querySelectorAll('.card[data-card-id]');
const colEls = () => boardEl.querySelectorAll('.column[data-col-id]');
// Captura posições, aplica a mudança e anima cada elemento da posição antiga para a nova
function flip(getEls, mutate, { duration = 260, enter = true, seed } = {}) {
  if (reduceMotion.matches) { mutate(); return; }
  const before = new Map();
  getEls().forEach((el) => { const r = el.getBoundingClientRect(); if (r.width || r.height) before.set(keyOf(el), r); });
  seed?.forEach((r, k) => before.set(k, r));
  mutate();
  getEls().forEach((el) => {
    const b = before.get(keyOf(el));
    if (!b) {
      if (enter) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE_OUT });
      return;
    }
    const a = el.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration, easing: EASE_OUT });
    }
  });
}
const flipCards = (mutate, opts) => flip(cardEls, mutate, opts);
const flipColumns = (mutate, opts) => flip(colEls, mutate, opts);
async function animateOut(el, { duration = 180 } = {}) {
  if (!el || reduceMotion.matches) return;
  el.style.pointerEvents = 'none';
  await el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94) translateY(-4px)' }], { duration, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
}
function staggerIn() {
  if (reduceMotion.matches) return;
  colEls().forEach((col, i) => {
    col.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: i * 60, easing: EASE_OUT, fill: 'backwards' });
    col.querySelectorAll('.card').forEach((card, j) => {
      card.animate([{ opacity: 0, transform: 'translateY(10px) scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: i * 60 + 80 + Math.min(j, 8) * 45, easing: EASE_OUT, fill: 'backwards' });
    });
  });
}
function flash(el, cls = 'landed') {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth; // reinicia a animação
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}
const cardEl = (id) => boardEl.querySelector(`.card[data-card-id="${id}"]`);

// Tarefa mudando de coluna: uma cópia levanta, faz um arco até o destino e pousa.
// A cópia fica fora do quadro (position: fixed) para não ser cortada pelo scroll das colunas.
function travelCard(id, mutate) {
  const src = cardEl(id);
  if (reduceMotion.matches || !src) { flipCards(mutate, { duration: 380 }); flash(cardEl(id)); return; }
  const from = src.getBoundingClientRect();
  const ghost = src.cloneNode(true);
  ghost.classList.remove('active', 'ctx-open', 'landed', 'opening');
  ghost.classList.add('card-ghost');
  ghost.removeAttribute('data-card-id');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });

  flipCards(mutate, { duration: 420, enter: false }); // as outras tarefas abrem e fecham espaço
  const dest = cardEl(id);
  if (!dest) return;
  dest.getAnimations().forEach((a) => a.cancel());
  dest.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const to = dest.getBoundingClientRect();
  dest.style.opacity = '0';
  document.body.append(ghost);

  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const dist = Math.hypot(dx, dy);
  const dir = Math.sign(dx) || 1;
  const lift = -Math.min(56, 18 + dist * 0.08); // altura do arco
  const tilt = `${dir * 2.5}deg`;
  const shadowUp = '0 18px 40px rgba(24, 43, 85, .22), 0 4px 10px rgba(24, 43, 85, .10)';
  const anim = ghost.animate([
    { transform: 'none', boxShadow: 'var(--shadow-card)' },
    { offset: 0.16, transform: `translate(0, -6px) scale(1.05) rotate(${tilt})`, boxShadow: shadowUp },
    { offset: 0.6, transform: `translate(${dx * 0.62}px, ${dy * 0.62 + lift}px) scale(1.05) rotate(${tilt})`, boxShadow: shadowUp },
    { transform: `translate(${dx}px, ${dy}px)`, boxShadow: 'var(--shadow-card)' },
  ], { duration: Math.round(Math.min(720, 460 + dist * 0.25)), easing: 'cubic-bezier(.45, .05, .25, 1)' });

  const finish = () => {
    ghost.remove();
    const el = cardEl(id); // o quadro pode ter sido redesenhado no meio
    if (!el) return;
    el.style.opacity = '';
    flash(el, 'settle');
    flash(el.closest('.cards'), 'receive');
  };
  anim.finished.then(finish, finish);
}
const prevCounts = new Map();


// ---------- Ícones estáticos do layout
function setIcon(id, name) { const el = document.getElementById(id); if (el) el.replaceChildren(icon(name)); }
setIcon('recent-ico', 'history');
setIcon('recent-chev', 'chevron-down');
setIcon('add-project-ico', 'plus');
setIcon('menu-btn', 'menu');
setIcon('search-ico', 'search');
setIcon('search-clear', 'x');
setIcon('rename-project', 'pencil');
setIcon('project-menu', 'dots-h');
setIcon('project-icon', 'kanban');
$('#new-btn').replaceChildren(icon('plus'), h('span', {}, 'Novo'), icon('chevron-down', 'sm'));

// ---------- Barra lateral
const appEl = $('#app');
function setCollapsed(c) {
  appEl.classList.toggle('collapsed', c);
  localStorage.setItem('kanban.collapsed', c ? '1' : '');
  const btn = $('#collapse-btn');
  btn.replaceChildren(icon(c ? 'chevron-right' : 'chevron-left'));
  btn.setAttribute('aria-label', c ? 'Expandir barra lateral' : 'Recolher barra lateral');
  btn.setAttribute('data-tip', c ? 'Expandir barra lateral' : 'Recolher barra lateral');
  renderSidebar();
}
$('#collapse-btn').addEventListener('click', () => setCollapsed(!appEl.classList.contains('collapsed')));

$('#recent-toggle').addEventListener('click', (e) => {
  const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
  e.currentTarget.setAttribute('aria-expanded', String(open));
  $('#projects').hidden = !open;
});
// gaveta no celular
const openDrawer = () => appEl.classList.add('drawer-open');
const closeDrawer = () => appEl.classList.remove('drawer-open');
$('#menu-btn').addEventListener('click', openDrawer);
$('#sidebar-backdrop').addEventListener('click', closeDrawer);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appEl.classList.contains('drawer-open')) closeDrawer(); });

function renderSidebar() {
  const collapsed = appEl.classList.contains('collapsed');
  $('#projects').replaceChildren(...state.projects.map((p) => h('button', {
    type: 'button', className: `project-item${p.id === state.projectId ? ' active' : ''}`, dataset: { projectId: p.id },
    'aria-current': p.id === state.projectId ? 'page' : null,
    'data-tip': collapsed ? p.name : null,
    onclick: () => { closeDrawer(); selectProject(p.id); },
  }, h('span', { className: 'project-badge', 'aria-hidden': 'true' }, p.name.trim()[0]?.toUpperCase() || '?'), h('span', { className: 'side-label' }, p.name))));
  const add = $('#add-project');
  if (collapsed) add.setAttribute('data-tip', 'Novo projeto'); else add.removeAttribute('data-tip');
}
$('#add-project').addEventListener('click', () => newProject());
setCollapsed(!!localStorage.getItem('kanban.collapsed'));

// ---------- Projetos
async function loadProjects() {
  state.projects = await api('GET', '/api/projects');
  if (!state.projects.some((p) => p.id === state.projectId)) state.projectId = state.projects[0]?.id ?? null;
  renderSidebar();
}
async function selectProject(id) {
  if (id === state.projectId && state.board) return;
  state.projectId = id;
  localStorage.setItem('kanban.project', id);
  state.expanded.clear();
  renderSidebar();
  await loadBoard();
}
function newProject() {
  promptDialog({
    title: 'Novo projeto', label: 'Nome do projeto', placeholder: 'Ex.: Site institucional', confirmLabel: 'Criar projeto',
    description: 'O projeto já começa com as colunas A fazer, Em andamento, Em revisão e Concluído.',
    onSubmit: async (name) => {
      const p = await api('POST', '/api/projects', { name });
      state.projects.push(p);
      await selectProject(p.id);
      toast('Projeto criado.', { type: 'success' });
    },
  });
}
function renameProject() {
  const p = state.board?.project;
  if (!p) return;
  promptDialog({
    title: 'Renomear projeto', label: 'Nome do projeto', value: p.name, confirmLabel: 'Salvar',
    onSubmit: async (name) => {
      const up = await api('PATCH', `/api/projects/${p.id}`, { name });
      state.board.project = up;
      state.projects = state.projects.map((x) => (x.id === up.id ? up : x));
      renderSidebar();
      renderHeader();
      toast('Projeto renomeado.', { type: 'success' });
    },
  });
}
function deleteProject() {
  const p = state.board?.project;
  if (!p) return;
  if (state.projects.length === 1) {
    toast('Este é o único projeto. Crie outro antes de excluí-lo.', { type: 'warning' });
    return;
  }
  const n = columns().reduce((s, c) => s + c.cards.length, 0);
  confirmDialog({
    title: 'Excluir projeto?', danger: true, confirmLabel: 'Excluir projeto',
    message: `“${p.name}” será excluído com ${columns().length} coluna(s) e ${n} tarefa(s). Esta ação não pode ser desfeita.`,
    onConfirm: async () => {
      await api('DELETE', `/api/projects/${p.id}`);
      state.projects = state.projects.filter((x) => x.id !== p.id);
      state.projectId = null;
      state.board = null;
      await selectProject(state.projects[0].id);
      toast('Projeto excluído.', { type: 'success' });
    },
  });
}
$('#rename-project').addEventListener('click', renameProject);
$('#project-name').addEventListener('dblclick', renameProject);
$('#project-menu').addEventListener('click', (e) => openMenu(e.currentTarget, [
  { label: 'Renomear projeto', icon: 'pencil', onSelect: renameProject },
  { label: 'Novo projeto', icon: 'plus', onSelect: newProject },
  { separator: true },
  { label: 'Excluir projeto', icon: 'trash', danger: true, onSelect: deleteProject },
], { label: 'Ações do projeto' }));

// ---------- Topo: busca, Novo, usuário
const searchEl = $('#search');
let searchSeq = 0;
// Busca no servidor (inclui a descrição, que não vem no resumo do quadro); ignora respostas antigas
async function runSearch() {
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
let searchTimer;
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
  if (e.key === '/' && !hasOpenLayer() && !e.target.matches('input, textarea, [contenteditable]')) { e.preventDefault(); searchEl.focus(); }
});

$('#new-btn').addEventListener('click', (e) => openMenu(e.currentTarget, [
  { label: 'Nova tarefa', icon: 'list-checks', disabled: !columns().length, onSelect: () => newTaskDialog() },
  { label: 'Nova coluna', icon: 'columns', onSelect: () => newColumnDialog() },
  { separator: true },
  { label: 'Novo projeto', icon: 'folder', onSelect: newProject },
], { label: 'Criar' }));

// ---------- Cabeçalho do projeto
function renderHeader() {
  const p = state.board?.project;
  $('#project-name').textContent = p?.name || '';
  $('#crumb-project').textContent = p?.name || '';
  document.title = p ? `${p.name} · Kanban` : 'Kanban';
}

function clearFilters() {
  state.filters.search = '';
  state.searchIds = null;
  searchSeq++;
  searchEl.value = '';
  $('#search-clear').hidden = true;
  renderBoard();
}

// ---------- Estados de tela
function emptyState(ic, title, text, action) {
  return h('div', { className: 'empty' }, h('span', { className: 'empty-ico' }, icon(ic)), h('div', { className: 'empty-title' }, title),
    text ? h('p', { className: 'empty-text' }, text) : '', action || '');
}
function errorState(message, retry) {
  return h('div', { className: 'empty error' }, h('span', { className: 'empty-ico' }, icon('alert')), h('div', { className: 'empty-title' }, 'Não foi possível carregar'),
    h('p', { className: 'empty-text' }, message),
    h('button', { type: 'button', className: 'btn secondary', onclick: retry }, icon('refresh'), 'Tentar novamente'));
}
function skeletonRows(n) {
  return Array.from({ length: n }, () => h('li', { className: 'sk-row', 'aria-hidden': 'true' }, h('span', { className: 'sk sk-circle' }),
    h('span', { className: 'sk-lines' }, h('span', { className: 'sk sk-line' }), h('span', { className: 'sk sk-line short' }))));
}
function skeletonBoard() {
  return [3, 2, 1, 2].map((n) => h('section', { className: 'column', 'aria-hidden': 'true' },
    h('div', { className: 'column-head' }, h('span', { className: 'sk sk-title' })),
    h('div', { className: 'cards' }, Array.from({ length: n }, () => h('div', { className: 'card sk-card' },
      h('span', { className: 'sk sk-pill' }), h('span', { className: 'sk sk-line' }), h('span', { className: 'sk sk-line short' }),
      h('span', { className: 'sk sk-circle' }))))));
}

// ---------- Quadro
async function loadBoard({ silent = false } = {}) {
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

function renderBoard() {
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
function countBadge(col, visibleCount, filtering) {
  const prev = prevCounts.get(col.id);
  prevCounts.set(col.id, col.cards.length);
  const changed = prev != null && prev !== col.cards.length;
  return h('span', { className: `count${changed ? ' bump' : ''}`, 'aria-label': `${col.cards.length} tarefas` },
    filtering ? `${visibleCount}/${col.cards.length}` : String(col.cards.length));
}

function renderColumn(col, index) {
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

function renameColumnInline(col, head, title) {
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

const moveColumn = safe(async (col, dir) => {
  const cols = columns();
  const i = cols.indexOf(col);
  const j = i + dir;
  if (j < 0 || j >= cols.length) return;
  [cols[i], cols[j]] = [cols[j], cols[i]];
  flipColumns(renderBoard, { duration: 320 });
  await api('PUT', '/api/columns/order', { ids: cols.map((c) => c.id) });
});

function deleteColumn(col) {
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

function newColumnDialog() {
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
function inlineForm({ placeholder, submitLabel, multiline, onSubmit, onCancel, ariaLabel }) {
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

function renderAddTask(col) {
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

function renderAddColumn() {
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

// ---------- Cartão de tarefa
const patchCard = async (id, data) => { const up = await api('PATCH', `/api/cards/${id}`, data); replaceCard(up); return up; };

function renderCard(card) {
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
function cardMenuItems(card) {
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
function cardMenu(anchor, card) {
  openMenu(anchor, cardMenuItems(card), { label: 'Ações da tarefa' });
}
function cardContextMenu(e, card) {
  e.preventDefault();
  const el = e.currentTarget;
  let x = e.clientX;
  let y = e.clientY;
  if (!x && !y) { const r = el.getBoundingClientRect(); x = r.left + 16; y = r.top + 16; } // aberto pelo teclado
  el.classList.add('ctx-open');
  openContextMenu(x, y, cardMenuItems(card), { label: `Ações da tarefa ${card.title}`, onClose: () => el.classList.remove('ctx-open') });
}

// Renomear direto no card (Enter salva, Esc cancela)
function renameCardInline(id) {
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

const moveCardTo = safe(async (id, toId) => {
  const { card, col: from } = findCard(id);
  const to = columns().find((c) => c.id === toId);
  if (!card || !to || from === to) return;
  from.cards = from.cards.filter((c) => c.id !== id);
  card.column_id = toId;
  travelCard(id, () => { to.cards.push(card); renderBoard(); });
  await api('PUT', `/api/columns/${toId}/cards`, { ids: to.cards.map((c) => c.id) });
  toast(`Tarefa movida para “${to.title}”.`, { type: 'success' });
});

function deleteCard(id, after) {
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

function newTaskDialog() {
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

// ---------- Detalhes da tarefa (diálogo)
let activePanel = null; // { id, dlg } do painel de detalhes aberto
function markActiveCard() {
  boardEl.querySelectorAll('.card.active').forEach((c) => c.classList.remove('active'));
  if (activePanel) cardEl(activePanel.id)?.classList.add('active');
}
function openCard(id) {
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
let openSeq = 0; // só o último clique abre o painel

// Bloco de texto rico renderizado de forma assíncrona (o Tiptap pode ainda estar carregando)
function richBlock(value, className) {
  const el = h('div', { className });
  renderRich(value).then((r) => el.replaceChildren(r));
  return el;
}

function renderPanel(id, initial) {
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

// ---------- Arrastar e soltar: tarefas
let dragCardId = null;
let placeholder = null;
let dropTarget = null; // { container, after } atual, para animar só quando muda
function setupCardDrag(el, id) {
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
function cardAfter(container, y) {
  return [...container.querySelectorAll('.card:not(.dragging)')].find((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
}
function setupCardDrop(container, colId) {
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
let dragColId = null;
function setupColumnDrag(colEl, head, id) {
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

// ---------- Atualização periódica: só enquanto o tempo real estiver desconectado (reserva)
setInterval(() => {
  const editing = hasOpenLayer() || dragCardId != null || dragColId != null
    || boardEl.querySelector('.inline-form, .sub-input, .column-input, .card-rename')
    || document.activeElement?.matches('input, textarea');
  if (!editing && !live.connected && session.token && document.visibilityState === 'visible' && state.board) {
    loadProjects().then(() => loadBoard({ silent: true })).catch(() => {});
  }
}, 15000);

// ---------- Tempo real (SSE): mudanças feitas em outras abas, outros aparelhos e pelo MCP
// O stream é lido com fetch porque o EventSource não manda o header Authorization. Abas ocultas fecham a
// conexão depois de 30 s (em http o navegador abre só 6 conexões por servidor) e, ao voltar, retomam do último evento.
const live = { ctrl: null, connected: false, lastId: null, retry: 0, timer: null, hideTimer: null, queue: [] };
function stopLive() {
  clearTimeout(live.timer);
  live.ctrl?.abort();
  live.ctrl = null;
  live.connected = false;
}
async function connectLive() {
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
async function readLive(body) {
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
function receiveLive({ event, data }) {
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
function liveBusy() {
  const typing = [...boardEl.querySelectorAll('.inline-form .input, .sub-input, .column-input, .card-rename')]
    .some((el) => el === document.activeElement || el.value.trim());
  return state.loading || typing || hasBlockingLayer() || dragCardId != null || dragColId != null;
}
function flushLive() {
  if (!live.queue.length || liveBusy()) return;
  const batch = live.queue.splice(0);
  if (batch.length > 30 || batch.some((e) => e.type === 'resync')) { resyncLive(); return; }
  for (const e of batch) {
    try { applyLive(e.type, e.d); } catch (err) { console.error('tempo real:', err); resyncLive(); return; }
  }
}
setInterval(flushLive, 700);
function resyncLive() {
  loadProjects().then(() => loadBoard({ silent: true })).then(() => activePanel?.sync({ comments: true })).catch(() => {});
}
const projectItem = (id) => $(`#projects .project-item[data-project-id="${id}"]`);
const columnEl = (id) => boardEl.querySelector(`.column[data-col-id="${id}"]`);

function applyLive(type, d) {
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
document.addEventListener('visibilitychange', () => {
  clearTimeout(live.hideTimer);
  if (document.visibilityState === 'visible') { connectLive(); return; }
  live.hideTimer = setTimeout(() => { if (document.visibilityState === 'hidden') stopLive(); }, 30_000);
});
window.addEventListener('online', () => connectLive());

// ---------- Login
const loginEl = h('div', { className: 'login', hidden: true });
document.body.append(loginEl);
async function showLogin(message) {
  stopLive();
  live.queue = [];
  clearTimeout(session.timer);
  session.token = null;
  appEl.hidden = true;
  if (!loginEl.hidden && !message) return;
  loginEl.hidden = false;
  const user = h('input', { className: 'input', id: 'lg-user', autocomplete: 'username', maxlength: 60, required: true });
  const pass = h('input', { className: 'input', id: 'lg-pass', type: 'password', autocomplete: 'current-password', required: true });
  const eye = h('button', {
    type: 'button', className: 'icon-btn xs pass-eye', 'aria-label': 'Mostrar senha', 'aria-pressed': 'false', 'data-tip': 'Mostrar senha',
    onmousedown: (e) => e.preventDefault(), // não tira o foco do campo de senha
    onclick: () => {
      const showing = pass.type === 'password';
      pass.type = showing ? 'text' : 'password';
      const label = showing ? 'Ocultar senha' : 'Mostrar senha';
      eye.setAttribute('aria-label', label);
      eye.setAttribute('data-tip', label);
      eye.setAttribute('aria-pressed', String(showing));
      eye.replaceChildren(icon(showing ? 'eye-off' : 'eye'));
    },
  }, icon('eye'));
  const error = h('div', { className: 'field-error', role: 'alert' }, message && session.wasLogged ? message : '');
  const submit = h('button', { type: 'submit', className: 'btn primary login-btn' }, 'Entrar');
  const notice = h('div');
  const form = h('form', { className: 'login-card', novalidate: true },
    h('div', { className: 'login-brand' }, h('span', { className: 'brand-logo', 'aria-hidden': 'true' }, icon('kanban')), h('span', {}, 'Kanban')),
    h('h1', { className: 'login-title' }, 'Entrar'),
    notice,
    h('div', { className: 'field' }, h('label', { className: 'label', for: 'lg-user' }, 'Usuário'), user),
    h('div', { className: 'field' }, h('label', { className: 'label', for: 'lg-pass' }, 'Senha'), h('div', { className: 'pass-wrap' }, pass, eye)),
    error, submit);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!user.value.trim() || !pass.value) { error.textContent = 'Informe usuário e senha.'; return; }
    error.textContent = '';
    await withLoading(submit, async () => {
      const res = await rawFetch('/api/auth/login', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user.value.trim(), password: pass.value }),
      }).catch((err) => ({ ok: false, json: async () => ({ error: err.message }) }));
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { error.textContent = data.error ? data.error.charAt(0).toUpperCase() + data.error.slice(1) + '.' : 'Não foi possível entrar.'; pass.select(); return; }
      applySession(data);
      pass.value = '';
      await startApp();
    });
  });
  loginEl.replaceChildren(form);
  user.focus();
  rawFetch('/api/auth/status').then((r) => r.json()).then((st) => {
    if (!st.configured) {
      notice.replaceChildren(h('div', { className: 'notice login-notice' }, icon('info'),
        h('span', {}, 'Nenhum usuário configurado. No servidor, rode: ', h('code', {}, 'docker exec -it kanban node scripts/usuario.js <usuario>'))));
    }
  }).catch(() => {});
}
async function logout() {
  await rawFetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  clearTimeout(session.timer);
  session.token = null;
  session.wasLogged = false;
  if (activePanel) activePanel.dlg.close(true);
  purgeDrafts({ all: true }); // rascunhos não ficam no navegador depois de sair
  showLogin();
  toast('Você saiu.', { type: 'info' });
}
$('#logout-btn').replaceChildren(icon('logout'));
$('#logout-btn').addEventListener('click', logout);

// ---------- Início
async function startApp() {
  session.wasLogged = true;
  loginEl.hidden = true;
  appEl.hidden = false;
  state.loading = true;
  renderBoard();
  connectLive();
  try {
    await loadProjects();
    await loadBoard();
    const m = location.hash.match(/^#card-(\d+)$/);
    if (m && findCard(Number(m[1])).card) openCard(Number(m[1]));
  } catch (e) {
    if (e instanceof AuthError) return;
    state.loading = false; state.error = e.message; renderBoard();
  }
}
purgeDrafts();
appEl.hidden = true;
refreshSession().then(startApp).catch(() => showLogin());
