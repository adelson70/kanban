// Ponto de entrada: configuração, montagem do app Express e ciclo de vida do processo.
// A lógica fica em server/ (banco, HTTP, consultas, tempo real, autenticação e rotas por recurso).
import express from 'express';
import path from 'node:path';
import { openDb, transaction } from './server/db.js';
import { HttpError, securityHeaders, apiNotFound, errorHandler } from './server/http.js';
import { createQueries } from './server/queries.js';
import { createRealtime } from './server/realtime.js';
import { loadSecret, createAuth } from './server/auth.js';
import { projectRoutes } from './server/routes/projects.js';
import { columnRoutes } from './server/routes/columns.js';
import { cardRoutes } from './server/routes/cards.js';
import { commentRoutes } from './server/routes/comments.js';
import { whiteboardRoutes, WHITEBOARD_PATH } from './server/routes/whiteboard.js';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.resolve('data');

const db = openDb(DATA_DIR);
const ctx = { db, tx: transaction(db), repo: createQueries(db), live: createRealtime() };
const auth = createAuth({ db, secret: loadSecret(DATA_DIR), HttpError });

const app = express();
app.disable('x-powered-by');
app.use(securityHeaders);
// a Lousa recebe a cena inteira (com imagens coladas) e tem limite próprio, na rota
const json = express.json({ limit: '1mb' });
app.use((req, res, next) => (req.path === WHITEBOARD_PATH ? next() : json(req, res, next)));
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
app.get('/api/events', ctx.live.stream);
projectRoutes(app, ctx);
columnRoutes(app, ctx);
cardRoutes(app, ctx);
commentRoutes(app, ctx);
whiteboardRoutes(app, ctx);

app.use('/api', apiNotFound);
app.use(errorHandler);

const server = app.listen(PORT, () => console.log(`Kanban em http://0.0.0.0:${PORT}`));
const shutdown = () => {
  server.close(() => { db.close(); process.exit(0); });
  ctx.live.closeAll();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
