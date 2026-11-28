// Utilitários HTTP: erros, validação de entrada, resposta JSON compactada e cabeçalhos de segurança
import zlib from 'node:zlib';

export const PRIORITIES = ['', 'baixa', 'media', 'alta', 'critica'];
export const str = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
export const isDate = (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export const bad = (msg) => { throw new HttpError(400, msg); };
export const notFound = () => { throw new HttpError(404, 'não encontrado'); };
export const intId = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) bad('id inválido'); return n; };

// JSON grande vai compactado com gzip quando o navegador aceita (ex.: quadros com milhares de tarefas)
export function sendJson(req, res, obj) {
  const body = JSON.stringify(obj);
  if (body.length < 32 * 1024 || !/\bgzip\b/.test(req.get('accept-encoding') || '')) return res.type('json').send(body);
  zlib.gzip(body, { level: 4 }, (err, gz) => {
    if (err) return res.type('json').send(body);
    res.set({ 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Type': 'application/json; charset=utf-8' }).end(gz);
  });
}

export function securityHeaders(_req, res, next) {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  next();
}

export const apiNotFound = (_req, res) => res.status(404).json({ error: 'rota não encontrada' });

// Erros conhecidos (HttpError, JSON inválido) viram { error }; o resto é 500 sem detalhes para o cliente
export function errorHandler(err, _req, res, _next) {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'erro interno' : err.message });
}
