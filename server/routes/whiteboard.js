// Lousa: uma cena do Excalidraw, independente de projetos e tarefas. Guardada inteira (JSON) a cada salvamento.
// O MCP desenha por /api/whiteboard/elements; cada alteração dele vai pelo tempo real com os elementos tocados,
// para o navegador mostrar o cursor do agente desenhando.
import express from 'express';
import { bad, HttpError } from '../http.js';
import { addElements, updateElements, removeElements, setBackground } from '../lousa.js';

export const WHITEBOARD_PATH = '/api/whiteboard';
const MAX_BYTES = 25 * 1024 * 1024; // imagens coladas vão dentro da cena (data URL)

export function whiteboardRoutes(app, { db, live }) {
  const get = db.prepare('SELECT scene, updated_at FROM whiteboard WHERE id = 1');
  const put = db.prepare(`INSERT INTO whiteboard (id, scene, updated_at) VALUES (1, ?, datetime('now'))
    ON CONFLICT(id) DO UPDATE SET scene = excluded.scene, updated_at = excluded.updated_at`);

  // Revisão da cena (em memória; começa no relógio para seguir crescendo depois de reiniciar).
  // Um salvamento do navegador feito sobre uma revisão anterior a uma alteração do agente é recusado (409):
  // gravaria a cena inteira sem o que o agente acabou de desenhar.
  let rev = Date.now();
  let agentRev = 0;
  const read = () => { const row = get.get(); return row ? JSON.parse(row.scene) : { elements: [], appState: {}, files: {} }; };
  const write = (scene) => { put.run(JSON.stringify(scene)); rev++; return { updated_at: get.get().updated_at, rev }; };

  app.get(WHITEBOARD_PATH, (_req, res) => {
    const row = get.get();
    res.json(row ? { scene: JSON.parse(row.scene), updated_at: row.updated_at, rev } : { scene: null, updated_at: null, rev });
  });

  app.put(WHITEBOARD_PATH, express.json({ limit: MAX_BYTES }), (req, res) => {
    const scene = req.body?.scene;
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) bad('cena inválida');
    if (!Array.isArray(scene.elements)) bad('cena sem elementos');
    if (scene.files != null && (typeof scene.files !== 'object' || Array.isArray(scene.files))) bad('arquivos inválidos');
    const base = req.body.base;
    if (base != null && (!Number.isInteger(base) || base < agentRev)) throw new HttpError(409, 'a lousa mudou; recarregue antes de salvar');
    const out = write({ elements: scene.elements, appState: scene.appState ?? {}, files: scene.files ?? {} });
    live.emit(req, 'whiteboard.updated', null, out);
    res.json(out);
  });

  // Alterações do agente: aplicadas na cena guardada; o evento leva os elementos finais
  const agent = (action, fn) => (req, res) => {
    const scene = read();
    const { elements, changed, removed = [], created } = fn(scene, req.body || {});
    const out = write({ ...scene, elements });
    agentRev = out.rev;
    live.emit(req, 'whiteboard.agent', null, { ...out, action, elements: changed, removed });
    res.json({ ...out, elements: (created || changed), removed });
  };
  app.post(`${WHITEBOARD_PATH}/elements`, agent('add', (scene, body) => {
    const r = addElements(scene, body.elements);
    // devolve o id criado para cada ref
    r.created = r.created.map((e) => ({ ...e, ref: [...r.refs].find(([, v]) => v === e)?.[0] }));
    return r;
  }));
  app.patch(`${WHITEBOARD_PATH}/elements`, agent('update', (scene, body) => updateElements(scene, body.changes)));
  app.delete(`${WHITEBOARD_PATH}/elements`, agent('delete', (scene, body) => removeElements(scene, body.ids)));
  app.put(`${WHITEBOARD_PATH}/background`, (req, res) => {
    const scene = read();
    const appState = setBackground(scene, req.body?.color);
    const out = write({ ...scene, appState });
    agentRev = out.rev;
    const background = appState.viewBackgroundColor;
    live.emit(req, 'whiteboard.agent', null, { ...out, action: 'background', elements: [], removed: [], background });
    res.json({ ...out, background });
  });
}
