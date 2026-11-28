# Kanban: guia para o Claude

Kanban pessoal: Express 5 + SQLite nativo (`node:sqlite`) no backend, JavaScript puro em módulos ES na interface, tempo real por SSE e servidor MCP em `mcp.js`.

## Onde procurar antes de usar grep

1. **`MAP.md`** (gerado): rotas HTTP com o arquivo e a linha de definição e quem chama cada uma (interface ou ferramenta MCP), eventos SSE com quem emite e quem trata, ferramentas do MCP e as rotas que usam, tabelas, e cada módulo com seu cabeçalho e exports (`nome:linha`). Comece por ele e vá direto ao trecho.
2. **`README.md`**: funcionalidades, configuração (variáveis de ambiente), arquitetura, tempo real, API HTTP, segurança, testes, backup.
3. O código, sempre lendo o trecho apontado. O mapa diz onde as coisas estão, não substitui ler antes de alterar.

**O mapa se mantém sozinho:** o hook `.githooks/pre-commit` regenera o `MAP.md` a partir do que vai ser commitado e o inclui em todo commit (ativo se `git config core.hooksPath` for `.githooks`; num clone novo, rode `git config core.hooksPath .githooks`). Durante o trabalho, `npm run map` atualiza o mapa antes do commit, e `npm test` falha (`test/mapa.test.js`) se ele estiver desatualizado. Se o mapa não reconhecer um padrão novo, ajuste o `scripts/mapa.js`; não edite o `MAP.md` à mão.

## Comandos

- `npm test`: testes de integração (`node:test`), cada um com servidor e banco temporários. Rode antes de commitar.
- `npm run build`: gera `public/vendor/` (Tiptap e Lousa). Necessário uma vez depois do clone e a cada atualização dessas dependências.
- `npm start`: servidor em `http://localhost:3000`, dados em `./data`. Usuário: `node scripts/usuario.js <usuario>`.
- `npm run map`: regenera o `MAP.md`.
- Node 22.13 ou mais novo. O aviso de `node:sqlite` experimental é esperado.

## Receita: mudança que atravessa as camadas

Um recurso novo ou uma alteração de dado costuma passar por:

1. **Esquema/migração** em `server/db.js` (migrações simples rodam na abertura do banco).
2. **Rota** em `server/routes/<recurso>.js`. A rota recebe o contexto `{ db, tx, repo, live }`; um arquivo novo de rotas é registrado em `server.js`.
3. **Evento**: toda alteração chama `live.emit(req, '<recurso>.<ação>', projectId, payload)`.
4. **Interface**: chamada `api()` (de `public/app/session.js`) no módulo da tela e tratamento do evento em `applyLive()` (`public/app/live.js`). Os eventos da Lousa também passam por ali e são repassados a `public/app/whiteboard.js`.
5. **MCP**: se fizer sentido para o agente, ferramenta nova no objeto `tools` de `mcp.js`. O MCP usa a API HTTP; não acessa o banco.
6. **Testes** em `test/api.test.js` (e `test/mcp.test.js` para o MCP). README, se mudar API, configuração ou funcionalidade visível.

## Convenções

- **Uma dependência de execução** (Express). Não adicione outras sem pedir. As de build (esbuild, Tiptap, Excalidraw, React) ficam em `devDependencies`.
- **Backend**: validação e erros com os helpers de `server/http.js` (`str`, `intId`, `isDate`, `bad`, `notFound`, `HttpError`); escritas compostas em `tx(...)`; consultas compartilhadas e o formato dos cards em `server/queries.js` (`repo`). Texto rico (JSON do Tiptap) passa por `normalizeRich` (`server/rich.js`).
- **Interface**: sem framework nem bundler. DOM com `h()` e componentes de `public/ui.js` (diálogos, menus, select, calendário, toasts). Nada de `alert/confirm/prompt` nem controles nativos sem estilo. Código que roda ao carregar fica em `init()`, chamado pelo `public/app/main.js` em ordem fixa (há imports circulares entre os módulos).
- **CSP restrita** (`default-src 'self'`): sem scripts nem estilos inline, sem CDN.
- Textos da interface, mensagens de erro, comentários de código e commits em **português**. Todo arquivo começa com um comentário de uma linha dizendo o que ele faz (o `MAP.md` usa esse cabeçalho).
- Animações respeitam `prefers-reduced-motion` (ver `public/app/motion.js`).

## Ambiente

- Produção: container Docker no servidor `192.168.10.200`, porta 8090 (`compose.yml`). Nunca crie dados de teste lá; teste num container ou servidor local com banco descartável.
- O teste de estresse (`test/stress.mjs`) cria muitos dados e não roda no `npm test`.
