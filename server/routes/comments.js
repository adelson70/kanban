// Comentários das tarefas
import { str, bad, notFound, intId } from '../http.js';
import { normalizeRich } from '../rich.js';

export function commentRoutes(app, { db, tx, repo, live }) {
  app.get('/api/cards/:id/comments', (req, res) => {
    const id = intId(req.params.id);
    repo.getCard(id);
    res.json(db.prepare('SELECT * FROM comments WHERE card_id = ? ORDER BY created_at DESC, id DESC').all(id));
  });

  app.post('/api/cards/:id/comments', (req, res) => {
    const id = intId(req.params.id);
    repo.getCard(id);
    let rich;
    try { rich = normalizeRich(typeof req.body.body === 'string' ? req.body.body : '', { maxBytes: 100_000 }); } catch (e) { bad(`comentário: ${e.message}`); }
    if (!rich.text) bad('comentário vazio');
    const body = rich.stored;
    const author = str(req.body.author, 100) || 'Anônimo';
    const { lastInsertRowid } = db.prepare('INSERT INTO comments (card_id, author, body) VALUES (?, ?, ?)').run(id, author, body);
    live.emit(req, 'comment.created', repo.pidOfCard(id), { card_id: id, comment_id: Number(lastInsertRowid), comment_count: repo.commentCount(id) });
    res.status(201).json(db.prepare('SELECT * FROM comments WHERE id = ?').get(lastInsertRowid));
  });

  app.delete('/api/comments/:id', (req, res) => {
    const id = intId(req.params.id);
    const cm = db.prepare('SELECT card_id FROM comments WHERE id = ?').get(id) || notFound();
    db.prepare('DELETE FROM comments WHERE id = ?').run(id);
    live.emit(req, 'comment.deleted', repo.pidOfCard(cm.card_id), { card_id: cm.card_id, comment_id: id, comment_count: repo.commentCount(cm.card_id) });
    res.status(204).end();
  });
}
