// Testes do módulo de rascunhos (public/drafts.js) com um localStorage simulado
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  get length() { return store.size; },
  key: (i) => [...store.keys()][i] ?? null,
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const { getDraft, setDraft, clearDraft, purgeDrafts, draftSaver } = await import('../public/drafts.js');
beforeEach(() => store.clear());

test('salva, lê e apaga rascunho', () => {
  setDraft('desc:1', '{"type":"doc"}');
  assert.equal(getDraft('desc:1').v, '{"type":"doc"}');
  clearDraft('desc:1');
  assert.equal(getDraft('desc:1'), null);
});

test('debounce grava só uma vez depois de parar de digitar', async () => {
  let writes = 0;
  const orig = localStorage.setItem;
  localStorage.setItem = (k, v) => { writes++; orig(k, v); };
  const saver = draftSaver('comment:2', 50);
  for (let i = 0; i < 20; i++) saver.save(`texto ${i}`);
  assert.equal(writes, 0);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(writes, 1);
  assert.equal(getDraft('comment:2').v, 'texto 19');
  localStorage.setItem = orig;
});

test('flush grava na hora e cancel descarta pendente', () => {
  const s1 = draftSaver('a', 1000);
  s1.save('x');
  s1.flush();
  assert.equal(getDraft('a').v, 'x');
  const s2 = draftSaver('b', 1000);
  s2.save('y');
  s2.cancel();
  s2.flush();
  assert.equal(getDraft('b'), null);
});

test('vencidos são apagados; sair apaga todos; outras chaves ficam', () => {
  localStorage.setItem('kanban.draft.v1.velho', JSON.stringify({ v: 'x', t: Date.now() - 31 * 864e5 }));
  setDraft('novo', 'y');
  localStorage.setItem('kanban.project', '3');
  purgeDrafts();
  assert.equal(getDraft('velho'), null);
  assert.equal(getDraft('novo').v, 'y');
  purgeDrafts({ all: true });
  assert.equal(getDraft('novo'), null);
  assert.equal(localStorage.getItem('kanban.project'), '3');
});
