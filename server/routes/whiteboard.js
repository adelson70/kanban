// Lousa: uma cena do Excalidraw, independente de projetos e tarefas. Guardada inteira (JSON) a cada salvamento.
import express from 'express';
import { bad } from '../http.js';

export const WHITEBOARD_PATH = '/api/whiteboard';
const MAX_BYTES = 25 * 1024 * 1024; // imagens coladas vão dentro da cena (data URL)

export function whiteboardRoutes(app, { db, live }) {
  const get = db.prepare('SELECT scene, updated_at FROM whiteboard WHERE id = 1');
  const put = db.prepare(`INSERT INTO whiteboard (id, scene, updated_at) VALUES (1, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET scene = excluded.scene, updated_at = excluded.updated_at`);

  app.get(WHITEBOARD_PATH, (_req, res) => {
    const row = get.get();
    res.json(row ? { scene: JSON.parse(row.scene), updated_at: row.updated_at } : { scene: null, updated_at: null });
  });

  app.put(WHITEBOARD_PATH, express.json({ limit: MAX_BYTES }), (req, res) => {
    const scene = req.body?.scene;
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) bad('cena inválida');
    if (!Array.isArray(scene.elements)) bad('cena sem elementos');
    if (scene.files != null && (typeof scene.files !== 'object' || Array.isArray(scene.files))) bad('arquivos inválidos');
    put.run(JSON.stringify({ elements: scene.elements, appState: scene.appState ?? {}, files: scene.files ?? {} }));
    const { updated_at } = get.get();
    live.emit(req, 'whiteboard.updated', null, { updated_at });
    res.json({ updated_at });
  });
}
