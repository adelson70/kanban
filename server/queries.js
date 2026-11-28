// Consultas compartilhadas pelas rotas e formato dos cards nas respostas
import { notFound } from './http.js';

const mapSubtasks = (list) => list.map((s) => ({ id: s.id, title: s.title, done: !!s.done }));

// Resumo do card: só o que aparece no quadro (sem descrição, datas internas e posição)
function summarizeCard(c, subtasks) {
  return {
    id: c.id, column_id: c.column_id, title: c.title, has_description: !!c.has_description, priority: c.priority,
    due_date: c.due_date, comment_count: c.comment_count, subtasks: mapSubtasks(subtasks),
  };
}

export function createQueries(db) {
  const CARD_SQL = `SELECT c.*, (SELECT COUNT(*) FROM comments WHERE card_id = c.id) AS comment_count FROM cards c`;
  const subtasksOf = db.prepare('SELECT id, title, done FROM subtasks WHERE card_id = ? ORDER BY position, id');
  const cardById = db.prepare(`${CARD_SQL} WHERE c.id = ?`);
  const projectById = db.prepare('SELECT * FROM projects WHERE id = ?');
  const boardColumns = db.prepare('SELECT id, title, position FROM columns WHERE project_id = ? ORDER BY position, id');
  const boardCards = db.prepare(`SELECT c.id, c.column_id, c.title, c.priority, c.due_date, c.description_text <> '' AS has_description,
    COALESCE(cm.n, 0) AS comment_count FROM cards c
    JOIN columns col ON col.id = c.column_id
    LEFT JOIN (SELECT card_id, COUNT(*) AS n FROM comments GROUP BY card_id) cm ON cm.card_id = c.id
    WHERE col.project_id = ? ORDER BY c.position, c.id`);
  const boardSubtasks = db.prepare(`SELECT s.id, s.card_id, s.title, s.done FROM subtasks s
    JOIN cards c ON c.id = s.card_id JOIN columns col ON col.id = c.column_id
    WHERE col.project_id = ? ORDER BY s.position, s.id`);
  const pidOfColumnSql = db.prepare('SELECT project_id FROM columns WHERE id = ?');
  const pidOfCardSql = db.prepare('SELECT col.project_id FROM cards c JOIN columns col ON col.id = c.column_id WHERE c.id = ?');
  const commentCountSql = db.prepare('SELECT COUNT(*) AS n FROM comments WHERE card_id = ?');

  // Card completo (painel de detalhes e respostas de edição)
  function serializeCard(c) {
    return {
      id: c.id, column_id: c.column_id, title: c.title, description: c.description, has_description: c.description_text !== '',
      priority: c.priority, due_date: c.due_date, position: c.position, created_at: c.created_at, updated_at: c.updated_at,
      comment_count: c.comment_count, subtasks: mapSubtasks(subtasksOf.all(c.id)),
    };
  }

  return {
    nextPos: (table, where, id) => db.prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS p FROM ${table} WHERE ${where} = ?`).get(id).p,
    getProject: (id) => projectById.get(id) || notFound(),
    getCard(id) {
      const c = cardById.get(id);
      if (!c) notFound();
      return serializeCard(c);
    },
    // Resumo do card no mesmo formato do quadro (usado nos eventos de tempo real)
    summaryOf(id) {
      const c = cardById.get(id);
      return c ? summarizeCard({ ...c, has_description: c.description_text !== '' }, subtasksOf.all(id)) : null;
    },
    // Quadro: 3 consultas (colunas, cards, subtarefas), agrupadas em memória
    boardOf(project) {
      const subsByCard = new Map();
      for (const st of boardSubtasks.all(project.id)) {
        const list = subsByCard.get(st.card_id);
        if (list) list.push(st); else subsByCard.set(st.card_id, [st]);
      }
      const cols = boardColumns.all(project.id).map((col) => ({ ...col, cards: [] }));
      const byId = new Map(cols.map((c) => [c.id, c]));
      for (const row of boardCards.all(project.id)) byId.get(row.column_id)?.cards.push(summarizeCard(row, subsByCard.get(row.id) || []));
      return { project, columns: cols };
    },
    pidOfColumn: (id) => pidOfColumnSql.get(id)?.project_id ?? null,
    pidOfCard: (id) => pidOfCardSql.get(id)?.project_id ?? null,
    commentCount: (cardId) => commentCountSql.get(cardId).n,
  };
}
