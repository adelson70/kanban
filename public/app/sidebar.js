// Ícones estáticos do layout e barra lateral
import { h, icon } from '../ui.js';
import { $, appEl, state } from './state.js';
import { newProject, selectProject } from './projects.js';
import { isLousaOpen, openLousa } from './whiteboard.js';

// ---------- Ícones estáticos do layout
export function setIcon(id, name) { const el = document.getElementById(id); if (el) el.replaceChildren(icon(name)); }
// ---------- Barra lateral
export function setCollapsed(c) {
  appEl.classList.toggle('collapsed', c);
  localStorage.setItem('kanban.collapsed', c ? '1' : '');
  const btn = $('#collapse-btn');
  btn.replaceChildren(icon(c ? 'chevron-right' : 'chevron-left'));
  btn.setAttribute('aria-label', c ? 'Expandir barra lateral' : 'Recolher barra lateral');
  btn.setAttribute('data-tip', c ? 'Expandir barra lateral' : 'Recolher barra lateral');
  renderSidebar();
}
// gaveta no celular
export const openDrawer = () => appEl.classList.add('drawer-open');
export const closeDrawer = () => appEl.classList.remove('drawer-open');
export function renderSidebar() {
  const collapsed = appEl.classList.contains('collapsed');
  const onLousa = isLousaOpen();
  const lousaItem = $('#lousa-item');
  lousaItem.classList.toggle('active', onLousa);
  if (onLousa) lousaItem.setAttribute('aria-current', 'page'); else lousaItem.removeAttribute('aria-current');
  if (collapsed) lousaItem.setAttribute('data-tip', 'Lousa'); else lousaItem.removeAttribute('data-tip');
  const current = (p) => !onLousa && p.id === state.projectId;
  $('#projects').replaceChildren(...state.projects.map((p) => h('button', {
    type: 'button', className: `project-item${current(p) ? ' active' : ''}`, dataset: { projectId: p.id },
    'aria-current': current(p) ? 'page' : null,
    'data-tip': collapsed ? p.name : null,
    onclick: () => { closeDrawer(); selectProject(p.id); },
  }, h('span', { className: 'project-badge', 'aria-hidden': 'true' }, p.name.trim()[0]?.toUpperCase() || '?'), h('span', { className: 'side-label' }, p.name))));
  const add = $('#add-project');
  if (collapsed) add.setAttribute('data-tip', 'Novo projeto'); else add.removeAttribute('data-tip');
}

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  setIcon('lousa-ico', 'whiteboard');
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
  $('#collapse-btn').addEventListener('click', () => setCollapsed(!appEl.classList.contains('collapsed')));
  $('#recent-toggle').addEventListener('click', (e) => {
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', String(open));
    $('#projects').hidden = !open;
  });
  $('#menu-btn').addEventListener('click', openDrawer);
  $('#sidebar-backdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && appEl.classList.contains('drawer-open')) closeDrawer(); });
  $('#add-project').addEventListener('click', () => newProject());
  $('#lousa-item').addEventListener('click', () => { closeDrawer(); openLousa(); });
  setCollapsed(!!localStorage.getItem('kanban.collapsed'));
}
