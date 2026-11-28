# Kanban

Quadro kanban pessoal, auto-hospedado e leve: projetos, colunas e tarefas com subtarefas, comentários em texto rico, arrastar e soltar, atualização em tempo real entre abas e aparelhos e um servidor [MCP](https://modelcontextprotocol.io) para o Claude (ou outro cliente MCP) ler e editar o quadro.

- **Uma dependência de execução** (Express). Banco SQLite nativo do Node (`node:sqlite`), autenticação e MCP sem bibliotecas externas.
- **Interface sem framework**: JavaScript puro em módulos ES, componentes próprios e animações com a Web Animations API.
- **Pensado para um usuário** (uso pessoal ou rede doméstica), rodando num container Docker.

## Sumário

- [Funcionalidades](#funcionalidades)
- [Início rápido (Docker)](#início-rápido-docker)
- [Desenvolvimento local](#desenvolvimento-local)
- [Configuração](#configuração)
- [MCP (Claude Code)](#mcp-claude-code)
- [Arquitetura](#arquitetura)
- [Tempo real](#tempo-real)
- [API HTTP](#api-http)
- [Segurança](#segurança)
- [Testes](#testes)
- [Backup e atualização](#backup-e-atualização)

## Funcionalidades

- **Projetos** com colunas próprias (todo projeto novo começa com *A fazer*, *Em andamento*, *Em revisão* e *Concluído*).
- **Colunas**: criar, renomear, reordenar arrastando e excluir.
- **Tarefas**: título, descrição em texto rico (Tiptap), prioridade (baixa, média, alta, crítica), data de entrega, subtarefas com progresso e comentários.
- **Arrastar e soltar** tarefas entre colunas e dentro delas, com animações (FLIP) e respeito a `prefers-reduced-motion`.
- **Busca** por título, descrição e subtarefas (atalho `/`).
- **Rascunhos locais**: descrição e comentário não enviados ficam no navegador e voltam ao reabrir a tarefa.
- **Tempo real**: mudanças feitas em outra aba, em outro aparelho ou pelo MCP aparecem na hora, com animação (ver [Tempo real](#tempo-real)).
- **Lousa**: um whiteboard ([Excalidraw](https://excalidraw.com)) para esboçar ideias, sem vínculo com projetos ou tarefas. Fica acima de *Projetos* na barra lateral, salva sozinha e acompanha mudanças feitas em outra aba ou aparelho. O Claude também desenha nela pelo MCP, e quem estiver com a Lousa aberta vê os cursores dele trabalhando: formas crescendo, setas se estendendo e texto sendo digitado. Pedidos com vários elementos são divididos entre até quatro cursores, cada um com sua cor, que desenham ao mesmo tempo. Pelo MCP ele também muda a cor de fundo da tela e exporta a Lousa para um arquivo `.excalidraw`.
- **Quadros grandes**: o quadro traz só o resumo das tarefas, compactado com gzip, e as colunas paginam a cada 100 cards.

## Início rápido (Docker)

Pré-requisitos: Docker com o plugin `compose`.

```sh
git clone https://github.com/adelson70/kanban.git
cd kanban
cp .env.example .env
# preencha KANBAN_ENC_KEY no .env (instruções no próprio arquivo)

docker compose up -d --build
```

O app fica em `http://localhost:8090` e os dados em `./data` (volume). Crie o usuário (a senha é pedida no terminal):

```sh
docker exec -it kanban node scripts/usuario.js <usuario>
```

Rodar o script de novo troca o usuário e a senha e encerra todas as sessões abertas.

## Desenvolvimento local

Pré-requisito: Node.js **22.13 ou mais novo** (por causa do `node:sqlite`; o Node avisa que o módulo é experimental, e isso é esperado).

```sh
npm ci
npm run build          # gera public/vendor/tiptap.js (texto rico) e public/vendor/excalidraw/ (Lousa)
node scripts/usuario.js <usuario>
npm start              # http://localhost:3000, dados em ./data
git config core.hooksPath .githooks   # ativa o hook que mantém o MAP.md em dia a cada commit
```

| Comando | O que faz |
| --- | --- |
| `npm start` | Sobe o servidor (`server.js`). |
| `npm run build` | Empacota com esbuild o Tiptap (`public/vendor/tiptap.js`) e a Lousa: Excalidraw + React e fontes (`public/vendor/excalidraw/`, via `scripts/build-lousa.js`). Necessário uma vez e a cada atualização dessas dependências. |
| `npm test` | Testes de integração (`node:test`), cada um com servidor e banco temporários. |
| `npm run map` | Regenera o `MAP.md` (mapa de rotas, eventos, ferramentas do MCP, tabelas e exports, gerado do código por `scripts/mapa.js`). O hook de pre-commit faz isso sozinho. |

## Configuração

Variáveis de ambiente do servidor:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP. No `compose.yml` ela é publicada como `8090`. |
| `DATA_DIR` | `./data` (`/data` no container) | Pasta do banco `kanban.db` e do segredo do JWT. |
| `KANBAN_ENC_KEY` | — | Chave (32+ caracteres) que cifra o token do MCP guardado no banco. Sem ela, o MCP não autentica. |
| `JWT_SECRET` | gerado | Segredo do JWT. Se ausente, é gerado em `DATA_DIR/jwt.secret` na primeira execução. |
| `KANBAN_REUSE_GRACE_MS` | `10000` | Janela em que reusar um refresh token recém-rotacionado é tratado como corrida entre abas (409) em vez de roubo de sessão. |

Variáveis do cliente MCP (`mcp.js`), lidas do ambiente ou de um `.env` ao lado do arquivo:

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `KANBAN_URL` | `http://localhost:8090` | Endereço do app. |
| `KANBAN_TOKEN` | — | Token do MCP (prefixo `kmcp_`). |
| `KANBAN_AUTHOR` | `Claude` | Autor dos comentários feitos pelo MCP. |

## MCP (Claude Code)

O `mcp.js` é um servidor MCP via stdio, sem dependências, que fala com a API HTTP do kanban (as mesmas validações do app).

1. Gere o token no servidor. Ele é impresso uma única vez e fica cifrado no banco com a `KANBAN_ENC_KEY`:

   ```sh
   docker exec kanban node scripts/token-mcp.js            # gera ou troca o token
   docker exec kanban node scripts/token-mcp.js --revogar  # revoga; o MCP perde o acesso
   ```

2. Na máquina do Claude Code, ponha `KANBAN_URL` e `KANBAN_TOKEN` num `.env` ao lado do `mcp.js` e registre o servidor:

   ```sh
   claude mcp add --scope user kanban -- node /caminho/para/kanban/mcp.js
   ```

Ferramentas expostas:

| Ferramenta | Descrição |
| --- | --- |
| `listar_projetos` | Lista os projetos (id e nome). |
| `ver_quadro` | Colunas e tarefas de um projeto, com prioridade, prazo, progresso e nº de comentários. |
| `buscar_tarefas` | Busca por título, descrição ou subtarefas. |
| `ver_tarefa` | Detalhes: descrição, subtarefas (com ids) e comentários. |
| `criar_projeto`, `renomear_projeto` | Projetos. |
| `criar_coluna`, `renomear_coluna` | Colunas. |
| `criar_tarefa`, `editar_tarefa`, `mover_tarefa` | Tarefas (projeto e coluna aceitam id ou nome). |
| `adicionar_subtarefa`, `editar_subtarefa` | Subtarefas. |
| `comentar` | Comentário numa tarefa. |

Descrições e comentários enviados pelo MCP em texto simples viram texto rico: linha em branco separa parágrafos, `- ` vira lista e `## ` vira título.

## Arquitetura

```
server.js                 ponto de entrada: monta o app Express e cuida do ciclo de vida do processo
server/
  db.js                   abre o SQLite, esquema, migrações e transação
  http.js                 erros (HttpError), validação de entrada, JSON com gzip, cabeçalhos de segurança
  queries.js              consultas compartilhadas e formato dos cards (completo e resumo)
  realtime.js             tempo real: emissor de eventos, buffer de retomada e stream SSE
  auth.js                 usuário único, senhas (scrypt), JWT, refresh token rotativo, token do MCP cifrado
  rich.js                 validação e normalização do texto rico (JSON do Tiptap)
  lousa.js                Lousa pelo agente: monta elementos do Excalidraw, liga setas a formas e as mantém ligadas
  routes/                 uma rota por recurso: projects, columns, cards (com subtarefas), comments, whiteboard (Lousa)
mcp.js                    servidor MCP (stdio, JSON-RPC 2.0) que usa a API HTTP
scripts/
  usuario.js              cria ou troca o usuário
  token-mcp.js            gera ou revoga o token do MCP
  build-lousa.js          gera o pacote da Lousa (npm run build)
public/                   interface (arquivos estáticos, ES modules sem build)
  index.html
  ui.js                   componentes base: diálogos, menus, select, calendário, toasts, tooltips
  rich.js                 editor e renderização do texto rico
  drafts.js               rascunhos locais (localStorage)
  styles.css              design system (tokens em :root) e animações
  app/                    telas do domínio
    main.js               ponto de entrada: liga os módulos na ordem e abre a sessão
    state.js              estado da tela, constantes e helpers de domínio
    session.js            sessão (access token em memória, refresh em cookie) e cliente da API
    motion.js             animações: FLIP, entradas e saídas, tarefa viajando entre colunas
    sidebar.js            barra lateral e ícones do layout
    projects.js           projetos: selecionar, criar, renomear, excluir
    toolbar.js            busca, botão Novo e cabeçalho do projeto
    board.js              quadro e colunas
    card.js               cartão de tarefa, menu da tarefa e nova tarefa
    panel.js              painel de detalhes da tarefa
    dnd.js                arrastar e soltar (tarefas e colunas)
    live.js               tempo real (SSE) e atualização periódica de reserva
    whiteboard.js         Lousa: abre o Excalidraw (baixado só na primeira vez), salva e recebe mudanças
    lousa-agent.js        Lousa: encena as alterações do agente (MCP) com até quatro cursores "Claude"
    login.js              login e saída
src/tiptap-entry.js       ponto de entrada do pacote do Tiptap (npm run build)
src/excalidraw-entry.js   ponto de entrada do pacote da Lousa (npm run build)
test/                     testes de integração e de estresse
```

**Backend.** `server.js` só monta as peças. As rotas recebem um contexto (`db`, `tx`, `repo` com as consultas, `live` para emitir eventos) e não conhecem umas às outras. Toda alteração emite o evento correspondente pelo `live.emit`.

**Frontend.** Sem framework nem bundler: cada módulo de `public/app/` cuida de uma parte da tela e importa o que usa. O código que precisa rodar ao carregar fica em funções `init()`, chamadas pelo `main.js` em ordem fixa; assim os imports circulares entre módulos (o quadro desenha cards, o card redesenha o quadro) não dependem da ordem de avaliação. A exceção é a Lousa: o Excalidraw é um componente React, empacotado à parte e montado só dentro de `#lousa`.

**Dados.** SQLite em modo WAL com chaves estrangeiras e exclusão em cascata: `projects` → `columns` → `cards` → `subtasks` e `comments`, mais `users`, `refresh_tokens` e `settings`. A Lousa é uma linha só em `whiteboard`, com a cena inteira do Excalidraw em JSON (imagens coladas inclusas). Migrações simples rodam na abertura do banco (`server/db.js`).

**Texto rico.** Descrições e comentários são guardados como JSON do Tiptap, validados no servidor (`server/rich.js`: só nós e marcas permitidos, links `http(s)`/`mailto`, limite de tamanho). Uma cópia em texto puro (`description_text`) alimenta a busca e o indicador de descrição.

**Imagem Docker.** Build em duas etapas: a primeira gera os pacotes do Tiptap e da Lousa com esbuild; a final leva só o Express e os arquivos do app (`node:24-alpine`), com healthcheck em `/api/health`.

## Tempo real

Toda alteração feita pela API (pelo app ou pelo MCP) vira um evento enviado por **Server-Sent Events** em `GET /api/events`.

- O navegador lê o stream com `fetch` (o `EventSource` não envia o header `Authorization`). O stream fecha quando o access token expira, e o cliente reconecta com o token renovado.
- Cada evento tem id. Ao reconectar, o cliente envia `Last-Event-ID` e recebe o que perdeu (o servidor guarda os últimos 500). Se não der para retomar (servidor reiniciado ou buffer estourado), recebe `resync` e recarrega o quadro.
- Cada aba envia um `X-Client-Id` nas requisições, e o evento traz essa origem, para a aba ignorar o eco das próprias alterações.
- Enquanto você digita no quadro, arrasta ou está com um menu aberto, os eventos esperam numa fila.
- Abas ocultas fecham o stream depois de 30 s (em HTTP/1.1 o navegador abre no máximo 6 conexões por servidor) e retomam ao voltar.
- Se o stream cair, uma atualização a cada 15 s serve de reserva.

Eventos: `project.created|updated|deleted`, `column.created|updated|deleted`, `columns.reordered`, `cards.moved`, `card.created|updated|deleted`, `subtask.created|updated|deleted` e `comment.created|deleted`. O `data` é JSON com `project_id`, `origin` e o conteúdo do evento (por exemplo, o resumo do card).

## API HTTP

Tudo em `/api` e em JSON. Fora as rotas de autenticação e o health, todas exigem `Authorization: Bearer <token>`.

| Método e rota | Descrição |
| --- | --- |
| `GET /health` | Health check. |
| `GET /auth/status` | Informa se já existe usuário configurado. |
| `POST /auth/login` | `{ username, password }` → access token (15 min) e refresh token em cookie `httpOnly`. |
| `POST /auth/refresh` | Troca o refresh token (rotativo) por um novo par. |
| `POST /auth/logout` | Encerra a sessão. |
| `GET /auth/me` | Usuário atual. |
| `GET /events` | Stream de tempo real (SSE). |
| `GET /projects` · `POST /projects` | Lista e cria projetos. |
| `PATCH /projects/:id` · `DELETE /projects/:id` | Renomeia e exclui (em cascata). |
| `GET /projects/:id/board` | Quadro: colunas e resumo das tarefas. |
| `GET /projects/:id/search?q=` | Ids das tarefas encontradas. |
| `POST /columns` | `{ project_id, title }`. |
| `PUT /columns/order` | `{ ids }`: nova ordem das colunas. |
| `PATCH /columns/:id` · `DELETE /columns/:id` | Renomeia e exclui. |
| `PUT /columns/:id/cards` | `{ ids }`: põe as tarefas nesta coluna, nesta ordem (mover e reordenar). |
| `POST /cards` | `{ column_id, title }`. |
| `GET /cards/:id` · `PATCH /cards/:id` · `DELETE /cards/:id` | Detalhes, edição (`title`, `description`, `priority`, `due_date`) e exclusão. |
| `POST /cards/:id/subtasks` | `{ title }`. |
| `PATCH /subtasks/:id` · `DELETE /subtasks/:id` | `{ title?, done? }` e exclusão. |
| `GET /cards/:id/comments` · `POST /cards/:id/comments` | Lista e cria (`{ body, author }`). |
| `DELETE /comments/:id` | Exclui um comentário. |
| `GET /whiteboard` · `PUT /whiteboard` | Lousa: lê e grava a cena (`{ scene: { elements, appState, files }, base }`, até 25 MB; as outras rotas aceitam até 1 MB). As respostas trazem a revisão `rev`; um `PUT` com `base` anterior a uma alteração do agente recebe 409 (gravaria a cena sem ela). Gravar emite `whiteboard.updated`. |
| `POST /whiteboard/elements` · `PATCH /whiteboard/elements` · `DELETE /whiteboard/elements` | Lousa pelo agente (MCP): cria elementos a partir de uma descrição simples (`{ elements: [{ type, x, y, width, height, text, start, end, points, ref, ... }] }`), edita (`{ changes: [{ id, ... }] }`) e apaga (`{ ids }`). Setas ligadas acompanham as formas. Emite `whiteboard.agent` com os elementos finais. |
| `PUT /whiteboard/background` | Lousa pelo agente: muda a cor de fundo da tela (`{ color: "#rrggbb" }`, grava em `appState.viewBackgroundColor`). Emite `whiteboard.agent` com `action: "background"`. |

Erros voltam como `{ "error": "mensagem" }`, com status 400 (validação), 401, 404 ou 500.

## Segurança

- **Senha** com scrypt e **sessão** com JWT HS256 de 15 minutos, guardado só em memória no navegador. O refresh token (30 dias) fica em cookie `httpOnly` + `SameSite=Strict`, é rotacionado a cada uso, e reuso de um token antigo revoga a sessão inteira.
- **Token do MCP** guardado cifrado (AES-256-GCM, chave derivada de `KANBAN_ENC_KEY`) e comparado em tempo constante.
- **Cabeçalhos**: CSP restrita (`default-src 'self'`, sem scripts inline), `X-Frame-Options: DENY`, `nosniff` e `Referrer-Policy: no-referrer`.
- **Texto rico** validado no servidor, com links só `http(s)` e `mailto`.
- O app fala HTTP. Para expor fora da rede local, coloque um proxy com HTTPS na frente (com SSE, desligue o buffering do proxy para `/api/events`).

## Testes

```sh
npm test
```

Testes com `node:test`, sem dependências. Os de API e de MCP sobem o servidor com um banco temporário; juntos cobrem autenticação (rotação e reuso de refresh token), CRUD completo, texto rico, eventos de tempo real (incluindo retomada por `Last-Event-ID`), rascunhos e o servidor MCP.

O teste de estresse (`test/stress.mjs`) cria muitos dados; **não rode contra produção**:

```sh
STRESS_URL=http://127.0.0.1:8091 STRESS_USER=admin STRESS_PASS_FILE=/caminho/senha node test/stress.mjs
```

## Backup e atualização

Os dados ficam em `./data` (`kanban.db`, mais os arquivos `-wal` e `-shm` do modo WAL, e `jwt.secret`). Para um backup consistente com o app rodando:

```sh
docker exec kanban node -e "new (require('node:sqlite').DatabaseSync)('/data/kanban.db').exec(\"VACUUM INTO '/data/backup.db'\")"
```

Para atualizar:

```sh
git pull
docker compose up -d --build
```
