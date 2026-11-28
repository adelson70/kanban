// Projetos: listar, criar (com colunas padrão), renomear, excluir, quadro e busca
import { str, bad, notFound, intId, sendJson } from '../http.js';
import { seedColumns } from '../db.js';

export function projectRoutes(app, { db, tx, repo, live }) {
  app.get('/api/projects', (_req, res) => res.json(db.prepare('SELECT * FROM projects ORDER BY position, id').all()));

  app.post('/api/projects', (req, res) => {
    const name = str(req.body.name, 100) || bad('nome obrigatório');
    const id = tx(() => {
      const pid = db.prepare('INSERT INTO projects (name, position) VALUES (?, (SELECT COALESCE(MAX(position), -1) + 1 FROM projects))').run(name).lastInsertRowid;
      seedColumns(db, pid);
      return pid;
    });
    const project = repo.getProject(id);
    live.emit(req, 'project.created', id, { project });
    res.status(201).json(project);
  });

  app.patch('/api/projects/:id', (req, res) => {
    const id = intId(req.params.id);
    repo.getProject(id);
    const name = str(req.body.name, 100) || bad('nome obrigatório');
    db.prepare('UPDATE projects SET name = ? WHERE id = ?').run(name, id);
    const project = repo.getProject(id);
    live.emit(req, 'project.updated', id, { project });
    res.json(project);
  });

  app.delete('/api/projects/:id', (req, res) => {
    const id = intId(req.params.id);
    if (!db.prepare('DELETE FROM projects WHERE id = ?').run(id).changes) notFound();
    live.emit(req, 'project.deleted', id, { id });
    res.status(204).end();
  });

  app.get('/api/projects/:id/board', (req, res) => {
    sendJson(req, res, repo.boardOf(repo.getProject(intId(req.params.id))));
  });

  // Busca no projeto (título, descrição e subtarefas); devolve só os ids das tarefas encontradas
  const searchCards = db.prepare(`SELECT DISTINCT c.id FROM cards c JOIN columns col ON col.id = c.column_id
    LEFT JOIN subtasks s ON s.card_id = c.id
    WHERE col.project_id = ? AND (c.title LIKE ? ESCAPE '\\' OR c.description_text LIKE ? ESCAPE '\\' OR s.title LIKE ? ESCAPE '\\')`);
  app.get('/api/projects/:id/search', (req, res) => {
    const project = repo.getProject(intId(req.params.id));
    const q = str(req.query.q, 200) || '';
    if (!q) return res.json({ ids: [] });
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    res.json({ ids: searchCards.all(project.id, like, like, like).map((r) => r.id) });
  });
}
