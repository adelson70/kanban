// Teste de estresse da API (sem dependências). NÃO rodar contra produção: cria muitos dados.
// Uso: STRESS_URL=http://127.0.0.1:8091 STRESS_USER=admin STRESS_PASS_FILE=/caminho node test/stress.mjs
import { readFileSync } from 'node:fs';

const URL_BASE = (process.env.STRESS_URL || 'http://127.0.0.1:8091') + '/api';
const USER = process.env.STRESS_USER || 'admin';
const PASS = readFileSync(process.env.STRESS_PASS_FILE, 'utf8').trim();
const VOLUMES = (process.env.STRESS_VOLUMES || '1000,5000,10000,20000').split(',').map(Number);
const CONC = (process.env.STRESS_CONC || '1,10,50,100,200,500').split(',').map(Number);
const SECONDS = Number(process.env.STRESS_SECONDS || 8);

let token;
async function call(method, path, body) {
  const res = await fetch(URL_BASE + path, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 100)}`);
  return { data: text ? JSON.parse(text) : null, bytes: text.length };
}
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
const ms = (v) => `${v.toFixed(1)} ms`;
async function pool(n, total, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < total) { const k = i++; await fn(k); } }));
}

const login = await fetch(URL_BASE + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: USER, password: PASS }) });
token = (await login.json()).access_token;
if (!token) throw new Error('login falhou');
console.log(`Alvo: ${URL_BASE}\n`);

// ---------- 1. Volume: tarefas por projeto
console.log('## 1. Volume (tarefas por projeto): criação e leitura do quadro');
console.log('| tarefas | criação (tarefas/s) | GET quadro p50 | p95 | tamanho da resposta |');
console.log('|---|---|---|---|---|');
const volumeProjects = {};
for (const n of VOLUMES) {
  const { data: p } = await call('POST', '/projects', { name: `Estresse ${n}` });
  volumeProjects[n] = p.id;
  const { data: b } = await call('GET', `/projects/${p.id}/board`);
  const cols = b.columns.map((c) => c.id);
  const t0 = performance.now();
  await pool(50, n, async (k) => {
    const { data: card } = await call('POST', '/cards', { column_id: cols[k % cols.length], title: `Tarefa de estresse ${k} com um título de tamanho médio` });
    if (k % 5 === 0) {
      await call('PATCH', `/cards/${card.id}`, { description: 'Descrição de exemplo '.repeat(10), priority: ['alta', 'media', 'baixa'][k % 3], due_date: '2026-12-15' });
      await call('POST', `/cards/${card.id}/subtasks`, { title: 'Subtarefa A' });
      await call('POST', `/cards/${card.id}/subtasks`, { title: 'Subtarefa B' });
    }
  });
  const rate = n / ((performance.now() - t0) / 1000);
  const times = [];
  let bytes = 0;
  for (let i = 0; i < 10; i++) { const s = performance.now(); bytes = (await call('GET', `/projects/${p.id}/board`)).bytes; times.push(performance.now() - s); }
  console.log(`| ${n.toLocaleString('pt-BR')} | ${rate.toFixed(0)} | ${ms(pct(times, 50))} | ${ms(pct(times, 95))} | ${(bytes / 1024 / 1024).toFixed(2)} MB |`);
}

// ---------- 2. Concorrência: projeto típico (200 tarefas), 80% leitura / 20% escrita
console.log('\n## 2. Concorrência (projeto com 200 tarefas; 80% leitura do quadro, 20% escrita)');
const { data: tp } = await call('POST', '/projects', { name: 'Estresse concorrência' });
const { data: tb } = await call('GET', `/projects/${tp.id}/board`);
const tcols = tb.columns.map((c) => c.id);
const ids = [];
await pool(20, 200, async (k) => { ids.push((await call('POST', '/cards', { column_id: tcols[k % 4], title: `Tarefa ${k}` })).data.id); });
console.log('| clientes simultâneos | req/s | p50 | p95 | p99 | erros |');
console.log('|---|---|---|---|---|---|');
for (const c of CONC) {
  const lat = [];
  let errors = 0;
  let done = 0;
  const until = performance.now() + SECONDS * 1000;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: c }, async (_, w) => {
    let k = w;
    while (performance.now() < until) {
      const s = performance.now();
      try {
        const r = k % 10;
        if (r < 8) await call('GET', `/projects/${tp.id}/board`);
        else if (r === 8) await call('PATCH', `/cards/${ids[k % ids.length]}`, { priority: ['alta', 'media', 'baixa', ''][k % 4] });
        else await call('PUT', `/columns/${tcols[k % 4]}/cards`, { ids: ids.filter((_, i) => i % 4 === k % 4) });
        lat.push(performance.now() - s);
      } catch { errors++; }
      done++;
      k += c;
    }
  }));
  const secs = (performance.now() - t0) / 1000;
  console.log(`| ${c} | ${(done / secs).toFixed(0)} | ${ms(pct(lat, 50))} | ${ms(pct(lat, 95))} | ${ms(pct(lat, 99))} | ${errors} |`);
}
console.log(`\nprojetos de volume: ${JSON.stringify(volumeProjects)}`);
