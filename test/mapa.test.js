// O MAP.md é gerado do código (scripts/mapa.js); este teste falha se ele ficou para trás
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildMap } from '../scripts/mapa.js';

test('MAP.md em dia com o código (se falhar: npm run map)', () => {
  const current = readFileSync(new URL('../MAP.md', import.meta.url), 'utf8');
  assert.ok(current === buildMap(), 'MAP.md desatualizado: rode npm run map e inclua o MAP.md no commit');
});
