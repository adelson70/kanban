import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { setupAuthSchema, loadSecret, createAuth } from './auth.js';
import { normalizeRich } from './rich.js';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'kanban.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS columns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#2C5282',
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    column_id INTEGER NOT NULL REFERENCES columns(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    labels TEXT NOT NULL DEFAULT '[]',
    priority TEXT NOT NULL DEFAULT '',
    assignee TEXT NOT NULL DEFAULT '',
    due_date TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    author TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS subtasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_cards_column ON cards(column_id, position);
  CREATE INDEX IF NOT EXISTS idx_comments_card ON comments(card_id);
  CREATE INDEX IF NOT EXISTS idx_subtasks_card ON subtasks(card_id, position);
`);

setupAuthSchema(db);

// Migrações simples para bancos criados pela versão anterior
const hasCol = (table, col) => db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
if (!hasCol('columns', 'project_id')) {
  db.exec('ALTER TABLE columns ADD COLUMN project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE');
}
if (!hasCol('cards', 'assignees')) {
  db.exec("ALTER TABLE cards ADD COLUMN assignees TEXT NOT NULL DEFAULT '[]'");
  db.exec("UPDATE cards SET assignees = json_array(assignee) WHERE assignee <> ''");
}
if (!hasCol('cards', 'description_text')) {
  // texto puro da descrição (busca e indicador), separado do JSON do texto rico
  db.exec("ALTER TABLE cards ADD COLUMN description_text TEXT NOT NULL DEFAULT ''");
  db.exec("UPDATE cards SET description_text = description WHERE description NOT LIKE '{%'");
}
db.exec('CREATE INDEX IF NOT EXISTS idx_columns_project ON columns(project_id, position)');

// Primeiro uso: um projeto com colunas padrão; colunas órfãs vão para o primeiro projeto
if (db.prepare('SELECT COUNT(*) AS n FROM projects').get().n === 0) {
  const pid = db.prepare('INSERT INTO projects (name, position) VALUES (?, 0)').run('Meu projeto').lastInsertRowid;
  db.prepare('UPDATE columns SET project_id = ? WHERE project_id IS NULL').run(pid);
  if (db.prepare('SELECT COUNT(*) AS n FROM columns').get().n === 0) seedColumns(pid);
}
function seedColumns(pid) {
  const ins = db.prepare('INSERT INTO columns (project_id, title, position) VALUES (?, ?, ?)');
  ['A fazer', 'Em andamento', 'Em revisão', 'Concluído'].forEach((t, i) => ins.run(pid, t, i));
}

const tx = (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};

const PRIORITIES = ['', 'baixa', 'media', 'alta', 'critica'];
const str = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
const isDate = (v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v);

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => { throw new HttpError(400, msg); };
const notFound = () => { throw new HttpError(404, 'não encontrado'); };
const intId = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) bad('id inválido'); return n; };
const nextPos = (table, where, id) => db.prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM ${table} WHERE ${where} = ?`).get(id).p;

const CARD_SQL = `SELECT c.*, (SELECT COUNT(*) FROM comments WHERE card_id = c.id) AS comment_count FROM cards c`;
const subtasksOf = db.prepare('SELECT id, title, done FROM subtasks WHERE card_id = ? ORDER BY position, id');
const mapSubtasks = (list) => list.map((s) => ({ id: s.id, title: s.title, done: !!s.done }));
// Card completo (painel de detalhes e respostas de edição)
function serializeCard(c) {
  return {
    id: c.id, column_id: c.column_id, title: c.title, description: c.description, has_description: c.description_text !== '',
    priority: c.priority, due_date: c.due_date, position: c.position, created_at: c.created_at, updated_at: c.updated_at,
    comment_count: c.comment_count, subtasks: mapSubtasks(subtasksOf.all(c.id)),
  };
}
// Resumo do card: só o que aparece no quadro (sem descrição, datas internas e posição)
function summarizeCard(c, subtasks) {
  return {
    id: c.id, column_id: c.column_id, title: c.title, has_description: !!c.has_description, priority: c.priority,
    due_date: c.due_date, comment_count: c.comment_count, subtasks: mapSubtasks(subtasks),
  };
}
const cardById = db.prepare(`${CARD_SQL} WHERE c.id = ?`);
const boardColumns = db.prepare('SELECT id, title, position FROM columns WHERE project_id = ? ORDER BY position, id');
const boardCards = db.prepare(`SELECT c.id, c.column_id, c.title, c.priority, c.due_date, c.description_text <> '' AS has_description,
  COALESCE(cm.n, 0) AS comment_count FROM cards c
  JOIN columns col ON col.id = c.column_id
  LEFT JOIN (SELECT card_id, COUNT(*) AS n FROM comments GROUP BY card_id) cm ON cm.card_id = c.id
  WHERE col.project_id = ? ORDER BY c.position, c.id`);
const boardSubtasks = db.prepare(`SELECT s.id, s.card_id, s.title, s.done FROM subtasks s
  JOIN cards c ON c.id = s.card_id JOIN columns col ON col.id = c.column_id
  WHERE col.project_id = ? ORDER BY s.position, s.id`);
function getCard(id) {
  const c = cardById.get(id);
  if (!c) notFound();
  return serializeCard(c);
}
const getProject = (id) => db.prepare('SELECT * FROM projects WHERE id = ?').get(id) || notFound();

const auth = createAuth({ db, secret: loadSecret(DATA_DIR), HttpError });

// ---- Tempo real (SSE): cada alteração feita pela API (app ou MCP) vira um evento para os navegadores conectados.
// Um processo só, então basta memória. Os últimos eventos ficam guardados para a retomada via Last-Event-ID.
const BOOT = Date.now().toString(36); // muda a cada reinício: ids de antes do reinício pedem recarga completa
const LIVE_BUFFER = 500;
const LIVE_MAX_CLIENTS = 50;
const live = { seq: 0, buffer: [], clients: new Set() };
const pidOfColumnSql = db.prepare('SELECT project_id FROM columns WHERE id = ?');
const pidOfCardSql = db.prepare('SELECT col.project_id FROM cards c JOIN columns col ON col.id = c.column_id WHERE c.id = ?');
const pidOfColumn = (id) => pidOfColumnSql.get(id)?.project_id ?? null;
const pidOfCard = (id) => pidOfCardSql.get(id)?.project_id ?? null;
const commentCount = db.prepare('SELECT COUNT(*) AS n FROM comments WHERE card_id = ?');
// Resumo do card no mesmo formato do quadro (sem a descrição, que pode ser grande)
function summaryOf(id) {
  const c = cardById.get(id);
  return c ? summarizeCard({ ...c, has_description: c.description_text !== '' }, subtasksOf.all(id)) : null;
}
const sseFrame = (e) => `id: ${BOOT}-${e.seq}\nevent: ${e.type}\ndata: ${e.data}\n\n`;
// origin: id da aba que fez a alteração (header X-Client-Id), para ela ignorar o próprio eco
function emit(req, type, projectId, payload = {}) {
  const e = { seq: ++live.seq, type, data: JSON.stringify({ ...payload, project_id: projectId, origin: str(req.get('x-client-id'), 64) || '' }) };
  live.buffer.push(e);
  if (live.buffer.length > LIVE_BUFFER) live.buffer.shift();
  const frame = sseFrame(e);
  for (const res of live.clients) res.write(frame);
}
setInterval(() => { for (const res of live.clients) res.write(': ping\n\n'); }, 25_000).unref();

// JSON grande vai compactado com gzip quando o navegador aceita (ex.: quadros com milhares de tarefas)
function sendJson(req, res, obj) {
  const body = JSON.stringify(obj);
  if (body.length < 32 * 1024 || !/\bgzip\b/.test(req.get('accept-encoding') || '')) return res.type('json').send(body);
  zlib.gzip(body, { level: 4 }, (err, gz) => {
    if (err) return res.type('json').send(body);
    res.set({ 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Type': 'application/json; charset=utf-8' }).end(gz);
  });
}

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.resolve('public')));

// Rotas públicas
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/auth/status', auth.status);
app.post('/api/auth/login', auth.login);
app.post('/api/auth/refresh', auth.refresh);
app.post('/api/auth/logout', auth.logout);

// Daqui em diante, tudo exige token
app.use('/api', auth.requireAuth);
app.get('/api/auth/me', auth.me);

// Stream de eventos. O navegador lê com fetch (manda o Bearer); o stream fecha quando o token expira
// e o cliente reconecta com o token renovado, retomando do último id recebido.
app.get('/api/events', (req, res) => {
  if (live.clients.size >= LIVE_MAX_CLIENTS) throw new HttpError(503, 'conexões de tempo real demais');
  res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const last = /^([a-z0-9]+)-(\d+)$/.exec(req.get('last-event-id') || '');
  const now = `id: ${BOOT}-${live.seq}\n`;
  if (!last) res.write(`${now}event: hello\ndata: {}\n\n`);
  else {
    const since = Number(last[2]);
    const oldest = live.buffer[0]?.seq ?? live.seq + 1;
    if (last[1] !== BOOT || since > live.seq || since < oldest - 1) res.write(`${now}event: resync\ndata: {}\n\n`);
    else for (const e of live.buffer) if (e.seq > since) res.write(sseFrame(e));
  }
  live.clients.add(res);
  const ttl = req.user.exp ? req.user.exp * 1000 - Date.now() : null; // token do MCP não expira
  const timer = ttl == null ? null : setTimeout(() => res.end(), Math.max(0, ttl));
  req.on('close', () => { live.clients.delete(res); clearTimeout(timer); });
});

// ---- Projetos
app.get('/api/projects', (_req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY position, id').all()));

app.post('/api/projects', (req, res) => {
  const name = str(req.body.name, 100) || bad('nome obrigatório');
  const id = tx(() => {
    const pid = db.prepare('INSERT INTO projects (name, position) VALUES (?, (SELECT COALESCE(MAX(position), -1) + 1 FROM projects))').run(name).lastInsertRowid;
    seedColumns(pid);
    return pid;
  });
  const project = getProject(id);
  emit(req, 'project.created', id, { project });
  res.status(201).json(project);
});

app.patch('/api/projects/:id', (req, res) => {
  const id = intId(req.params.id);
  getProject(id);
  const name = str(req.body.name, 100) || bad('nome obrigatório');
  db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, id);
  const project = getProject(id);
  emit(req, 'project.updated', id, { project });
  res.json(project);
});

app.delete('/api/projects/:id', (req, res) => {
  const id = intId(req.params.id);
  if (!db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes) notFound();
  emit(req, 'project.deleted', id, { id });
  res.status(204).end();
});

app.get('/api/projects/:id/board', (req, res) => {
  const project = getProject(intId(req.params.id));
  // 3 consultas por quadro (colunas, cards, subtarefas), agrupadas em memória
  const subsByCard = new Map();
  for (const st of boardSubtasks.all(project.id)) {
    const list = subsByCard.get(st.card_id);
    if (list) list.push(st); else subsByCard.set(st.card_id, [st]);
  }
  const cols = boardColumns.all(project.id).map((col) => ({ ...col, cards: [] }));
  const byId = new Map(cols.map((c) => [c.id, c]));
  for (const row of boardCards.all(project.id)) byId.get(row.column_id)?.cards.push(summarizeCard(row, subsByCard.get(row.id) || []));
  sendJson(req, res, { project, columns: cols });
});

// Busca no projeto (título, descrição e subtarefas); devolve só os ids das tarefas encontradas
const searchCards = db.prepare(`SELECT DISTINCT c.id FROM cards c JOIN columns col ON col.id = c.column_id
  LEFT JOIN subtasks s ON s.card_id = c.id
  WHERE col.project_id = ? AND (c.title LIKE ? ESCAPE '\\' OR c.description_text LIKE ? ESCAPE '\\' OR s.title LIKE ? ESCAPE '\\')`);
app.get('/api/projects/:id/search', (req, res) => {
  const project = getProject(intId(req.params.id));
  const q = str(req.query.q, 200) || '';
  if (!q) return res.json({ ids: [] });
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  res.json({ ids: searchCards.all(project.id, like, like, like).map((r) => r.id) });
});

// ---- Colunas
app.post('/api/columns', (req, res) => {
  const pid = intId(req.body.project_id);
  getProject(pid);
  const title = str(req.body.title, 100) || bad('título obrigatório');
  const { lastInsertRowid } = db.prepare('INSERT INTO columns (project_id, title, position) VALUES (?, ?, ?)')
    .run(pid, title, nextPos('columns', 'project_id', pid));
  const column = { ...db.prepare('SELECT id, title, position FROM columns WHERE id = ?').get(lastInsertRowid), cards: [] };
  emit(req, 'column.created', pid, { column });
  res.status(201).json(column);
});

app.put('/api/columns/order', (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : bad('ids deve ser lista');
  const upd = db.prepare('UPDATE columns SET position = ? WHERE id = ?');
  const clean = ids.map(intId);
  tx(() => clean.forEach((id, i) => upd.run(i, id)));
  if (clean.length) emit(req, 'columns.reordered', pidOfColumn(clean[0]), { ids: clean });
  res.json({ ok: true });
});

app.patch('/api/columns/:id', (req, res) => {
  const id = intId(req.params.id);
  const title = str(req.body.title, 100) || bad('título obrigatório');
  if (!db.prepare('UPDATE columns SET title = ? WHERE id = ?').run(title, id).changes) notFound();
  const column = db.prepare('SELECT id, title, position FROM columns WHERE id = ?').get(id);
  emit(req, 'column.updated', pidOfColumn(id), { column });
  res.json(column);
});

app.delete('/api/columns/:id', (req, res) => {
  const id = intId(req.params.id);
  const pid = pidOfColumn(id);
  if (!db.prepare('DELETE FROM columns WHERE id = ?').run(id).changes) notFound();
  emit(req, 'column.deleted', pid, { id });
  res.status(204).end();
});

// Reordena (e move para esta coluna) os cards na ordem enviada
app.put('/api/columns/:id/cards', (req, res) => {
  const colId = intId(req.params.id);
  const pid = pidOfColumn(colId) ?? notFound();
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(intId) : bad('ids deve ser lista');
  const upd = db.prepare("UPDATE cards SET column_id = ?, position = ?, updated_at = datetime('now') WHERE id = ?");
  tx(() => ids.forEach((id, i) => upd.run(colId, i, id)));
  emit(req, 'cards.moved', pid, { column_id: colId, ids });
  res.json({ ok: true });
});

// ---- Cards
app.post('/api/cards', (req, res) => {
  const colId = intId(req.body.column_id);
  db.prepare('SELECT id FROM columns WHERE id = ?').get(colId) || notFound();
  const title = str(req.body.title, 300) || bad('título obrigatório');
  const { lastInsertRowid } = db.prepare('INSERT INTO cards (column_id, title, position) VALUES (?, ?, ?)')
    .run(colId, title, nextPos('cards', 'column_id', colId));
  emit(req, 'card.created', pidOfColumn(colId), { card: summaryOf(lastInsertRowid) });
  res.status(201).json(getCard(lastInsertRowid));
});

app.get('/api/cards/:id', (req, res) => res.json(getCard(intId(req.params.id))));

app.patch('/api/cards/:id', (req, res) => {
  const id = intId(req.params.id);
  const card = getCard(id);
  const b = req.body;
  const next = {
    title: b.title !== undefined ? (str(b.title, 300) || bad('título obrigatório')) : card.title,
    description: card.description,
    priority: b.priority !== undefined ? (PRIORITIES.includes(b.priority) ? b.priority : bad('prioridade inválida')) : card.priority,
    due_date: b.due_date !== undefined ? (isDate(b.due_date) ? b.due_date : bad('data inválida')) : card.due_date,
  };
  let descText = null;
  if (b.description !== undefined) {
    let r;
    try { r = normalizeRich(b.description); } catch (e) { bad(`descrição: ${e.message}`); }
    next.description = r.stored;
    descText = r.text;
  }
  db.prepare(`UPDATE cards SET title = ?, description = ?, description_text = COALESCE(?, description_text), priority = ?, due_date = ?,
              updated_at = datetime('now') WHERE id = ?`)
    .run(next.title, next.description, descText, next.priority, next.due_date, id);
  emit(req, 'card.updated', pidOfCard(id), { card: summaryOf(id), description_changed: b.description !== undefined });
  res.json(getCard(id));
});

app.delete('/api/cards/:id', (req, res) => {
  const id = intId(req.params.id);
  const pid = pidOfCard(id);
  if (!db.prepare('DELETE FROM cards WHERE id = ?').run(id).changes) notFound();
  emit(req, 'card.deleted', pid, { id });
  res.status(204).end();
});

// ---- Subtarefas
app.post('/api/cards/:id/subtasks', (req, res) => {
  const id = intId(req.params.id);
  getCard(id);
  const title = str(req.body.title, 300) || bad('título obrigatório');
  const { lastInsertRowid } = db.prepare('INSERT INTO subtasks (card_id, title, position) VALUES (?, ?, ?)').run(id, title, nextPos('subtasks', 'card_id', id));
  emit(req, 'subtask.created', pidOfCard(id), { card: summaryOf(id), subtask_id: Number(lastInsertRowid) });
  res.status(201).json(getCard(id));
});

app.patch('/api/subtasks/:id', (req, res) => {
  const id = intId(req.params.id);
  const s = db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) || notFound();
  const title = req.body.title !== undefined ? (str(req.body.title, 300) || bad('título obrigatório')) : s.title;
  const done = req.body.done !== undefined ? (req.body.done ? 1 : 0) : s.done;
  db.prepare('UPDATE subtasks SET title = ?, done = ? WHERE id = ?').run(title, done, id);
  emit(req, 'subtask.updated', pidOfCard(s.card_id), { card: summaryOf(s.card_id), subtask_id: id });
  res.json(getCard(s.card_id));
});

app.delete('/api/subtasks/:id', (req, res) => {
  const id = intId(req.params.id);
  const s = db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) || notFound();
  db.prepare('DELETE FROM subtasks WHERE id = ?').run(id);
  emit(req, 'subtask.deleted', pidOfCard(s.card_id), { card: summaryOf(s.card_id), subtask_id: id });
  res.json(getCard(s.card_id));
});

// ---- Comentários
app.get('/api/cards/:id/comments', (req, res) => {
  const id = intId(req.params.id);
  getCard(id);
  res.json(db.prepare('SELECT * FROM comments WHERE card_id = ? ORDER BY created_at DESC, id DESC').all(id));
});

app.post('/api/cards/:id/comments', (req, res) => {
  const id = intId(req.params.id);
  getCard(id);
  let rich;
  try { rich = normalizeRich(typeof req.body.body === 'string' ? req.body.body : '', { maxBytes: 100_000 }); } catch (e) { bad(`comentário: ${e.message}`); }
  if (!rich.text) bad('comentário vazio');
  const body = rich.stored;
  const author = str(req.body.author, 100) || 'Anônimo';
  const { lastInsertRowid } = db.prepare('INSERT INTO comments (card_id, author, body) VALUES (?, ?, ?)').run(id, author, body);
  emit(req, 'comment.created', pidOfCard(id), { card_id: id, comment_id: Number(lastInsertRowid), comment_count: commentCount.get(id).n });
  res.status(201).json(db.prepare('SELECT * FROM comments WHERE id = ?').get(lastInsertRowid));
});

app.delete('/api/comments/:id', (req, res) => {
  const id = intId(req.params.id);
  const cm = db.prepare('SELECT card_id FROM comments WHERE id = ?').get(id) || notFound();
  db.prepare('DELETE FROM comments WHERE id = ?').run(id);
  emit(req, 'comment.deleted', pidOfCard(cm.card_id), { card_id: cm.card_id, comment_id: id, comment_count: commentCount.get(cm.card_id).n });
  res.status(204).end();
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'rota não encontrada' }));
app.use((err, _req, res, _next) => {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'erro interno' : err.message });
});

const server = app.listen(PORT, () => console.log(`Kanban em http://0.0.0.0:${PORT}`));
const shutdown = () => {
  server.close(() => { db.close(); process.exit(0); });
  for (const res of live.clients) res.end();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
