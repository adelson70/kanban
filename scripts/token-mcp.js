// Gera (ou troca) o token de acesso do MCP e guarda cifrado no banco (AES-256-GCM, chave KANBAN_ENC_KEY do .env).
// Uso (no servidor): docker exec kanban node scripts/token-mcp.js            -> imprime o token novo (só na saída padrão)
//                    docker exec kanban node scripts/token-mcp.js --revogar  -> apaga o token; o MCP perde o acesso
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { setupAuthSchema, setMcpToken } from '../server/auth.js';

const dataDir = process.env.DATA_DIR || path.resolve('data');
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'kanban.db'));
db.exec('PRAGMA busy_timeout = 5000');
setupAuthSchema(db);
try {
  if (process.argv.includes('--revogar')) {
    setMcpToken(db, true);
    console.error('Token do MCP revogado.');
  } else {
    process.stdout.write(`${setMcpToken(db)}\n`);
    console.error('Token do MCP gerado; o anterior deixou de valer. Guarde-o como KANBAN_TOKEN no .env do MCP.');
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  db.close();
}
