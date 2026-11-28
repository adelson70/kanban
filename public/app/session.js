// Sessão (access token em memória, refresh token em cookie httpOnly) e cliente da API
import { toast } from '../ui.js';
import { $ } from './state.js';
import { loadBoard } from './board.js';
import { showLogin } from './login.js';

// ---------- API
// ---------- Sessão (access token só em memória; refresh token em cookie httpOnly, rotacionado a cada uso)
export const session = { token: null, user: null, timer: null, refreshing: null };
// id desta aba: vai em toda requisição para a aba ignorar o eco das próprias alterações no tempo real
// (crypto.randomUUID exige HTTPS; getRandomValues funciona em http)
export const clientId = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
export class AuthError extends Error {}
export async function rawFetch(url, opts) {
  try { return await fetch(url, opts); } catch { throw new Error('Não foi possível conectar ao servidor. Verifique a rede e tente novamente.'); }
}
export function applySession(data) {
  session.token = data.access_token;
  session.user = data.user;
  clearTimeout(session.timer);
  // renova um minuto antes de expirar
  session.timer = setTimeout(() => refreshSession().catch(() => showLogin('Sua sessão expirou. Entre de novo.')), Math.max(30, data.expires_in - 60) * 1000);
}
// Uma renovação por vez: chamadas simultâneas compartilham a mesma promessa (evita reuso do refresh token)
export function refreshSession() {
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

export async function api(method, url, body, retry = true) {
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
    throw Object.assign(new Error(err.error ? `Não foi possível concluir: ${err.error}.` : `Erro ${res.status} no servidor.`), { status: res.status });
  }
  return res.status === 204 ? null : res.json();
}
// Executa ação; em falha informa e recarrega o quadro (reverte estado otimista)
// declaração de função (e não const): outros módulos chamam safe() já ao carregar, e o ciclo de imports exige hoisting
export function safe(fn) {
  return async (...args) => {
    try { return await fn(...args); } catch (e) { if (e instanceof AuthError) return undefined; toast(e.message, { type: 'error' }); await loadBoard({ silent: true }).catch(() => {}); return undefined; }
  };
}
