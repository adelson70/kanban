// Cria ou troca o usuário único do kanban e encerra todas as sessões.
// Uso (no servidor): docker exec -it kanban node scripts/usuario.js <usuario>
// A senha é pedida no terminal (sem eco). Sem terminal, é lida da entrada padrão.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { setupAuthSchema, setUser } from '../server/auth.js';

const username = (process.argv[2] || '').trim();
if (!/^[\w.@-]{3,60}$/.test(username)) {
  console.error('Uso: node scripts/usuario.js <usuario>   (3 a 60 caracteres: letras, números, . _ @ -)');
  process.exit(1);
}

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.startsWith(prompt)) process.stdout.write(prompt); };
    rl.question(prompt, (v) => { rl.close(); process.stdout.write('\n'); resolve(v); });
  });
}
async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.split('\n')[0];
}

let password;
if (process.stdin.isTTY) {
  password = await askHidden('Senha: ');
  const again = await askHidden('Repita a senha: ');
  if (password !== again) { console.error('As senhas não conferem.'); process.exit(1); }
} else {
  password = await readStdin();
}
if (!password || password.length < 8) { console.error('A senha precisa ter pelo menos 8 caracteres.'); process.exit(1); }

const dataDir = process.env.DATA_DIR || path.resolve('data');
mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'kanban.db'));
db.exec('PRAGMA foreign_keys = ON');
setupAuthSchema(db);
setUser(db, username, password);
db.close();
console.log(`Usuário "${username}" configurado. Sessões anteriores encerradas.`);
