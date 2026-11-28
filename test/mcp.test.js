// Testes do servidor MCP: sobe a API com banco temporário e conversa com o mcp.js pelo stdio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { textToRich, richToText } from '../mcp.js';

const PORT = 3990 + Math.floor(Math.random() * 9);
const dataDir = mkdtempSync(path.join(tmpdir(), 'kanban-mcp-'));
const USER = 'teste';
const PASS = 'senha-de-teste-123';
let server;
let mcp;
let nextId = 1;
const pending = new Map();

function rpc(method, params) {
  const id = nextId++;
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((resolve) => pending.set(id, resolve));
}
async function call(name, args = {}) {
  const { result, error } = await rpc('tools/call', { name, arguments: args });
  if (error) throw new Error(error.message);
  return { text: result.content[0].text, isError: !!result.isError };
}
const ok = async (name, args) => { const r = await call(name, args); assert.ok(!r.isError, r.text); return r.text; };
const ENC_KEY = 'chave-de-teste-com-mais-de-32-caracteres';
const env = { ...process.env, DATA_DIR: dataDir, KANBAN_ENC_KEY: ENC_KEY };
const setUser = () => execFileSync(process.execPath, ['scripts/usuario.js', USER], { input: `${PASS}\n`, env });
const tokenScript = (...args) => execFileSync(process.execPath, ['scripts/token-mcp.js', ...args], { env, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
let TOKEN;
const startMcp = (token) => {
  mcp?.kill();
  mcp = spawn(process.execPath, ['mcp.js'], { env: { ...process.env, KANBAN_URL: `http://127.0.0.1:${PORT}`, KANBAN_TOKEN: token }, stdio: ['pipe', 'pipe', 'inherit'] });
  readline.createInterface({ input: mcp.stdout }).on('line', (line) => {
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
};

before(async () => {
  setUser();
  TOKEN = tokenScript();
  server = spawn(process.execPath, ['server.js'], { env: { ...env, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break; } catch { /* aguardando */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 49) throw new Error('servidor não subiu');
  }
  startMcp(TOKEN);
});
after(() => { mcp?.kill(); server?.kill(); rmSync(dataDir, { recursive: true, force: true }); });

test('initialize e tools/list', async () => {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'kanban');
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const names = (await rpc('tools/list')).result.tools.map((t) => t.name);
  for (const n of ['listar_projetos', 'ver_quadro', 'ver_tarefa', 'criar_projeto', 'criar_tarefa', 'editar_tarefa', 'mover_tarefa', 'comentar', 'editar_subtarefa', 'ver_lousa', 'desenhar_na_lousa', 'editar_lousa', 'apagar_da_lousa', 'fundo_da_lousa', 'exportar_lousa']) assert.ok(names.includes(n), n);
  assert.equal((await rpc('metodo/inexistente')).error.code, -32601);
});

test('fluxo completo: projeto, tarefa, subtarefas, comentário, mover, busca', async () => {
  assert.match(await ok('criar_projeto', { nome: 'Projeto MCP' }), /Coluna #\d+ A fazer/);
  assert.match(await ok('listar_projetos'), /Projeto MCP/);

  const criada = await ok('criar_tarefa', {
    projeto: 'projeto mcp', titulo: 'Escrever docs', descricao: 'Primeiro parágrafo\n\n- item a\n- item b',
    prioridade: 'alta', prazo: '2026-12-01', subtarefas: ['rascunho', 'revisão'],
  });
  const id = Number(/Tarefa #(\d+)/.exec(criada)[1]);
  assert.match(criada, /Coluna: #\d+ A fazer/);
  assert.match(criada, /Prioridade: alta \| Prazo: 2026-12-01/);
  assert.match(criada, /Primeiro parágrafo\n\n- item a\n- item b/);
  const subId = Number(/\[ \] #(\d+) rascunho/.exec(criada)[1]);

  assert.match(await ok('editar_subtarefa', { subtarefa_id: subId, concluida: true }), /concluída/);
  assert.match(await ok('comentar', { tarefa_id: id, texto: 'Feito pelo MCP' }), /Comentário #\d+/);
  assert.match(await ok('editar_tarefa', { tarefa_id: id, titulo: 'Escrever a documentação', prioridade: 'nenhuma' }), /Prioridade: nenhuma/);

  const outra = Number(/Tarefa #(\d+)/.exec(await ok('criar_tarefa', { projeto: 'Projeto MCP', titulo: 'Outra', coluna: 'concluido' }))[1]);
  assert.match(await ok('mover_tarefa', { tarefa_id: id, coluna: 'Concluído', posicao: 0 }), /posição 1 de 2/);

  const detalhe = await ok('ver_tarefa', { tarefa_id: id });
  assert.match(detalhe, /Coluna: #\d+ Concluído/);
  assert.match(detalhe, /\[x\] #\d+ rascunho/);
  assert.match(detalhe, /Claude em .*:\n {4}Feito pelo MCP/);

  const quadro = await ok('ver_quadro', { projeto: 'Projeto MCP' });
  assert.ok(quadro.indexOf(`  #${id} `) < quadro.indexOf(`  #${outra} `), 'tarefa movida para o topo');
  assert.match(quadro, /subtarefas 1\/2, 1 comentário/);

  const busca = await ok('buscar_tarefas', { projeto: 'Projeto MCP', texto: 'revisão' });
  assert.match(busca, new RegExp(`  #${id} `));
  assert.doesNotMatch(busca, new RegExp(`  #${outra} `));
});

test('erros voltam como isError com mensagem útil', async () => {
  const r1 = await call('ver_quadro', { projeto: 'não existe' });
  assert.ok(r1.isError);
  assert.match(r1.text, /projeto não encontrado.*Projetos:/);
  const r2 = await call('editar_tarefa', { tarefa_id: 999999, titulo: 'x' });
  assert.ok(r2.isError);
  assert.match(r2.text, /não encontrado/);
  assert.ok((await call('criar_tarefa', { projeto: 'Projeto MCP', titulo: 'x', prioridade: 'urgente' })).isError);
});

test('lousa: desenha, liga setas, edita, apaga', async () => {
  assert.equal(await ok('ver_lousa'), 'Lousa vazia.');
  const r = await ok('desenhar_na_lousa', { elementos: [
    { tipo: 'retangulo', ref: 'a', x: 0, y: 0, largura: 200, altura: 100, texto: 'Ideia', fundo: 'azul' },
    { tipo: 'elipse', ref: 'b', x: 400, y: 0, texto: 'Resultado', cor: 'verde' },
    { tipo: 'seta', de: 'a', para: 'b', texto: 'leva a' },
    { tipo: 'texto', x: 0, y: 200, texto: 'nota solta' },
    { tipo: 'desenho', pontos: [[0, 300], [10, 310], [20, 305]] },
  ] });
  const ids = Object.fromEntries([...r.matchAll(/^ {2}(\S+) (\S+)(?: \(ref (\w+)\))?$/gm)].map((m) => [m[3] || m[2], m[1]]));
  assert.ok(ids.a && ids.b && ids.seta && ids.texto && ids.desenho, r);
  let v = await ok('ver_lousa');
  assert.match(v, /5 elemento\(s\)/); // rótulos aparecem dentro das formas, não à parte
  assert.match(v, new RegExp(`${ids.a} retangulo \\| em \\(0, 0\\) 200×100 \\| "Ideia" \\| fundo #a5d8ff`));
  assert.match(v, new RegExp(`${ids.seta} seta \\| de \\(206, 47\\) até \\(394, 42\\) \\| liga ${ids.a} → ${ids.b} \\| "leva a"`));

  // mover a elipse arrasta a ponta da seta
  await ok('editar_lousa', { alteracoes: [{ id: ids.b, x: 400, y: 300 }, { id: ids.a, texto: 'Ideia nova', cor: '#e03131' }] });
  v = await ok('ver_lousa');
  assert.match(v, new RegExp(`${ids.b} elipse \\| em \\(400, 300\\)`));
  assert.match(v, /"Ideia nova" \| cor #e03131/);
  const [, endY] = new RegExp(`${ids.seta} seta \\| de \\(\\d+, \\d+\\) até \\(\\d+, (\\d+)\\)`).exec(v);
  assert.ok(Number(endY) > 250, v); // a ponta foi junto com a elipse

  const bad = await call('desenhar_na_lousa', { elementos: [{ tipo: 'retangulo', x: 0, y: 0, fundo: 'furta-cor' }] });
  assert.ok(bad.isError);
  assert.match(bad.text, /fundo inválido/);
  assert.ok((await call('editar_lousa', { alteracoes: [{ id: 'nao-existe', x: 1 }] })).isError);

  // apagar a forma solta a seta (ela fica)
  assert.match(await ok('apagar_da_lousa', { ids: [ids.a] }), /2 elemento\(s\) apagado/); // forma + rótulo
  v = await ok('ver_lousa');
  assert.match(v, new RegExp(`${ids.seta} seta .* liga — → ${ids.b}`));
  assert.match(await ok('apagar_da_lousa', { tudo: true }), /apagado/);
  assert.equal(await ok('ver_lousa'), 'Lousa vazia.');
});

test('lousa: fundo da tela e exportação para .excalidraw', async () => {
  assert.match(await ok('fundo_da_lousa', { cor: 'amarelo' }), /#ffec99/);
  assert.match((await call('fundo_da_lousa', { cor: 'furta-cor' })).text, /cor inválido/);
  await ok('desenhar_na_lousa', { elementos: [{ tipo: 'retangulo', x: 0, y: 0, texto: 'oi' }] });
  const file = path.join(dataDir, 'export');
  assert.match(await ok('exportar_lousa', { arquivo: file }), /2 elemento\(s\).*export\.excalidraw/);
  const out = JSON.parse(readFileSync(`${file}.excalidraw`, 'utf8'));
  assert.equal(out.type, 'excalidraw');
  assert.equal(out.appState.viewBackgroundColor, '#ffec99');
  assert.equal(out.elements.length, 2);
  assert.match((await call('exportar_lousa', { arquivo: file })).text, /já existe/);
  await ok('exportar_lousa', { arquivo: file, sobrescrever: true });
  await ok('apagar_da_lousa', { tudo: true });
});

test('token: fica cifrado no banco, sobrevive à troca de senha e pode ser revogado', async () => {
  assert.match(TOKEN, /^kmcp_[\w-]{43}$/);
  const db = new DatabaseSync(path.join(dataDir, 'kanban.db'), { readOnly: true });
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'mcp_token'").get().value;
  db.close();
  assert.match(stored, /^v1\./);
  assert.ok(!stored.includes(TOKEN.slice(5)), 'token não pode estar em claro no banco');

  setUser(); // trocar a senha encerra as sessões do app, não o MCP
  assert.match(await ok('listar_projetos'), /Projeto MCP/);

  const base = `http://127.0.0.1:${PORT}/api/projects`;
  assert.equal((await fetch(base, { headers: { Authorization: `Bearer ${TOKEN}x` } })).status, 401);
  assert.equal((await fetch(base, { headers: { Authorization: 'Bearer kmcp_' } })).status, 401);

  const novo = tokenScript(); // trocar o token invalida o anterior
  const antigo = await call('listar_projetos');
  assert.ok(antigo.isError);
  assert.match(antigo.text, /token do MCP recusado/);
  startMcp(novo);
  assert.match(await ok('listar_projetos'), /Projeto MCP/);

  tokenScript('--revogar');
  assert.ok((await call('listar_projetos')).isError);
});

test('conversão de texto <-> Tiptap', () => {
  const doc = JSON.parse(textToRich('## Título\n\nlinha 1\nlinha 2\n\n1. um\n2. dois'));
  assert.deepEqual(doc.content.map((n) => n.type), ['heading', 'paragraph', 'orderedList']);
  assert.equal(richToText(JSON.stringify(doc)), '## Título\n\nlinha 1\nlinha 2\n\n1. um\n2. dois');
  assert.equal(textToRich('   '), '');
  assert.equal(richToText('texto antigo'), 'texto antigo');
});
