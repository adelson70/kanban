// Banco SQLite: abertura, esquema, migrações e transação
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { setupAuthSchema } from './auth.js';

export function openDb(dataDir) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'kanban.db'));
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
    -- Lousa (Excalidraw): uma só, sem vínculo com projeto ou tarefa; a cena fica em JSON
    CREATE TABLE IF NOT EXISTS whiteboard (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      scene TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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
    if (db.prepare('SELECT COUNT(*) AS n FROM columns').get().n === 0) seedColumns(db, pid);
  }
  return db;
}

// Colunas com que todo projeto novo começa
export function seedColumns(db, pid) {
  const ins = db.prepare('INSERT INTO columns (project_id, title, position) VALUES (?, ?, ?)');
  ['A fazer', 'Em andamento', 'Em revisão', 'Concluído'].forEach((t, i) => ins.run(pid, t, i));
}

export const transaction = (db) => (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};
