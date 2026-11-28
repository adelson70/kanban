// Tela de login e saída
import { h, icon, toast, withLoading } from '../ui.js';
import { purgeDrafts } from '../drafts.js';
import { $, appEl } from './state.js';
import { applySession, rawFetch, session } from './session.js';
import { activePanel } from './panel.js';
import { live, stopLive } from './live.js';
import { startApp } from './main.js';

// ---------- Login
export const loginEl = h('div', { className: 'login', hidden: true });
export async function showLogin(message) {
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
export async function logout() {
  await rawFetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  clearTimeout(session.timer);
  session.token = null;
  session.wasLogged = false;
  if (activePanel) activePanel.dlg.close(true);
  purgeDrafts({ all: true }); // rascunhos não ficam no navegador depois de sair
  showLogin();
  toast('Você saiu.', { type: 'info' });
}

// Liga o que precisa existir desde o carregamento (chamado pelo main.js, na ordem original)
export function init() {
  document.body.append(loginEl);
  $('#logout-btn').replaceChildren(icon('logout'));
  $('#logout-btn').addEventListener('click', logout);
}
