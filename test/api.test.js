// Testes de integração da API (node:test, sem dependências). Sobe o servidor com banco temporário.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = mkdtempSync(path.join(tmpdir(), 'kanban-test-'));
let server;
let token = null;
const USER = 'teste';
const PASS = 'senha-de-teste-123';

async function req(method, url, body, { auth = true, cookie } = {}) {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json();
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, cookie: (setCookie.match(/kanban_rt=[^;]*/) || [])[0] };
}

before(async () => {
  // usuário de teste criado pelo mesmo script usado em produção (senha pela entrada padrão)
  execFileSync(process.execPath, ['scripts/usuario.js', USER], { input: `${PASS}\n`, env: { ...process.env, DATA_DIR: dataDir } });
  server = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, KANBAN_REUSE_GRACE_MS: '800' }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* aguardando */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 49) throw new Error('servidor não subiu');
  }
  const { status, data } = await req('POST', '/auth/login', { username: USER, password: PASS }, { auth: false });
  assert.equal(status, 200);
  token = data.access_token;
});
after(() => { server?.kill(); rmSync(dataDir, { recursive: true, force: true }); });

test('rotas exigem autenticação', async () => {
  assert.equal((await req('GET', '/projects', null, { auth: false })).status, 401);
  assert.equal((await req('GET', '/projects', null, { auth: false, cookie: 'x=1' })).status, 401);
  const fake = token.split('.').slice(0, 2).join('.') + '.assinatura-falsa';
  const res = await fetch(`${BASE}/projects`, { headers: { Authorization: `Bearer ${fake}` } });
  assert.equal(res.status, 401);
  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') + '.' + token.split('.')[1] + '.';
  assert.equal((await fetch(`${BASE}/projects`, { headers: { Authorization: `Bearer ${none}` } })).status, 401);
  assert.equal((await req('GET', '/health', null, { auth: false })).status, 200);
});

test('login: senha errada recusa; status informa usuário configurado', async () => {
  assert.equal((await req('POST', '/auth/login', { username: USER, password: 'errada' }, { auth: false })).status, 401);
  assert.equal((await req('POST', '/auth/login', { username: 'outro', password: PASS }, { auth: false })).status, 401);
  assert.deepEqual((await req('GET', '/auth/status', null, { auth: false })).data, { configured: true });
});

test('refresh rotaciona o token, detecta reuso e logout encerra a sessão', async () => {
  const login = await req('POST', '/auth/login', { username: USER, password: PASS }, { auth: false });
  const rt1 = login.cookie;
  assert.ok(rt1);
  const r1 = await req('POST', '/auth/refresh', null, { auth: false, cookie: rt1 });
  assert.equal(r1.status, 200);
  assert.ok(r1.cookie && r1.cookie !== rt1, 'refresh token novo a cada renovação');
  // reuso imediato do token antigo: corrida entre abas -> 409 (sem derrubar a sessão)
  assert.equal((await req('POST', '/auth/refresh', null, { auth: false, cookie: rt1 })).status, 409);
  const r2 = await req('POST', '/auth/refresh', null, { auth: false, cookie: r1.cookie });
  assert.equal(r2.status, 200);
  // access token da sessão funciona
  const access = r2.data.access_token;
  assert.equal((await fetch(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${access}` } })).status, 200);
  // logout revoga a família: access token e refresh deixam de valer na hora
  assert.equal((await req('POST', '/auth/logout', null, { auth: false, cookie: r2.cookie })).status, 204);
  assert.equal((await fetch(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${access}` } })).status, 401);
  assert.equal((await req('POST', '/auth/refresh', null, { auth: false, cookie: r2.cookie })).status, 401);
  // a sessão principal dos outros testes continua válida
  assert.equal((await req('GET', '/auth/me')).status, 200);
});

test('reuso de refresh token antigo (fora da janela) revoga a sessão inteira', async () => {
  const login = await req('POST', '/auth/login', { username: USER, password: PASS }, { auth: false });
  const r1 = await req('POST', '/auth/refresh', null, { auth: false, cookie: login.cookie });
  assert.equal(r1.status, 200);
  await new Promise((r) => setTimeout(r, 900)); // passa a janela de corrida entre abas
  // atacante reapresenta o token antigo
  assert.equal((await req('POST', '/auth/refresh', null, { auth: false, cookie: login.cookie })).status, 401);
  // o token legítimo mais novo também deixa de valer, e o access token da família cai
  assert.equal((await req('POST', '/auth/refresh', null, { auth: false, cookie: r1.cookie })).status, 401);
  assert.equal((await fetch(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${r1.data.access_token}` } })).status, 401);
});

test('refresh: origem diferente é recusada', async () => {
  const login = await req('POST', '/auth/login', { username: USER, password: PASS }, { auth: false });
  const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', headers: { Cookie: login.cookie, Origin: 'http://malicioso.example' } });
  assert.equal(res.status, 403);
});

test('primeiro uso cria um projeto com colunas padrão', async () => {
  const { data: projects } = await req('GET', '/projects');
  assert.equal(projects.length, 1);
  const { data: board } = await req('GET', `/projects/${projects[0].id}/board`);
  assert.deepEqual(board.columns.map((c) => c.title), ['A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
});

test('fluxo de tarefa: criar, editar, subtarefas, comentários, mover, excluir', async () => {
  const { data: [project] } = await req('GET', '/projects');
  const { data: board } = await req('GET', `/projects/${project.id}/board`);
  const [todo, doing] = board.columns;

  const { status, data: card } = await req('POST', '/cards', { column_id: todo.id, title: '  Tarefa A  ' });
  assert.equal(status, 201);
  assert.equal(card.title, 'Tarefa A');

  const { data: edited } = await req('PATCH', `/cards/${card.id}`, { priority: 'alta', due_date: '2026-12-01', description: 'desc' });
  assert.equal(edited.priority, 'alta');
  assert.equal(edited.description, 'desc');
  assert.equal(edited.has_description, true);

  const { data: withSub } = await req('POST', `/cards/${card.id}/subtasks`, { title: 'Sub 1' });
  assert.equal(withSub.subtasks.length, 1);
  const { data: toggled } = await req('PATCH', `/subtasks/${withSub.subtasks[0].id}`, { done: true });
  assert.equal(toggled.subtasks[0].done, true);

  await req('POST', `/cards/${card.id}/comments`, { body: 'Oi', author: 'Ana' });
  const { data: comments } = await req('GET', `/cards/${card.id}/comments`);
  assert.equal(comments.length, 1);

  await req('PUT', `/columns/${doing.id}/cards`, { ids: [card.id] });
  const { data: after1 } = await req('GET', `/projects/${project.id}/board`);
  assert.equal(after1.columns[1].cards[0].id, card.id);
  assert.equal(after1.columns[1].cards[0].comment_count, 1);

  assert.equal((await req('DELETE', `/cards/${card.id}`)).status, 204);
  assert.equal((await req('GET', `/cards/${card.id}`)).status, 404);
});

test('quadro traz só o resumo; detalhes e busca vêm em rotas próprias', async () => {
  const { data: [project] } = await req('GET', '/projects');
  const { data: b0 } = await req('GET', `/projects/${project.id}/board`);
  const { data: card } = await req('POST', '/cards', { column_id: b0.columns[0].id, title: 'Resumo x detalhe' });
  await req('PATCH', `/cards/${card.id}`, { description: 'texto_secreto 100% longo', priority: 'alta' });
  await req('POST', `/cards/${card.id}/subtasks`, { title: 'Sub visível' });
  const { data: b1 } = await req('GET', `/projects/${project.id}/board`);
  const summary = b1.columns[0].cards.find((c) => c.id === card.id);
  assert.deepEqual(Object.keys(summary).sort(), ['column_id', 'comment_count', 'due_date', 'has_description', 'id', 'priority', 'subtasks', 'title']);
  assert.equal(summary.has_description, true);
  assert.equal(summary.subtasks[0].title, 'Sub visível');
  const { data: full } = await req('GET', `/cards/${card.id}`);
  assert.equal(full.description, 'texto_secreto 100% longo');
  assert.ok(full.created_at && full.updated_at);
  // busca acha pela descrição e pela subtarefa; % e _ são literais
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=secreto`)).data.ids, [card.id]);
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=visível`)).data.ids, [card.id]);
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=100%25`)).data.ids, [card.id]);
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=_x_inexistente`)).data.ids, []);
  assert.equal((await req('GET', `/projects/${project.id}/search?q=x`, null, { auth: false })).status, 401);
  await req('DELETE', `/cards/${card.id}`);
});

test('texto rico (Tiptap): validação, links seguros, busca pelo texto e comentários', async () => {
  const { data: [project] } = await req('GET', '/projects');
  const { data: b0 } = await req('GET', `/projects/${project.id}/board`);
  const { data: card } = await req('POST', '/cards', { column_id: b0.columns[0].id, title: 'Rico' });
  const doc = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Título' }] },
    { type: 'paragraph', content: [
      { type: 'text', text: 'negrito', marks: [{ type: 'bold' }] },
      { type: 'text', text: ' perigoso', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
      { type: 'text', text: ' ok', marks: [{ type: 'link', attrs: { href: 'https://exemplo.com', onclick: 'x' } }, { type: 'inventada' }] },
    ] },
  ] };
  const { status, data } = await req('PATCH', `/cards/${card.id}`, { description: JSON.stringify(doc) });
  assert.equal(status, 200);
  const saved = JSON.parse(data.description);
  const marks = saved.content[1].content.map((t) => t.marks || []);
  assert.deepEqual(marks[0], [{ type: 'bold' }]);
  assert.deepEqual(marks[1], [], 'link javascript: removido');
  assert.deepEqual(marks[2], [{ type: 'link', attrs: { href: 'https://exemplo.com' } }], 'atributos extras e marcas desconhecidas removidos');
  assert.equal(data.has_description, true);
  // busca usa o texto, não o JSON
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=perigoso`)).data.ids, [card.id]);
  assert.deepEqual((await req('GET', `/projects/${project.id}/search?q=paragraph`)).data.ids, []);
  // nó desconhecido é recusado
  const bad = { type: 'doc', content: [{ type: 'script', content: [] }] };
  assert.equal((await req('PATCH', `/cards/${card.id}`, { description: JSON.stringify(bad) })).status, 400);
  // documento vazio limpa a descrição
  const empty = await req('PATCH', `/cards/${card.id}`, { description: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }) });
  assert.equal(empty.data.description, '');
  assert.equal(empty.data.has_description, false);
  // comentários ricos; vazio é recusado
  const c1 = await req('POST', `/cards/${card.id}/comments`, { body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'oi', marks: [{ type: 'italic' }] }] }] }) });
  assert.equal(c1.status, 201);
  assert.equal(JSON.parse(c1.data.body).content[0].content[0].marks[0].type, 'italic');
  assert.equal((await req('POST', `/cards/${card.id}/comments`, { body: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }) })).status, 400);
  await req('DELETE', `/cards/${card.id}`);
});

test('colunas: criar, renomear, reordenar e excluir', async () => {
  const { data: [project] } = await req('GET', '/projects');
  const { data: col } = await req('POST', '/columns', { project_id: project.id, title: 'Bloqueado' });
  await req('PATCH', `/columns/${col.id}`, { title: 'Impedido' });
  const { data: b1 } = await req('GET', `/projects/${project.id}/board`);
  const ids = b1.columns.map((c) => c.id).reverse();
  await req('PUT', '/columns/order', { ids });
  const { data: b2 } = await req('GET', `/projects/${project.id}/board`);
  assert.deepEqual(b2.columns.map((c) => c.id), ids);
  assert.equal(b2.columns[0].title, 'Impedido');
  assert.equal((await req('DELETE', `/columns/${col.id}`)).status, 204);
});

test('validações retornam 400/404', async () => {
  assert.equal((await req('POST', '/cards', { column_id: 999999, title: 'x' })).status, 404);
  const { data: [project] } = await req('GET', '/projects');
  const { data: board } = await req('GET', `/projects/${project.id}/board`);
  assert.equal((await req('POST', '/cards', { column_id: board.columns[0].id, title: '   ' })).status, 400);
  const { data: card } = await req('POST', '/cards', { column_id: board.columns[0].id, title: 'v' });
  assert.equal((await req('PATCH', `/cards/${card.id}`, { priority: 'urgente' })).status, 400);
  assert.equal((await req('PATCH', `/cards/${card.id}`, { due_date: '01/12/2026' })).status, 400);
  assert.equal((await req('POST', '/projects', { name: '' })).status, 400);
});

test('projetos: criar com colunas padrão e excluir em cascata', async () => {
  const { data: p } = await req('POST', '/projects', { name: 'Outro' });
  const { data: board } = await req('GET', `/projects/${p.id}/board`);
  assert.equal(board.columns.length, 4);
  await req('POST', '/cards', { column_id: board.columns[0].id, title: 't' });
  assert.equal((await req('DELETE', `/projects/${p.id}`)).status, 204);
  assert.equal((await req('GET', `/projects/${p.id}/board`)).status, 404);
});

// ---- Tempo real (SSE)
async function openEvents(headers = {}) {
  const ctrl = new AbortController();
  const res = await fetch(`${BASE}/events`, { headers: { Authorization: `Bearer ${token}`, ...headers }, signal: ctrl.signal });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  const queue = [];
  // próximo evento (opcionalmente de um tipo), com limite de tempo
  async function next(type) {
    const deadline = Date.now() + 3000;
    for (;;) {
      while (queue.length) { const e = queue.shift(); if (!type || e.event === type) return e; }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`evento ${type || ''} não chegou`);
      let t;
      const r = await Promise.race([reader.read(), new Promise((ok) => { t = setTimeout(() => ok({ timeout: true }), left); })]);
      clearTimeout(t);
      if (r.timeout) continue;
      if (r.done) throw new Error('stream fechou');
      buf += r.value;
      const blocks = buf.split('\n\n');
      buf = blocks.pop();
      for (const b of blocks) {
        const e = { event: 'message', data: '', id: null };
        for (const line of b.split('\n')) {
          if (line.startsWith('id: ')) e.id = line.slice(4);
          else if (line.startsWith('event: ')) e.event = line.slice(7);
          else if (line.startsWith('data: ')) e.data = JSON.parse(line.slice(6));
        }
        if (e.event !== 'message') queue.push(e);
      }
    }
  }
  return { res, next, close: () => ctrl.abort() };
}

test('tempo real: exige token e anuncia a conexão', async () => {
  assert.equal((await fetch(`${BASE}/events`)).status, 401);
  const ev = await openEvents();
  assert.equal(ev.res.status, 200);
  assert.match(ev.res.headers.get('content-type'), /^text\/event-stream/);
  const hello = await ev.next();
  assert.equal(hello.event, 'hello');
  assert.match(hello.id, /^[a-z0-9]+-\d+$/);
  ev.close();
});

test('tempo real: tarefas, subtarefas, comentários e movimentos viram eventos', async () => {
  const ev = await openEvents();
  const hello = await ev.next('hello');
  const { data: [project] } = await req('GET', '/projects');
  const { data: board } = await req('GET', `/projects/${project.id}/board`);
  const [colA, colB] = board.columns;
  const send = (method, url, body) => fetch(BASE + url, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { Authorization: `Bearer ${token}`, 'X-Client-Id': 'aba-1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
  }).then((r) => (r.status === 204 ? null : r.json()));

  const card = await send('POST', '/cards', { column_id: colA.id, title: 'ao vivo' });
  let e = await ev.next('card.created');
  assert.equal(e.data.project_id, project.id);
  assert.equal(e.data.origin, 'aba-1');
  assert.equal(e.data.card.id, card.id);
  assert.equal(e.data.card.description, undefined, 'evento leva só o resumo');

  await send('PATCH', `/cards/${card.id}`, { priority: 'alta' });
  e = await ev.next('card.updated');
  assert.equal(e.data.card.priority, 'alta');
  assert.equal(e.data.description_changed, false);

  const withSub = await send('POST', `/cards/${card.id}/subtasks`, { title: 's1' });
  e = await ev.next('subtask.created');
  assert.equal(e.data.card.subtasks.length, 1);
  await send('PATCH', `/subtasks/${withSub.subtasks[0].id}`, { done: true });
  e = await ev.next('subtask.updated');
  assert.equal(e.data.card.subtasks[0].done, true);

  const cm = await send('POST', `/cards/${card.id}/comments`, { body: 'oi', author: 'eu' });
  e = await ev.next('comment.created');
  assert.deepEqual([e.data.card_id, e.data.comment_count], [card.id, 1]);
  await send('DELETE', `/comments/${cm.id}`);
  e = await ev.next('comment.deleted');
  assert.equal(e.data.comment_count, 0);

  await send('PUT', `/columns/${colB.id}/cards`, { ids: [card.id] });
  e = await ev.next('cards.moved');
  assert.deepEqual([e.data.column_id, e.data.ids], [colB.id, [card.id]]);

  // MCP/app sem X-Client-Id: origem vazia (todas as abas aplicam)
  await req('DELETE', `/cards/${card.id}`);
  e = await ev.next('card.deleted');
  assert.deepEqual([e.data.id, e.data.origin, e.data.project_id], [card.id, '', project.id]);
  ev.close();

  // retomada: com o último id recebido, o servidor reenvia o que foi perdido, na ordem
  const again = await openEvents({ 'Last-Event-ID': hello.id });
  assert.equal((await again.next()).event, 'card.created');
  assert.equal((await again.next()).event, 'card.updated');
  again.close();
  // id desconhecido (ex.: servidor reiniciou): pede recarga completa
  const stale = await openEvents({ 'Last-Event-ID': 'zzz-1' });
  assert.equal((await stale.next()).event, 'resync');
  stale.close();
});

test('tempo real: projetos e colunas viram eventos', async () => {
  const ev = await openEvents();
  await ev.next('hello');
  const { data: p } = await req('POST', '/projects', { name: 'Live' });
  assert.equal((await ev.next('project.created')).data.project.name, 'Live');
  await req('PATCH', `/projects/${p.id}`, { name: 'Live 2' });
  assert.equal((await ev.next('project.updated')).data.project.name, 'Live 2');
  const { data: col } = await req('POST', '/columns', { project_id: p.id, title: 'Nova' });
  let e = await ev.next('column.created');
  assert.deepEqual([e.data.project_id, e.data.column.id], [p.id, col.id]);
  await req('PATCH', `/columns/${col.id}`, { title: 'Renomeada' });
  assert.equal((await ev.next('column.updated')).data.column.title, 'Renomeada');
  const { data: board } = await req('GET', `/projects/${p.id}/board`);
  const ids = board.columns.map((c) => c.id).reverse();
  await req('PUT', '/columns/order', { ids });
  e = await ev.next('columns.reordered');
  assert.deepEqual([e.data.project_id, e.data.ids], [p.id, ids]);
  await req('DELETE', `/columns/${col.id}`);
  assert.deepEqual((await ev.next('column.deleted')).data, { id: col.id, project_id: p.id, origin: '' });
  await req('DELETE', `/projects/${p.id}`);
  assert.equal((await ev.next('project.deleted')).data.id, p.id);
  ev.close();
});

test('lousa: começa vazia, grava a cena inteira, valida e avisa pelo tempo real', async () => {
  assert.equal((await req('GET', '/whiteboard', null, { auth: false })).status, 401);
  assert.equal((await req('PUT', '/whiteboard', { scene: { elements: [] } }, { auth: false })).status, 401);
  const empty = (await req('GET', '/whiteboard')).data;
  assert.deepEqual({ ...empty, rev: 0 }, { scene: null, updated_at: null, rev: 0 });
  assert.ok(Number.isInteger(empty.rev));

  const ev = await openEvents();
  await ev.next('hello');
  const scene = {
    elements: [{ id: 'a1', type: 'rectangle', x: 10, y: 20, width: 100, height: 50, version: 1 }],
    appState: { viewBackgroundColor: '#ffffff' },
    files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: 'data:image/png;base64,AAAA' } },
  };
  const put = await req('PUT', '/whiteboard', { scene });
  assert.equal(put.status, 200);
  assert.match(put.data.updated_at, /^\d{4}-\d{2}-\d{2} /);
  const e = await ev.next('whiteboard.updated');
  assert.equal(e.data.updated_at, put.data.updated_at);
  assert.deepEqual((await req('GET', '/whiteboard')).data.scene, scene);

  // cena com imagem grande passa do limite geral de 1 MB, mas não do limite da lousa
  const big = { elements: [], files: { f2: { id: 'f2', mimeType: 'image/png', dataURL: `data:image/png;base64,${'A'.repeat(2 * 1024 * 1024)}` } } };
  assert.equal((await req('PUT', '/whiteboard', { scene: big })).status, 200);
  assert.equal((await req('GET', '/whiteboard')).data.scene.files.f2.dataURL.length, big.files.f2.dataURL.length);

  for (const body of [{}, { scene: [] }, { scene: { elements: {} } }, { scene: { elements: [], files: [] } }]) {
    assert.equal((await req('PUT', '/whiteboard', body)).status, 400);
  }
  // as outras rotas continuam com o limite de 1 MB
  assert.equal((await req('POST', '/projects', { name: 'x', pad: 'A'.repeat(2 * 1024 * 1024) })).status, 413);
  ev.close();
});

test('lousa: elementos do agente avisam pelo tempo real e barram salvamento desatualizado', async () => {
  const ev = await openEvents();
  await ev.next('hello');
  const { rev: base } = (await req('PUT', '/whiteboard', { scene: { elements: [] } })).data;
  await ev.next('whiteboard.updated');

  const add = await req('POST', '/whiteboard/elements', { elements: [
    { type: 'rectangle', ref: 'a', x: 0, y: 0, width: 100, height: 50, text: 'oi' },
    { type: 'diamond', ref: 'b', x: 300, y: 0 },
    { type: 'arrow', start: 'a', end: 'b' },
  ] });
  assert.equal(add.status, 200);
  assert.ok(add.data.rev > base);
  const [rect, label, , arrow] = add.data.elements;
  assert.equal(rect.ref, 'a');
  assert.equal(label.containerId, rect.id);
  assert.deepEqual(arrow.startBinding.elementId, rect.id);
  assert.deepEqual(rect.boundElements.map((b) => b.type), ['text', 'arrow']);
  const e = await ev.next('whiteboard.agent');
  assert.equal(e.data.action, 'add');
  assert.equal(e.data.rev, add.data.rev);
  assert.equal(e.data.elements.length, 4);

  // o navegador que salvaria a cena antiga (sem o que o agente fez) recebe 409; com a revisão nova, passa
  assert.equal((await req('PUT', '/whiteboard', { scene: { elements: [] }, base })).status, 409);
  const scene = (await req('GET', '/whiteboard')).data;
  assert.equal(scene.rev, add.data.rev);
  assert.equal(scene.scene.elements.length, 4);

  const upd = await req('PATCH', '/whiteboard/elements', { changes: [{ id: rect.id, x: 0, y: 200 }] });
  assert.equal(upd.status, 200);
  const moved = upd.data.elements.find((x) => x.id === arrow.id);
  assert.ok(moved.y > 50 && moved.version > arrow.version, 'a seta acompanha a forma');
  assert.equal((await ev.next('whiteboard.agent')).data.action, 'update');

  const del = await req('DELETE', '/whiteboard/elements', { ids: [rect.id] });
  assert.deepEqual(del.data.removed.sort(), [rect.id, label.id].sort());
  assert.equal(del.data.elements.find((x) => x.id === arrow.id).startBinding, null);
  assert.equal((await ev.next('whiteboard.agent')).data.action, 'delete');

  for (const [method, body] of [
    ['POST', { elements: [] }], ['POST', { elements: [{ type: 'star', x: 0, y: 0 }] }], ['POST', { elements: [{ type: 'rectangle', x: 'a', y: 0 }] }],
    ['POST', { elements: [{ type: 'arrow', start: 'nada', end: 'nada' }] }], ['POST', { elements: [{ type: 'rectangle', x: 0, y: 0, strokeColor: 'red' }] }],
    ['PATCH', { changes: [{ id: 'nada', x: 1 }] }], ['DELETE', { ids: ['nada'] }],
  ]) assert.equal((await req(method, '/whiteboard/elements', body)).status, 400, JSON.stringify(body));
  assert.equal((await req('POST', '/whiteboard/elements', { elements: [{ type: 'text', x: 0, y: 0, text: 'x' }] }, { auth: false })).status, 401);

  // fundo da tela: grava no appState, avisa pelo tempo real e também barra salvamento desatualizado
  const before = (await req('GET', '/whiteboard')).data.rev;
  const bg = await req('PUT', '/whiteboard/background', { color: '#fffce8' });
  assert.equal(bg.status, 200);
  assert.equal(bg.data.background, '#fffce8');
  const be = await ev.next('whiteboard.agent');
  assert.equal(be.data.action, 'background');
  assert.equal(be.data.background, '#fffce8');
  assert.equal((await req('GET', '/whiteboard')).data.scene.appState.viewBackgroundColor, '#fffce8');
  assert.equal((await req('PUT', '/whiteboard', { scene: { elements: [] }, base: before })).status, 409);
  assert.equal((await req('PUT', '/whiteboard/background', { color: 'amarelo' })).status, 400);
  assert.equal((await req('PUT', '/whiteboard/background', { color: '#fff' }, { auth: false })).status, 401);
  ev.close();
});
