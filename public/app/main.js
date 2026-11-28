// Ponto de entrada da interface: liga os módulos na ordem e abre a sessão
import { purgeDrafts } from '../drafts.js';
import { $, appEl, findCard, state } from './state.js';
import { AuthError, refreshSession, session } from './session.js';
import { loadProjects, init as initProjects } from './projects.js';
import { loadBoard, renderBoard } from './board.js';
import { openCard } from './panel.js';
import { connectLive, init as initLive } from './live.js';
import { loginEl, showLogin, init as initLogin } from './login.js';
import { init as initSidebar } from './sidebar.js';
import { init as initToolbar } from './toolbar.js';
import { init as initDnd } from './dnd.js';
import { openLousa, init as initLousa } from './whiteboard.js';

export async function startApp() {
  session.wasLogged = true;
  loginEl.hidden = true;
  appEl.hidden = false;
  state.loading = true;
  renderBoard();
  connectLive();
  try {
    await loadProjects();
    if (localStorage.getItem('kanban.view') === 'lousa' && !location.hash) openLousa(); // volta para onde estava
    await loadBoard();
    const m = location.hash.match(/^#card-(\d+)$/);
    if (m && findCard(Number(m[1])).card) openCard(Number(m[1]));
  } catch (e) {
    if (e instanceof AuthError) return;
    state.loading = false; state.error = e.message; renderBoard();
  }
}

initSidebar();
initProjects();
initToolbar();
initDnd();
initLousa();
initLive();
initLogin();
purgeDrafts();
appEl.hidden = true;
refreshSession().then(startApp).catch(() => showLogin());
