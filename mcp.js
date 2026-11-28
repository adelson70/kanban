#!/usr/bin/env node
// Servidor MCP do kanban (stdio, JSON-RPC 2.0, sem dependências).
// Fala com a API HTTP do kanban, então usa a mesma validação do app.
// Configuração: variáveis de ambiente ou o arquivo .env ao lado deste arquivo (o ambiente tem prioridade):
//   KANBAN_URL   (ex.: http://localhost:8090)
//   KANBAN_TOKEN (gerado no servidor com: docker exec kanban node scripts/token-mcp.js)
import readline from 'node:readline';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ENV_FILE = fileURLToPath(new URL('.env', import.meta.url));
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const BASE = `${(process.env.KANBAN_URL || 'http://localhost:8090').replace(/\/+$/, '')}/api`;
const AUTHOR = process.env.KANBAN_AUTHOR || 'Claude';
const PRIORITIES = ['', 'baixa', 'media', 'alta', 'critica'];

// ---------- Cliente da API (token próprio do MCP, guardado cifrado no banco do servidor)
async function api(method, url, body) {
  const token = process.env.KANBAN_TOKEN;
  if (!token) throw new Error('KANBAN_TOKEN não definido: gere no servidor com scripts/token-mcp.js e grave no .env do MCP');
  const res = await fetch(BASE + url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) throw new Error('token do MCP recusado pelo kanban (revogado, trocado ou KANBAN_ENC_KEY do servidor mudou)');
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

// ---------- Texto rico (JSON do Tiptap) <-> texto simples
function inline(nodes = []) {
  return nodes.map((n) => {
    if (n.type === 'hardBreak') return '\n';
    if (n.type !== 'text') return '';
    const link = n.marks?.find((m) => m.type === 'link');
    return link && link.attrs.href !== n.text ? `${n.text} (${link.attrs.href})` : n.text;
  }).join('');
}
function block(n) {
  switch (n.type) {
    case 'paragraph': return inline(n.content);
    case 'heading': return `${'#'.repeat(n.attrs?.level || 2)} ${inline(n.content)}`;
    case 'bulletList': return (n.content || []).map((li) => `- ${blocks(li.content).replace(/\n/g, '\n  ')}`).join('\n');
    case 'orderedList': return (n.content || []).map((li, i) => `${(n.attrs?.start || 1) + i}. ${blocks(li.content).replace(/\n/g, '\n   ')}`).join('\n');
    case 'blockquote': return blocks(n.content).split('\n').map((l) => `> ${l}`).join('\n');
    case 'codeBlock': return `\`\`\`${n.attrs?.language || ''}\n${inline(n.content)}\n\`\`\``;
    case 'horizontalRule': return '---';
    default: return inline(n.content);
  }
}
const blocks = (list = []) => list.map(block).join('\n\n');
export function richToText(stored) {
  if (!stored) return '';
  if (stored.startsWith('{')) {
    try { const doc = JSON.parse(stored); if (doc.type === 'doc') return blocks(doc.content).trim(); } catch { /* texto puro */ }
  }
  return stored;
}

// Converte texto simples em documento do Tiptap: parágrafos (linha em branco), listas com "- " ou "1. " e títulos "## "
const txt = (s) => (s ? [{ type: 'text', text: s }] : undefined);
function paragraph(lines) {
  const content = [];
  lines.forEach((l, i) => { if (i) content.push({ type: 'hardBreak' }); if (l) content.push({ type: 'text', text: l }); });
  return content.length ? { type: 'paragraph', content } : { type: 'paragraph' };
}
export function textToRich(text) {
  const s = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!s) return '';
  const content = s.split(/\n\s*\n/).map((chunk) => {
    const lines = chunk.split('\n').map((l) => l.trimEnd());
    const heading = /^(#{2,3})\s+(.+)$/.exec(lines[0]);
    if (lines.length === 1 && heading) return { type: 'heading', attrs: { level: heading[1].length }, content: txt(heading[2]) };
    if (lines.every((l) => /^[-*]\s+/.test(l))) {
      return { type: 'bulletList', content: lines.map((l) => ({ type: 'listItem', content: [paragraph([l.replace(/^[-*]\s+/, '')])] })) };
    }
    if (lines.every((l) => /^\d+[.)]\s+/.test(l))) {
      return { type: 'orderedList', content: lines.map((l) => ({ type: 'listItem', content: [paragraph([l.replace(/^\d+[.)]\s+/, '')])] })) };
    }
    return paragraph(lines);
  });
  return JSON.stringify({ type: 'doc', content });
}

// ---------- Ajudantes de domínio
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const asId = (v) => (typeof v === 'number' || /^\d+$/.test(String(v).trim()) ? Number(v) : null);

async function findProject(ref) {
  const projects = await api('GET', '/projects');
  const id = asId(ref);
  const partial = projects.filter((x) => norm(x.name).includes(norm(ref)));
  const p = id ? projects.find((x) => x.id === id)
    : projects.find((x) => norm(x.name) === norm(ref)) || (partial.length === 1 ? partial[0] : null);
  if (!p) throw new Error(`projeto não encontrado: "${ref}". Projetos: ${projects.map((x) => `#${x.id} ${x.name}`).join(', ')}`);
  return p;
}
const getBoard = (projectId) => api('GET', `/projects/${projectId}/board`);

function findColumn(board, ref) {
  const id = asId(ref);
  const col = id ? board.columns.find((c) => c.id === id) : board.columns.find((c) => norm(c.title) === norm(ref));
  if (!col) throw new Error(`coluna não encontrada: "${ref}". Colunas de ${board.project.name}: ${board.columns.map((c) => `#${c.id} ${c.title}`).join(', ')}`);
  return col;
}

// Descobre em qual projeto/coluna a tarefa está (a API do card só traz o column_id)
async function locateCard(cardId) {
  const card = await api('GET', `/cards/${cardId}`);
  for (const p of await api('GET', '/projects')) {
    const board = await getBoard(p.id);
    const column = board.columns.find((c) => c.id === card.column_id);
    if (column) return { card, board, column };
  }
  throw new Error(`coluna da tarefa #${cardId} não encontrada`);
}

function priority(v) {
  if (v === undefined) return undefined;
  const p = norm(v) === 'nenhuma' ? '' : norm(v);
  if (!PRIORITIES.includes(p)) throw new Error(`prioridade inválida: use ${PRIORITIES.filter(Boolean).join(', ')} ou nenhuma`);
  return p;
}

function cardLine(c) {
  const info = [];
  if (c.priority) info.push(`prioridade ${c.priority}`);
  if (c.due_date) info.push(`prazo ${c.due_date}`);
  if (c.subtasks.length) info.push(`subtarefas ${c.subtasks.filter((s) => s.done).length}/${c.subtasks.length}`);
  if (c.comment_count) info.push(`${c.comment_count} comentário(s)`);
  return `  #${c.id} ${c.title}${info.length ? ` (${info.join(', ')})` : ''}`;
}
function boardText(board, onlyIds) {
  const out = [`Projeto #${board.project.id} ${board.project.name}`];
  for (const col of board.columns) {
    const cards = onlyIds ? col.cards.filter((c) => onlyIds.has(c.id)) : col.cards;
    if (onlyIds && !cards.length) continue;
    out.push(`\nColuna #${col.id} ${col.title} (${cards.length})`);
    out.push(...(cards.length ? cards.map(cardLine) : ['  (vazia)']));
  }
  return out.join('\n');
}
async function cardText(cardId) {
  const { card, board, column } = await locateCard(cardId);
  const comments = await api('GET', `/cards/${cardId}/comments`);
  const out = [
    `Tarefa #${card.id}: ${card.title}`,
    `Projeto: #${board.project.id} ${board.project.name} | Coluna: #${column.id} ${column.title}`,
    `Prioridade: ${card.priority || 'nenhuma'} | Prazo: ${card.due_date || 'sem prazo'} | Criada: ${card.created_at} | Atualizada: ${card.updated_at}`,
    '', 'Descrição:', richToText(card.description) || '(sem descrição)',
    '', `Subtarefas (${card.subtasks.filter((s) => s.done).length}/${card.subtasks.length}):`,
    ...(card.subtasks.length ? card.subtasks.map((s) => `  [${s.done ? 'x' : ' '}] #${s.id} ${s.title}`) : ['  (nenhuma)']),
    '', `Comentários (${comments.length}, mais recentes primeiro):`,
    ...(comments.length ? comments.map((c) => `  #${c.id} ${c.author} em ${c.created_at}:\n    ${richToText(c.body).replace(/\n/g, '\n    ')}`) : ['  (nenhum)']),
  ];
  return out.join('\n');
}

// ---------- Ferramentas
const S = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const projeto = { type: ['string', 'integer'], description: 'Id ou nome do projeto' };
const tarefaId = { type: 'integer', description: 'Id da tarefa (card)' };
const descricao = { type: 'string', description: 'Texto simples. Linha em branco separa parágrafos; linhas com "- " viram lista; "## " vira título.' };
const prioridade = { type: 'string', enum: ['nenhuma', 'baixa', 'media', 'alta', 'critica'] };
const prazo = { type: 'string', description: 'Data AAAA-MM-DD, ou "" para remover' };

const tools = {
  listar_projetos: {
    description: 'Lista os projetos do kanban (id e nome).',
    inputSchema: S({}),
    run: async () => (await api('GET', '/projects')).map((p) => `#${p.id} ${p.name}`).join('\n') || '(nenhum projeto)',
  },
  ver_quadro: {
    description: 'Mostra o quadro de um projeto: colunas e tarefas com prioridade, prazo, progresso das subtarefas e nº de comentários.',
    inputSchema: S({ projeto }, ['projeto']),
    run: async ({ projeto: ref }) => boardText(await getBoard((await findProject(ref)).id)),
  },
  buscar_tarefas: {
    description: 'Busca tarefas de um projeto pelo título, descrição ou subtarefas.',
    inputSchema: S({ projeto, texto: { type: 'string' } }, ['projeto', 'texto']),
    run: async ({ projeto: ref, texto }) => {
      const p = await findProject(ref);
      const { ids } = await api('GET', `/projects/${p.id}/search?q=${encodeURIComponent(texto)}`);
      if (!ids.length) return `Nenhuma tarefa com "${texto}" em ${p.name}.`;
      return boardText(await getBoard(p.id), new Set(ids));
    },
  },
  ver_tarefa: {
    description: 'Detalhes de uma tarefa: projeto, coluna, descrição, subtarefas (com ids) e comentários.',
    inputSchema: S({ tarefa_id: tarefaId }, ['tarefa_id']),
    run: ({ tarefa_id }) => cardText(tarefa_id),
  },
  criar_projeto: {
    description: 'Cria um projeto (já vem com as colunas A fazer, Em andamento, Em revisão e Concluído).',
    inputSchema: S({ nome: { type: 'string' } }, ['nome']),
    run: async ({ nome }) => boardText(await getBoard((await api('POST', '/projects', { name: nome })).id)),
  },
  renomear_projeto: {
    description: 'Renomeia um projeto.',
    inputSchema: S({ projeto, nome: { type: 'string' } }, ['projeto', 'nome']),
    run: async ({ projeto: ref, nome }) => {
      const p = await api('PATCH', `/projects/${(await findProject(ref)).id}`, { name: nome });
      return `Projeto #${p.id} renomeado para "${p.name}".`;
    },
  },
  criar_coluna: {
    description: 'Cria uma coluna no fim do quadro de um projeto.',
    inputSchema: S({ projeto, titulo: { type: 'string' } }, ['projeto', 'titulo']),
    run: async ({ projeto: ref, titulo }) => {
      const c = await api('POST', '/columns', { project_id: (await findProject(ref)).id, title: titulo });
      return `Coluna #${c.id} "${c.title}" criada.`;
    },
  },
  renomear_coluna: {
    description: 'Renomeia uma coluna.',
    inputSchema: S({ coluna_id: { type: 'integer' }, titulo: { type: 'string' } }, ['coluna_id', 'titulo']),
    run: async ({ coluna_id, titulo }) => {
      const c = await api('PATCH', `/columns/${coluna_id}`, { title: titulo });
      return `Coluna #${c.id} renomeada para "${c.title}".`;
    },
  },
  criar_tarefa: {
    description: 'Cria uma tarefa (card) num projeto, no fim da coluna escolhida (padrão: a primeira coluna). Aceita descrição, prioridade, prazo e subtarefas.',
    inputSchema: S({
      projeto, titulo: { type: 'string' },
      coluna: { type: ['string', 'integer'], description: 'Id ou nome da coluna (padrão: primeira coluna)' },
      descricao, prioridade, prazo,
      subtarefas: { type: 'array', items: { type: 'string' } },
    }, ['projeto', 'titulo']),
    run: async ({ projeto: ref, titulo, coluna, descricao: desc, prioridade: prio, prazo: due, subtarefas = [] }) => {
      const board = await getBoard((await findProject(ref)).id);
      const col = coluna !== undefined ? findColumn(board, coluna) : board.columns[0];
      if (!col) throw new Error('o projeto não tem colunas');
      const patch = {
        ...(desc !== undefined && { description: textToRich(desc) }),
        ...(prio !== undefined && { priority: priority(prio) }),
        ...(due !== undefined && { due_date: due }),
      };
      // valida antes de criar, para não deixar tarefa pela metade
      if (due !== undefined && due !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('prazo deve ser AAAA-MM-DD');
      const card = await api('POST', '/cards', { column_id: col.id, title: titulo });
      if (Object.keys(patch).length) await api('PATCH', `/cards/${card.id}`, patch);
      for (const s of subtarefas) await api('POST', `/cards/${card.id}/subtasks`, { title: s });
      return `Tarefa criada.\n\n${await cardText(card.id)}`;
    },
  },
  editar_tarefa: {
    description: 'Edita título, descrição, prioridade e/ou prazo de uma tarefa. Só os campos enviados mudam; a descrição enviada substitui a anterior inteira.',
    inputSchema: S({ tarefa_id: tarefaId, titulo: { type: 'string' }, descricao, prioridade, prazo }, ['tarefa_id']),
    run: async ({ tarefa_id, titulo, descricao: desc, prioridade: prio, prazo: due }) => {
      const patch = {
        ...(titulo !== undefined && { title: titulo }),
        ...(desc !== undefined && { description: textToRich(desc) }),
        ...(prio !== undefined && { priority: priority(prio) }),
        ...(due !== undefined && { due_date: due }),
      };
      if (!Object.keys(patch).length) throw new Error('informe ao menos um campo para editar');
      await api('PATCH', `/cards/${tarefa_id}`, patch);
      return `Tarefa atualizada.\n\n${await cardText(tarefa_id)}`;
    },
  },
  mover_tarefa: {
    description: 'Move uma tarefa para outra coluna do mesmo projeto (ex.: "Em andamento", "Concluído") ou muda a posição dela.',
    inputSchema: S({
      tarefa_id: tarefaId,
      coluna: { type: ['string', 'integer'], description: 'Id ou nome da coluna de destino' },
      posicao: { type: 'integer', minimum: 0, description: '0 = topo; omitido = fim da coluna' },
    }, ['tarefa_id', 'coluna']),
    run: async ({ tarefa_id, coluna, posicao }) => {
      const { board } = await locateCard(tarefa_id);
      const col = findColumn(board, coluna);
      const ids = col.cards.map((c) => c.id).filter((id) => id !== tarefa_id);
      ids.splice(posicao === undefined ? ids.length : Math.min(posicao, ids.length), 0, tarefa_id);
      await api('PUT', `/columns/${col.id}/cards`, { ids });
      return `Tarefa #${tarefa_id} agora em "${col.title}" (posição ${ids.indexOf(tarefa_id) + 1} de ${ids.length}).`;
    },
  },
  adicionar_subtarefa: {
    description: 'Adiciona uma subtarefa (item de checklist) a uma tarefa.',
    inputSchema: S({ tarefa_id: tarefaId, titulo: { type: 'string' } }, ['tarefa_id', 'titulo']),
    run: async ({ tarefa_id, titulo }) => {
      const card = await api('POST', `/cards/${tarefa_id}/subtasks`, { title: titulo });
      const s = card.subtasks[card.subtasks.length - 1];
      return `Subtarefa #${s.id} "${s.title}" adicionada à tarefa #${card.id}.`;
    },
  },
  editar_subtarefa: {
    description: 'Renomeia uma subtarefa e/ou marca como concluída ou pendente.',
    inputSchema: S({ subtarefa_id: { type: 'integer' }, titulo: { type: 'string' }, concluida: { type: 'boolean' } }, ['subtarefa_id']),
    run: async ({ subtarefa_id, titulo, concluida }) => {
      if (titulo === undefined && concluida === undefined) throw new Error('informe titulo e/ou concluida');
      const card = await api('PATCH', `/subtasks/${subtarefa_id}`, { ...(titulo !== undefined && { title: titulo }), ...(concluida !== undefined && { done: concluida }) });
      const s = card.subtasks.find((x) => x.id === subtarefa_id);
      return `Subtarefa #${s.id} "${s.title}" ${s.done ? 'concluída' : 'pendente'} (tarefa #${card.id}).`;
    },
  },
  comentar: {
    description: 'Escreve um comentário numa tarefa.',
    inputSchema: S({ tarefa_id: tarefaId, texto: descricao, autor: { type: 'string', description: `Padrão: ${AUTHOR}` } }, ['tarefa_id', 'texto']),
    run: async ({ tarefa_id, texto, autor }) => {
      const c = await api('POST', `/cards/${tarefa_id}/comments`, { body: textToRich(texto), author: autor || AUTHOR });
      return `Comentário #${c.id} adicionado à tarefa #${tarefa_id}.`;
    },
  },
};

// ---------- Protocolo MCP (stdio: uma mensagem JSON por linha)
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const send = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notificações (ex.: notifications/initialized)
  try {
    if (method === 'initialize') {
      const v = VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return send({ id, result: {
        protocolVersion: v,
        capabilities: { tools: {} },
        serverInfo: { name: 'kanban', version: '1.0.0' },
        instructions: 'Kanban pessoal do usuário: projetos > colunas (A fazer, Em andamento, Em revisão, Concluído) > tarefas (cards) com subtarefas e comentários. Use listar_projetos e ver_quadro para achar ids.',
      } });
    }
    if (method === 'ping') return send({ id, result: {} });
    if (method === 'tools/list') {
      return send({ id, result: { tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) } });
    }
    if (method === 'tools/call') {
      const tool = tools[params?.name];
      if (!tool) return send({ id, error: { code: -32602, message: `ferramenta desconhecida: ${params?.name}` } });
      try {
        const text = await tool.run(params.arguments || {});
        return send({ id, result: { content: [{ type: 'text', text }] } });
      } catch (e) {
        return send({ id, result: { content: [{ type: 'text', text: `Erro: ${e.message}` }], isError: true } });
      }
    }
    send({ id, error: { code: -32601, message: `método não suportado: ${method}` } });
  } catch (e) {
    send({ id, error: { code: -32603, message: e.message } });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return send({ id: null, error: { code: -32700, message: 'JSON inválido' } }); }
    handle(msg);
  });
}
