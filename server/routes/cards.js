// Tarefas (cards) e subtarefas
import { str, bad, notFound, intId, isDate, PRIORITIES } from '../http.js';
import { normalizeRich } from '../rich.js';

export function cardRoutes(app, { db, tx, repo, live }) {
  app.post('/api/cards', (req, res) => {
    const colId = intId(req.body.column_id);
    db.prepare('SELECT id FROM columns WHERE id = ?').get(colId) || notFound();
    const title = str(req.body.title, 300) || bad('título obrigatório');
    const { lastInsertRowid } = db.prepare('INSERT INTO cards (column_id, title, position) VALUES (?, ?, ?)')
      .run(colId, title, repo.nextPos('cards', 'column_id', colId));
    live.emit(req, 'card.created', repo.pidOfColumn(colId), { card: repo.summaryOf(lastInsertRowid) });
    res.status(201).json(repo.getCard(lastInsertRowid));
  });

  app.get('/api/cards/:id', (req, res) => res.json(repo.getCard(intId(req.params.id))));

  app.patch('/api/cards/:id', (req, res) => {
    const id = intId(req.params.id);
    const card = repo.getCard(id);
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
    live.emit(req, 'card.updated', repo.pidOfCard(id), { card: repo.summaryOf(id), description_changed: b.description !== undefined });
    res.json(repo.getCard(id));
  });

  app.delete('/api/cards/:id', (req, res) => {
    const id = intId(req.params.id);
    const pid = repo.pidOfCard(id);
    if (!db.prepare('DELETE FROM cards WHERE id = ?').run(id).changes) notFound();
    live.emit(req, 'card.deleted', pid, { id });
    res.status(204).end();
  });

  // ---- Subtarefas
  app.post('/api/cards/:id/subtasks', (req, res) => {
    const id = intId(req.params.id);
    repo.getCard(id);
    const title = str(req.body.title, 300) || bad('título obrigatório');
    const { lastInsertRowid } = db.prepare('INSERT INTO subtasks (card_id, title, position) VALUES (?, ?, ?)').run(id, title, repo.nextPos('subtasks', 'card_id', id));
    live.emit(req, 'subtask.created', repo.pidOfCard(id), { card: repo.summaryOf(id), subtask_id: Number(lastInsertRowid) });
    res.status(201).json(repo.getCard(id));
  });

  app.patch('/api/subtasks/:id', (req, res) => {
    const id = intId(req.params.id);
    const s = db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) || notFound();
    const title = req.body.title !== undefined ? (str(req.body.title, 300) || bad('título obrigatório')) : s.title;
    const done = req.body.done !== undefined ? (req.body.done ? 1 : 0) : s.done;
    db.prepare('UPDATE subtasks SET title = ?, done = ? WHERE id = ?').run(title, done, id);
    live.emit(req, 'subtask.updated', repo.pidOfCard(s.card_id), { card: repo.summaryOf(s.card_id), subtask_id: id });
    res.json(repo.getCard(s.card_id));
  });

  app.delete('/api/subtasks/:id', (req, res) => {
    const id = intId(req.params.id);
    const s = db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) || notFound();
    db.prepare('DELETE FROM subtasks WHERE id = ?').run(id);
    live.emit(req, 'subtask.deleted', repo.pidOfCard(s.card_id), { card: repo.summaryOf(s.card_id), subtask_id: id });
    res.json(repo.getCard(s.card_id));
  });
}
