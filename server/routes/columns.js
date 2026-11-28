// Colunas: criar, reordenar, renomear, excluir e mover/reordenar as tarefas de uma coluna
import { str, bad, notFound, intId } from '../http.js';

export function columnRoutes(app, { db, tx, repo, live }) {
  app.post('/api/columns', (req, res) => {
    const pid = intId(req.body.project_id);
    repo.getProject(pid);
    const title = str(req.body.title, 100) || bad('título obrigatório');
    const { lastInsertRowid } = db.prepare('INSERT INTO columns (project_id, title, position) VALUES (?, ?, ?)')
      .run(pid, title, repo.nextPos('columns', 'project_id', pid));
    const column = { ...db.prepare('SELECT id, title, position FROM columns WHERE id = ?').get(lastInsertRowid), cards: [] };
    live.emit(req, 'column.created', pid, { column });
    res.status(201).json(column);
  });

  app.put('/api/columns/order', (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids : bad('ids deve ser lista');
    const upd = db.prepare('UPDATE columns SET position = ? WHERE id = ?');
    const clean = ids.map(intId);
    tx(() => clean.forEach((id, i) => upd.run(i, id)));
    if (clean.length) live.emit(req, 'columns.reordered', repo.pidOfColumn(clean[0]), { ids: clean });
    res.json({ ok: true });
  });

  app.patch('/api/columns/:id', (req, res) => {
    const id = intId(req.params.id);
    const title = str(req.body.title, 100) || bad('título obrigatório');
    if (!db.prepare('UPDATE columns SET title = ? WHERE id = ?').run(title, id).changes) notFound();
    const column = db.prepare('SELECT id, title, position FROM columns WHERE id = ?').get(id);
    live.emit(req, 'column.updated', repo.pidOfColumn(id), { column });
    res.json(column);
  });

  app.delete('/api/columns/:id', (req, res) => {
    const id = intId(req.params.id);
    const pid = repo.pidOfColumn(id);
    if (!db.prepare('DELETE FROM columns WHERE id = ?').run(id).changes) notFound();
    live.emit(req, 'column.deleted', pid, { id });
    res.status(204).end();
  });

  // Reordena (e move para esta coluna) os cards na ordem enviada
  app.put('/api/columns/:id/cards', (req, res) => {
    const colId = intId(req.params.id);
    const pid = repo.pidOfColumn(colId) ?? notFound();
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(intId) : bad('ids deve ser lista');
    const upd = db.prepare("UPDATE cards SET column_id = ?, position = ?, updated_at = datetime('now') WHERE id = ?");
    tx(() => ids.forEach((id, i) => upd.run(colId, i, id)));
    live.emit(req, 'cards.moved', pid, { column_id: colId, ids });
    res.json({ ok: true });
  });
}
