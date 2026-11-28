// Gera o MAP.md: rotas HTTP (com quem chama cada uma), eventos de tempo real, ferramentas do MCP,
// tabelas do banco e os módulos com o que cada um exporta. Tudo lido do código, sem nada escrito à mão.
//   node scripts/mapa.js          grava o MAP.md (npm run map)
//   node scripts/mapa.js --check  só confere se o MAP.md está em dia (sai com 1 se não estiver)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = 'MAP.md';
const SOURCES = ['server.js', 'mcp.js', 'server', 'public', 'scripts', 'src', 'test'];
const IGNORE = ['public/vendor/'];

function listFiles(root) {
  const files = [];
  for (const entry of SOURCES) {
    const abs = path.join(root, entry);
    if (!existsSync(abs)) continue;
    const rels = entry.endsWith('.js') ? [entry]
      : readdirSync(abs, { recursive: true }).map((f) => path.posix.join(entry, f.split(path.sep).join('/')));
    for (const rel of rels) {
      if (/\.m?js$/.test(rel) && !IGNORE.some((p) => rel.startsWith(p))) files.push(rel);
    }
  }
  return files.sort();
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const loc = (file, line) => `${file}:${line}`;
// caminho com ${...} ou :param vira um padrão comparável; a query string não conta
const normCall = (p) => p.split('?')[0].replace(/\$\{[^}]*\}/g, ':x');
const routeRe = (p) => new RegExp(`^${p.replace(/:[^/]+/g, '[^/]+')}$`);

// comentário do topo do arquivo (todas as linhas seguidas de //)
function header(text) {
  const lines = text.split('\n');
  const out = [];
  // para nas linhas indentadas (exemplos de uso)
  for (let i = lines[0].startsWith('#!') ? 1 : 0; lines[i]?.startsWith('//') && !/^\/\/\s{2,}/.test(lines[i]); i++) out.push(lines[i].replace(/^\/\/\s*/, ''));
  return out.join(' ').replace(/\.$/, '');
}

function exportsOf(text) {
  const out = [];
  const re = /^export\s+(?:default\s+)?(?:async\s+)?(function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm;
  for (const m of text.matchAll(re)) {
    out.push(`${m[2]}${m[1].startsWith('function') ? '()' : ''}:${lineOf(text, m.index)}`);
  }
  for (const m of text.matchAll(/^export\s*\{([^}]+)\}/gm)) {
    for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean)) {
      out.push(`${name}:${lineOf(text, m.index)}`);
    }
  }
  return out;
}

function stringConsts(text) {
  const consts = {};
  for (const m of text.matchAll(/(?:export\s+)?const\s+([A-Z_][A-Z0-9_]*)\s*=\s*'([^']*)'/g)) consts[m[1]] = m[2];
  return consts;
}

function resolvePath(expr, consts) {
  expr = expr.trim();
  const lit = expr.match(/^(['"`])(.*)\1$/);
  if (lit) return lit[2].replace(/\$\{([A-Z_][A-Z0-9_]*)\}/g, (s, name) => consts[name] ?? s);
  return consts[expr] ?? null;
}

function mcpTools(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^const tools = \{/.test(l));
  if (start < 0) return [];
  const tools = [];
  for (let i = start + 1; i < lines.length && !/^\};/.test(lines[i]); i++) {
    const m = lines[i].match(/^ {2}([a-z_]+): \{/);
    if (!m) continue;
    const desc = lines.slice(i + 1, i + 4).join(' ').match(/description:\s*'([^']*)'/)?.[1] || '';
    tools.push({ name: m[1], line: i + 1, desc: desc.split(/(?<=\.)\s+(?=[A-Z])/)[0].replace(/\.$/, '') });
  }
  for (let t = 0; t < tools.length; t++) tools[t].end = tools[t + 1]?.line ?? start + lines.slice(start).findIndex((l) => /^\};/.test(l)) + 1;
  for (const t of tools) t.body = lines.slice(t.line - 1, t.end - 1).join('\n');
  return tools;
}

// funções de topo do mcp.js (ajudantes que as ferramentas usam), com o trecho de cada uma
function mcpHelpers(text) {
  const all = text.split('\n');
  const stop = all.findIndex((l) => /^const tools = \{/.test(l));
  const lines = stop < 0 ? all : all.slice(0, stop); // ajudantes ficam antes das ferramentas
  const decls = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(?:async\s+)?function\s+(\w+)|^const\s+(\w+)\s*=\s*(?:async\s*)?\(/);
    if (m) decls.push({ name: m[1] || m[2], line: i + 1 });
  });
  decls.forEach((d, i) => { d.end = decls[i + 1]?.line ?? lines.length + 1; d.body = lines.slice(d.line - 1, d.end - 1).join('\n'); });
  return decls;
}

export function buildMap(root = ROOT) {
  const files = listFiles(root);
  const src = Object.fromEntries(files.map((f) => [f, readFileSync(path.join(root, f), 'utf8')]));
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

  // Rotas
  const routes = [];
  for (const f of files.filter((f) => f === 'server.js' || f.startsWith('server/'))) {
    const consts = stringConsts(src[f]);
    for (const m of src[f].matchAll(/\bapp\.(get|post|put|patch|delete)\(\s*([^,)]+)[,)]/g)) {
      const p = resolvePath(m[2], consts);
      if (p?.startsWith('/')) routes.push({ method: m[1].toUpperCase(), path: p, at: loc(f, lineOf(src[f], m.index)), callers: [] });
    }
  }

  // Quem chama cada rota: a interface (api() de session.js) e o MCP (api() próprio, com BASE já em /api).
  // No MCP, a chamada conta para a ferramenta que a faz direto ou por um ajudante (findProject, getBoard...).
  const tools = src['mcp.js'] ? mcpTools(src['mcp.js']) : [];
  const helpers = src['mcp.js'] ? mcpHelpers(src['mcp.js']) : [];
  const toolRoutes = new Map(tools.map((t) => [t.name, new Set()]));
  const helperRoutes = new Map(helpers.map((h) => [h.name, new Set()]));
  const orphans = [];
  for (const f of files.filter((f) => f.startsWith('public/') || f === 'mcp.js')) {
    for (const m of src[f].matchAll(/\bapi\(\s*'([A-Z]+)',\s*(['`])(.*?)\2/g)) {
      const line = lineOf(src[f], m.index);
      const url = normCall((f === 'mcp.js' ? '/api' : '') + m[3]);
      const route = routes.find((r) => r.method === m[1] && routeRe(r.path).test(url));
      if (!route) { orphans.push(`${m[1]} ${m[3]} (${loc(f, line)})`); continue; }
      if (f !== 'mcp.js') { route.callers.push(loc(f, line)); continue; }
      const tool = tools.find((t) => line >= t.line && line < t.end);
      const helper = !tool && helpers.findLast((h) => line >= h.line && line < h.end);
      if (tool) toolRoutes.get(tool.name).add(route);
      else if (helper) helperRoutes.get(helper.name).add(route);
    }
  }
  const calls = (body, name) => new RegExp(`\\b${name}\\(`).test(body);
  for (let changed = true; changed;) { // ajudantes que chamam outros ajudantes
    changed = false;
    for (const h of helpers) {
      for (const o of helpers) {
        if (o === h || !calls(h.body.replace(/^.*\n?/, ''), o.name)) continue;
        for (const r of helperRoutes.get(o.name)) if (!helperRoutes.get(h.name).has(r)) { helperRoutes.get(h.name).add(r); changed = true; }
      }
    }
  }
  for (const t of tools) {
    for (const h of helpers) if (calls(t.body, h.name)) for (const r of helperRoutes.get(h.name)) toolRoutes.get(t.name).add(r);
    for (const r of toolRoutes.get(t.name)) r.callers.push(`mcp:${t.name}`);
  }

  // Eventos de tempo real: emitidos no servidor, tratados na interface
  const events = new Map();
  for (const f of files.filter((f) => f.startsWith('server/'))) {
    for (const m of src[f].matchAll(/live\.emit\(\s*\w+,\s*'([\w.]+)'/g)) {
      if (!events.has(m[1])) events.set(m[1], { emit: [], handle: [] });
      events.get(m[1]).emit.push(loc(f, lineOf(src[f], m.index)));
    }
  }
  for (const [name, ev] of events) {
    for (const f of files.filter((f) => f.startsWith('public/'))) {
      src[f].split('\n').forEach((l, i) => { if (l.includes(`'${name}'`)) ev.handle.push(loc(f, i + 1)); });
    }
  }

  // Tabelas
  const tables = [];
  for (const f of files.filter((f) => f.startsWith('server/'))) {
    for (const m of src[f].matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+(\w+)/g)) tables.push([m[1], loc(f, lineOf(src[f], m.index))]);
  }

  const cell = (list) => (list.length ? list.join(', ') : '—');
  const out = [
    '# Mapa do código',
    '',
    '> Gerado por `npm run map` (`scripts/mapa.js`) a partir do código. Não edite à mão.',
    '> `npm test` falha se este arquivo estiver desatualizado. Formato `arquivo:linha`.',
    '',
    '## Comandos (package.json)',
    '',
    ...Object.entries(pkg.scripts).map(([k, v]) => `- \`npm run ${k}\` → \`${v}\``),
    '',
    '## Rotas HTTP',
    '',
    'Chamada por: arquivo da interface que chama `api()` ou ferramenta do MCP (`mcp:nome`). Fora a autenticação e o health, tudo passa por `auth.requireAuth` (`server.js`).',
    '',
    '| Método | Rota | Definida em | Chamada por |',
    '| --- | --- | --- | --- |',
    ...routes.map((r) => `| ${r.method} | \`${r.path}\` | ${r.at} | ${cell(r.callers)} |`),
    '',
  ];
  if (orphans.length) out.push('Chamadas `api()` sem rota correspondente:', '', ...orphans.map((o) => `- ${o}`), '');
  out.push(
    '## Eventos de tempo real (SSE, `GET /api/events`)',
    '',
    '| Evento | Emitido em | Citado na interface |',
    '| --- | --- | --- |',
    ...[...events].map(([name, ev]) => `| \`${name}\` | ${cell(ev.emit)} | ${cell(ev.handle)} |`),
    '',
    '## Ferramentas do MCP (`mcp.js`)',
    '',
    '| Ferramenta | Definida em | Rotas usadas (direto ou por ajudante) | Descrição |',
    '| --- | --- | --- | --- |',
    ...tools.map((t) => {
      const used = routes.filter((r) => toolRoutes.get(t.name).has(r)).map((r) => `${r.method} \`${r.path}\``);
      return `| \`${t.name}\` | mcp.js:${t.line} | ${cell(used)} | ${t.desc.replace(/\|/g, '\\|')} |`;
    }),
    '',
    '## Tabelas',
    '',
    ...tables.map(([t, at]) => `- \`${t}\` (${at})`),
    '',
    '## Módulos e exports',
    '',
  );
  const dirOf = (f) => (f.includes('/') ? path.posix.dirname(f) : '.');
  const byDir = [...files].sort((a, b) => dirOf(a).localeCompare(dirOf(b)) || a.localeCompare(b));
  let dir = null;
  for (const f of byDir) {
    const d = dirOf(f);
    if (d !== dir) { out.push(...(dir === null ? [] : ['']), `### ${d === '.' ? 'raiz' : `${d}/`}`, ''); dir = d; }
    const exp = exportsOf(src[f]);
    const lines = src[f].split('\n').length - (src[f].endsWith('\n') ? 1 : 0);
    out.push(`- **${f}** (${lines} linhas) — ${header(src[f]) || 'sem cabeçalho'}`);
    if (exp.length) out.push(`  - ${exp.map((e) => `\`${e}\``).join(', ')}`);
  }
  out.push('');
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const map = buildMap();
  const file = path.join(ROOT, OUT);
  if (process.argv.includes('--check')) {
    const ok = existsSync(file) && readFileSync(file, 'utf8') === map;
    console.log(ok ? `${OUT} em dia` : `${OUT} desatualizado: rode npm run map`);
    process.exit(ok ? 0 : 1);
  }
  writeFileSync(file, map);
  console.log(`${OUT} gerado`);
}
