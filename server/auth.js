// Autenticação: usuário único, senha com scrypt, JWT HS256 de curta duração e refresh token rotativo.
// Sem dependências: só node:crypto.
import crypto from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export const ACCESS_TTL = 15 * 60; // segundos
export const REFRESH_TTL = 30 * 24 * 60 * 60; // segundos
const REUSE_GRACE_MS = Number(process.env.KANBAN_REUSE_GRACE_MS ?? 10_000); // corrida entre abas: token recém-rotacionado não derruba a sessão
const REFRESH_COOKIE = 'kanban_rt';
const COOKIE_PATH = '/api/auth';

export function setupAuthSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      family TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      rotated_at INTEGER,
      revoked_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rt_family ON refresh_tokens(family);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

// ---------- Configurações cifradas (AES-256-GCM). A chave vem de KANBAN_ENC_KEY (.env do servidor), nunca do banco.
export const MCP_TOKEN_PREFIX = 'kmcp_';
export function encKey() {
  const raw = process.env.KANBAN_ENC_KEY || '';
  if (raw.length < 32) return null;
  return Buffer.from(crypto.hkdfSync('sha256', raw, '', 'kanban-settings-v1', 32));
}
// Formato: v1.<iv>.<tag>.<cifrado> (base64url); o nome da configuração entra como AAD
export function encryptSetting(name, plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(name));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv, c.getAuthTag(), ct].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.');
}
export function decryptSetting(name, stored, key) {
  const [v, iv, tag, ct] = stored.split('.');
  if (v !== 'v1') throw new Error('formato desconhecido');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url')).setAAD(Buffer.from(name));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8');
}
// Gera (ou troca) o token do MCP e devolve o valor em claro, uma única vez; null revoga
export function setMcpToken(db, revoke = false) {
  if (revoke) { db.prepare("DELETE FROM settings WHERE key = 'mcp_token'").run(); return null; }
  const key = encKey();
  if (!key) throw new Error('defina KANBAN_ENC_KEY (ao menos 32 caracteres) no .env do servidor');
  const token = MCP_TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
  db.prepare(`INSERT INTO settings (key, value) VALUES ('mcp_token', ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`).run(encryptSetting('mcp_token', token, key));
  return token;
}

// Segredo do JWT: variável JWT_SECRET ou arquivo gerado na primeira execução (dentro do volume de dados)
export function loadSecret(dataDir) {
  if (process.env.JWT_SECRET) return Buffer.from(process.env.JWT_SECRET);
  const file = path.join(dataDir, 'jwt.secret');
  if (!existsSync(file)) writeFileSync(file, crypto.randomBytes(48).toString('base64url'), { mode: 0o600 });
  return Buffer.from(readFileSync(file, 'utf8').trim());
}

// ---------- Senhas (scrypt)
const SCRYPT = { N: 16384, r: 8, p: 1 };
export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}
export function verifyPassword(password, stored) {
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64url');
  const got = crypto.scryptSync(password, Buffer.from(salt, 'base64url'), expected.length, { N: +N, r: +r, p: +p });
  return crypto.timingSafeEqual(expected, got);
}
// hash fixo para gastar o mesmo tempo quando o usuário não existe
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

// ---------- JWT HS256
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
export function signJwt(payload, secret, ttl) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...payload, iat: now, exp: now + ttl })}`;
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function verifyJwt(token, secret) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  let header;
  try { header = JSON.parse(Buffer.from(h, 'base64url')); } catch { return null; }
  if (header.alg !== 'HS256') return null; // nunca aceitar "none" ou outro algoritmo
  const expected = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest();
  const got = Buffer.from(s, 'base64url');
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(p, 'base64url')); } catch { return null; }
  if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

// ---------- Limite de tentativas de login por IP (memória)
const attempts = new Map(); // ip -> { fails, until }
function loginBlockedFor(ip) {
  const a = attempts.get(ip);
  return a && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0;
}
function registerFail(ip) {
  const a = attempts.get(ip) || { fails: 0, until: 0 };
  a.fails += 1;
  if (a.fails >= 5) a.until = Date.now() + Math.min(15 * 60_000, 60_000 * 2 ** (a.fails - 5)); // 1, 2, 4… até 15 min
  attempts.set(ip, a);
}

export function createAuth({ db, secret, HttpError }) {
  const q = {
    userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
    userById: db.prepare('SELECT id, username FROM users WHERE id = ?'),
    count: db.prepare('SELECT COUNT(*) AS n FROM users'),
    insertRt: db.prepare('INSERT INTO refresh_tokens (user_id, family, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'),
    rtByHash: db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?'),
    rotate: db.prepare('UPDATE refresh_tokens SET rotated_at = ? WHERE id = ? AND rotated_at IS NULL'),
    revokeFamily: db.prepare('UPDATE refresh_tokens SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL'),
    familyActive: db.prepare('SELECT 1 FROM refresh_tokens WHERE family = ? AND revoked_at IS NULL AND expires_at > ? LIMIT 1'),
    purge: db.prepare('DELETE FROM refresh_tokens WHERE expires_at < ?'),
    mcpToken: db.prepare("SELECT value FROM settings WHERE key = 'mcp_token'"),
  };

  // Token do MCP: decifra o valor guardado e compara em tempo constante
  let warned = false;
  function mcpTokenOk(token) {
    const row = q.mcpToken.get();
    const key = encKey();
    if (!row || !key) return false;
    let stored;
    try { stored = decryptSetting('mcp_token', row.value, key); } catch {
      if (!warned) { console.error('token do MCP não decifra com a KANBAN_ENC_KEY atual; gere outro com scripts/token-mcp.js'); warned = true; }
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(sha256(token), 'hex'), Buffer.from(sha256(stored), 'hex'));
  }

  function issue(res, req, user, family = crypto.randomUUID()) {
    const now = Date.now();
    const refresh = crypto.randomBytes(32).toString('base64url');
    q.insertRt.run(user.id, family, sha256(refresh), now + REFRESH_TTL * 1000, now);
    res.cookie(REFRESH_COOKIE, refresh, {
      httpOnly: true, sameSite: 'strict', path: COOKIE_PATH, maxAge: REFRESH_TTL * 1000,
      secure: req.secure || req.get('x-forwarded-proto') === 'https',
    });
    const access = signJwt({ sub: user.id, name: user.username, sid: family }, secret, ACCESS_TTL);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, user: { username: user.username } };
  }
  const clearCookie = (res) => res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH, sameSite: 'strict', httpOnly: true });

  // Rotas de cookie: aceitar só da mesma origem (proteção extra além do SameSite)
  function sameOrigin(req) {
    const origin = req.get('origin');
    if (!origin) return true;
    try { return new URL(origin).host === req.get('host'); } catch { return false; }
  }

  function login(req, res) {
    const ip = req.ip;
    const wait = loginBlockedFor(ip);
    if (wait) { res.set('Retry-After', String(wait)); throw new HttpError(429, `muitas tentativas; tente de novo em ${wait} s`); }
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) throw new HttpError(400, 'informe usuário e senha');
    const user = q.userByName.get(username.trim());
    const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH) && !!user;
    if (!ok) { registerFail(ip); throw new HttpError(401, 'usuário ou senha incorretos'); }
    attempts.delete(ip);
    q.purge.run(Date.now());
    res.json(issue(res, req, user));
  }

  function refresh(req, res) {
    if (!sameOrigin(req)) throw new HttpError(403, 'origem não permitida');
    const token = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
    if (!token) throw new HttpError(401, 'sessão expirada');
    const row = q.rtByHash.get(sha256(token));
    const now = Date.now();
    if (!row || row.revoked_at || row.expires_at < now) { clearCookie(res); throw new HttpError(401, 'sessão expirada'); }
    if (row.rotated_at) {
      // Token já usado. Dentro da janela curta é corrida entre abas: o cliente tenta de novo com o cookie novo.
      if (now - row.rotated_at < REUSE_GRACE_MS) throw new HttpError(409, 'sessão em renovação; tente de novo');
      // Fora da janela: reutilização (possível roubo). Revoga toda a família.
      q.revokeFamily.run(now, row.family);
      clearCookie(res);
      throw new HttpError(401, 'sessão encerrada por segurança; entre de novo');
    }
    if (q.rotate.run(now, row.id).changes !== 1) throw new HttpError(409, 'sessão em renovação; tente de novo');
    const user = q.userById.get(row.user_id);
    if (!user) { clearCookie(res); throw new HttpError(401, 'sessão expirada'); }
    res.json(issue(res, req, user, row.family));
  }

  function logout(req, res) {
    if (!sameOrigin(req)) throw new HttpError(403, 'origem não permitida');
    const token = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
    const row = token ? q.rtByHash.get(sha256(token)) : null;
    if (row) q.revokeFamily.run(Date.now(), row.family);
    clearCookie(res);
    res.status(204).end();
  }

  // Middleware: exige Bearer válido e sessão (família) ainda ativa
  function requireAuth(req, _res, next) {
    const m = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    if (m && m[1].startsWith(MCP_TOKEN_PREFIX)) {
      if (!mcpTokenOk(m[1])) return next(new HttpError(401, 'não autenticado'));
      req.user = { id: null, username: 'mcp' };
      return next();
    }
    const payload = m && verifyJwt(m[1], secret);
    if (!payload || !q.familyActive.get(payload.sid, Date.now())) return next(new HttpError(401, 'não autenticado'));
    req.user = { id: payload.sub, username: payload.name, exp: payload.exp };
    next();
  }

  const status = (_req, res) => res.json({ configured: q.count.get().n > 0 });
  const me = (req, res) => res.json({ username: req.user.username });

  return { login, refresh, logout, requireAuth, status, me };
}

// Cria ou troca o usuário único e encerra todas as sessões (usado pelo script de linha de comando)
export function setUser(db, username, password) {
  const hash = hashPassword(password);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM refresh_tokens').run();
    db.prepare('DELETE FROM users').run();
    db.prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)').run(username, hash);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
