// Projetos: selecionar, criar, renomear, excluir
import { confirmDialog, icon, openMenu, promptDialog, toast } from '../ui.js';
import { $, columns, state } from './state.js';
import { api } from './session.js';
import { renderSidebar } from './sidebar.js';
import { renderHeader } from './toolbar.js';
import { loadBoard } from './board.js';
import { placeholder } from './dnd.js';
import { closeLousa } from './whiteboard.js';

// ---------- Projetos
export async function loadProjects() {
  state.projects = await api('GET', '/api/projects');
  if (!state.projects.some((p) => p.id === state.projectId)) state.projectId = state.projects[0]?.id ?? null;
  renderSidebar();
}
export async function selectProject(id) {
  closeLousa(); // escolher um projeto sai da Lousa e volta ao quadro
  if (id === state.projectId && state.board) return;
  state.projectId = id;
  localStorage.setItem('kanban.project', id);
  state.expanded.clear();
  renderSidebar();
  await loadBoard();
}
export function newProject() {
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
export function renameProject() {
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
export function deleteProject() {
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

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  $('#rename-project').addEventListener('click', renameProject);
  $('#project-name').addEventListener('dblclick', renameProject);
  $('#project-menu').addEventListener('click', (e) => openMenu(e.currentTarget, [
    { label: 'Renomear projeto', icon: 'pencil', onSelect: renameProject },
    { label: 'Novo projeto', icon: 'plus', onSelect: newProject },
    { separator: true },
    { label: 'Excluir projeto', icon: 'trash', danger: true, onSelect: deleteProject },
  ], { label: 'Ações do projeto' }));
}
