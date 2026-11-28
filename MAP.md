# Mapa do código

> Gerado por `npm run map` (`scripts/mapa.js`) a partir do código. Não edite à mão.
> `npm test` falha se este arquivo estiver desatualizado. Formato `arquivo:linha`.

## Comandos (package.json)

- `npm run start` → `node server.js`
- `npm run test` → `node --test test/*.test.js`
- `npm run build` → `npm run build:tiptap && npm run build:lousa`
- `npm run build:tiptap` → `esbuild src/tiptap-entry.js --bundle --format=esm --minify --target=es2022 --legal-comments=linked --outfile=public/vendor/tiptap.js`
- `npm run build:lousa` → `node scripts/build-lousa.js`
- `npm run map` → `node scripts/mapa.js`

## Rotas HTTP

Chamada por: arquivo da interface que chama `api()` ou ferramenta do MCP (`mcp:nome`). Fora a autenticação e o health, tudo passa por `auth.requireAuth` (`server.js`).

| Método | Rota | Definida em | Chamada por |
| --- | --- | --- | --- |
| GET | `/api/health` | server.js:32 | — |
| GET | `/api/auth/status` | server.js:33 | — |
| POST | `/api/auth/login` | server.js:34 | — |
| POST | `/api/auth/refresh` | server.js:35 | — |
| POST | `/api/auth/logout` | server.js:36 | — |
| GET | `/api/auth/me` | server.js:40 | — |
| GET | `/api/events` | server.js:41 | — |
| POST | `/api/cards` | server/routes/cards.js:6 | public/app/board.js:238, public/app/card.js:218, mcp:criar_tarefa |
| GET | `/api/cards/:id` | server/routes/cards.js:16 | public/app/board.js:42, public/app/panel.js:30, public/app/panel.js:326, mcp:ver_tarefa, mcp:criar_tarefa, mcp:editar_tarefa, mcp:mover_tarefa |
| PATCH | `/api/cards/:id` | server/routes/cards.js:18 | public/app/card.js:15, mcp:criar_tarefa, mcp:editar_tarefa |
| DELETE | `/api/cards/:id` | server/routes/cards.js:42 | public/app/card.js:190 |
| POST | `/api/cards/:id/subtasks` | server/routes/cards.js:51 | public/app/card.js:54, public/app/panel.js:189, mcp:criar_tarefa, mcp:adicionar_subtarefa |
| PATCH | `/api/subtasks/:id` | server/routes/cards.js:60 | public/app/card.js:36, public/app/panel.js:162, mcp:editar_subtarefa |
| DELETE | `/api/subtasks/:id` | server/routes/cards.js:70 | public/app/panel.js:170 |
| POST | `/api/columns` | server/routes/columns.js:5 | public/app/board.js:190, public/app/board.js:268, mcp:criar_coluna |
| PUT | `/api/columns/order` | server/routes/columns.js:16 | public/app/board.js:166, public/app/dnd.js:107 |
| PATCH | `/api/columns/:id` | server/routes/columns.js:25 | public/app/board.js:142, mcp:renomear_coluna |
| DELETE | `/api/columns/:id` | server/routes/columns.js:34 | public/app/board.js:176 |
| PUT | `/api/columns/:id/cards` | server/routes/columns.js:43 | public/app/card.js:179, public/app/dnd.js:86, mcp:mover_tarefa |
| GET | `/api/cards/:id/comments` | server/routes/comments.js:6 | public/app/panel.js:236, mcp:ver_tarefa, mcp:criar_tarefa, mcp:editar_tarefa |
| POST | `/api/cards/:id/comments` | server/routes/comments.js:12 | public/app/panel.js:225, mcp:comentar |
| DELETE | `/api/comments/:id` | server/routes/comments.js:25 | public/app/panel.js:247 |
| GET | `/api/projects` | server/routes/projects.js:6 | public/app/projects.js:13, mcp:listar_projetos, mcp:ver_quadro, mcp:buscar_tarefas, mcp:ver_tarefa, mcp:renomear_projeto, mcp:criar_coluna, mcp:criar_tarefa, mcp:editar_tarefa, mcp:mover_tarefa |
| POST | `/api/projects` | server/routes/projects.js:8 | public/app/projects.js:31, mcp:criar_projeto |
| PATCH | `/api/projects/:id` | server/routes/projects.js:20 | public/app/projects.js:44, mcp:renomear_projeto |
| DELETE | `/api/projects/:id` | server/routes/projects.js:30 | public/app/projects.js:65 |
| GET | `/api/projects/:id/board` | server/routes/projects.js:37 | public/app/board.js:39, mcp:ver_quadro, mcp:buscar_tarefas, mcp:ver_tarefa, mcp:criar_projeto, mcp:criar_tarefa, mcp:editar_tarefa, mcp:mover_tarefa |
| GET | `/api/projects/:id/search` | server/routes/projects.js:45 | public/app/toolbar.js:19, mcp:buscar_tarefas |
| GET | `/api/whiteboard` | server/routes/whiteboard.js:24 | public/app/whiteboard.js:41, public/app/whiteboard.js:107, public/app/whiteboard.js:159, mcp:ver_lousa, mcp:apagar_da_lousa, mcp:exportar_lousa |
| PUT | `/api/whiteboard` | server/routes/whiteboard.js:29 | public/app/whiteboard.js:65 |
| POST | `/api/whiteboard/elements` | server/routes/whiteboard.js:50 | mcp:desenhar_na_lousa |
| PATCH | `/api/whiteboard/elements` | server/routes/whiteboard.js:56 | mcp:editar_lousa |
| DELETE | `/api/whiteboard/elements` | server/routes/whiteboard.js:57 | mcp:apagar_da_lousa |
| PUT | `/api/whiteboard/background` | server/routes/whiteboard.js:58 | mcp:fundo_da_lousa |

## Eventos de tempo real (SSE, `GET /api/events`)

| Evento | Emitido em | Citado na interface |
| --- | --- | --- |
| `card.created` | server/routes/cards.js:12 | public/app/live.js:200 |
| `card.updated` | server/routes/cards.js:38 | public/app/live.js:208 |
| `card.deleted` | server/routes/cards.js:46 | public/app/live.js:224 |
| `subtask.created` | server/routes/cards.js:56 | public/app/live.js:209 |
| `subtask.updated` | server/routes/cards.js:66 | public/app/live.js:210, public/app/live.js:218 |
| `subtask.deleted` | server/routes/cards.js:74 | public/app/live.js:211 |
| `column.created` | server/routes/columns.js:12 | public/app/live.js:149 |
| `columns.reordered` | server/routes/columns.js:21 | public/app/live.js:174 |
| `column.updated` | server/routes/columns.js:30 | public/app/live.js:154 |
| `column.deleted` | server/routes/columns.js:38 | public/app/live.js:163 |
| `cards.moved` | server/routes/columns.js:49 | public/app/live.js:181 |
| `comment.created` | server/routes/comments.js:21 | public/app/live.js:235, public/app/live.js:242 |
| `comment.deleted` | server/routes/comments.js:29 | public/app/live.js:236 |
| `project.created` | server/routes/projects.js:16 | public/app/live.js:113 |
| `project.updated` | server/routes/projects.js:26 | public/app/live.js:119 |
| `project.deleted` | server/routes/projects.js:33 | public/app/live.js:125 |
| `whiteboard.updated` | server/routes/whiteboard.js:37 | public/app/live.js:137 |
| `whiteboard.agent` | server/routes/whiteboard.js:47, server/routes/whiteboard.js:64 | public/app/live.js:140 |

## Ferramentas do MCP (`mcp.js`)

| Ferramenta | Definida em | Rotas usadas (direto ou por ajudante) | Descrição |
| --- | --- | --- | --- |
| `listar_projetos` | mcp.js:226 | GET `/api/projects` | Lista os projetos do kanban (id e nome) |
| `ver_quadro` | mcp.js:231 | GET `/api/projects`, GET `/api/projects/:id/board` | Mostra o quadro de um projeto: colunas e tarefas com prioridade, prazo, progresso das subtarefas e nº de comentários |
| `buscar_tarefas` | mcp.js:236 | GET `/api/projects`, GET `/api/projects/:id/board`, GET `/api/projects/:id/search` | Busca tarefas de um projeto pelo título, descrição ou subtarefas |
| `ver_tarefa` | mcp.js:246 | GET `/api/cards/:id`, GET `/api/cards/:id/comments`, GET `/api/projects`, GET `/api/projects/:id/board` | Detalhes de uma tarefa: projeto, coluna, descrição, subtarefas (com ids) e comentários |
| `criar_projeto` | mcp.js:251 | POST `/api/projects`, GET `/api/projects/:id/board` | Cria um projeto (já vem com as colunas A fazer, Em andamento, Em revisão e Concluído) |
| `renomear_projeto` | mcp.js:256 | GET `/api/projects`, PATCH `/api/projects/:id` | Renomeia um projeto |
| `criar_coluna` | mcp.js:264 | POST `/api/columns`, GET `/api/projects` | Cria uma coluna no fim do quadro de um projeto |
| `renomear_coluna` | mcp.js:272 | PATCH `/api/columns/:id` | Renomeia uma coluna |
| `criar_tarefa` | mcp.js:280 | POST `/api/cards`, GET `/api/cards/:id`, PATCH `/api/cards/:id`, POST `/api/cards/:id/subtasks`, GET `/api/cards/:id/comments`, GET `/api/projects`, GET `/api/projects/:id/board` | Cria uma tarefa (card) num projeto, no fim da coluna escolhida (padrão: a primeira coluna) |
| `editar_tarefa` | mcp.js:305 | GET `/api/cards/:id`, PATCH `/api/cards/:id`, GET `/api/cards/:id/comments`, GET `/api/projects`, GET `/api/projects/:id/board` | Edita título, descrição, prioridade e/ou prazo de uma tarefa |
| `mover_tarefa` | mcp.js:320 | GET `/api/cards/:id`, PUT `/api/columns/:id/cards`, GET `/api/projects`, GET `/api/projects/:id/board` | Move uma tarefa para outra coluna do mesmo projeto (ex.: "Em andamento", "Concluído") ou muda a posição dela |
| `adicionar_subtarefa` | mcp.js:336 | POST `/api/cards/:id/subtasks` | Adiciona uma subtarefa (item de checklist) a uma tarefa |
| `editar_subtarefa` | mcp.js:345 | PATCH `/api/subtasks/:id` | Renomeia uma subtarefa e/ou marca como concluída ou pendente |
| `comentar` | mcp.js:355 | POST `/api/cards/:id/comments` | Escreve um comentário numa tarefa |
| `ver_lousa` | mcp.js:363 | GET `/api/whiteboard` | Mostra a Lousa (whiteboard Excalidraw): cada elemento com id, tipo, posição, tamanho, texto, cores e ligações das setas, e a área ocupada (para posicionar coisas novas sem sobrepor) |
| `desenhar_na_lousa` | mcp.js:368 | POST `/api/whiteboard/elements` | Desenha na Lousa |
| `editar_lousa` | mcp.js:398 | PATCH `/api/whiteboard/elements` | Edita elementos da Lousa pelo id (veja ver_lousa): mover (x, y), redimensionar formas (largura, altura), trocar texto/rótulo ("" tira o rótulo de uma forma), cores, preenchimento, traço, espessura, tamanho_fonte ou pontos |
| `apagar_da_lousa` | mcp.js:417 | GET `/api/whiteboard`, DELETE `/api/whiteboard/elements` | Apaga elementos da Lousa pelo id (o rótulo vai junto; setas ligadas ficam soltas). tudo: true limpa a Lousa inteira |
| `fundo_da_lousa` | mcp.js:429 | PUT `/api/whiteboard/background` |  |
| `exportar_lousa` | mcp.js:437 | GET `/api/whiteboard` | Exporta a Lousa para um arquivo .excalidraw (abre no excalidraw.com ou em outro Excalidraw) na máquina onde o MCP roda |

## Tabelas

- `users` (server/auth.js:15)
- `refresh_tokens` (server/auth.js:21)
- `settings` (server/auth.js:32)
- `projects` (server/db.js:15)
- `columns` (server/db.js:20)
- `cards` (server/db.js:26)
- `comments` (server/db.js:39)
- `subtasks` (server/db.js:46)
- `whiteboard` (server/db.js:54)

## Módulos e exports

### raiz

- **mcp.js** (504 linhas) — Servidor MCP do kanban (stdio, JSON-RPC 2.0, sem dependências). Fala com a API HTTP do kanban, então usa a mesma validação do app. Configuração: variáveis de ambiente ou o arquivo .env ao lado deste arquivo (o ambiente tem prioridade):
  - `richToText():56`, `textToRich():71`
- **server.js** (57 linhas) — Ponto de entrada: configuração, montagem do app Express e ciclo de vida do processo. A lógica fica em server/ (banco, HTTP, consultas, tempo real, autenticação e rotas por recurso)

### public/

- **public/drafts.js** (60 linhas) — Rascunhos locais (localStorage): texto pequeno, leitura síncrona ao abrir o painel. IndexedDB só valeria para volumes grandes ou binários; aqui não compensa a complexidade
  - `getDraft():6`, `setDraft():15`, `clearDraft():18`, `purgeDrafts():22`, `draftSaver():34`, `timeAgo():52`
- **public/rich.js** (165 linhas) — Texto rico (Tiptap) para descrição e comentários. O conteúdo é guardado como JSON do Tiptap; textos antigos (texto puro) continuam funcionando. O pacote do Tiptap só é baixado quando um editor ou um texto rico é usado pela primeira vez
  - `loadTiptap():7`, `toDoc():29`, `docText():38`, `isEmptyValue:49`, `renderRich():53`, `createRichEditor():71`
- **public/ui.js** (686 linhas) — Componentes de interface da aplicação (sem dependências). Tudo é desenhado dentro da página: nada de alert/confirm/prompt ou controles nativos sem estilo
  - `h():5`, `icon():74`, `colorFor():85`, `initials:90`, `avatar():91`, `toISO:96`, `parseISO:97`, `todayISO:98`, `fmtDate:99`, `fmtDateShort:100`, `fmtDateTime:101`, `hasOpenLayer:105`, `hasBlockingLayer:107`, `openPopover():176`, `openMenu():225`, `openContextMenu():266`, `createSelect():276`, `openDatePicker():331`, `createDateField():433`, `openPeoplePicker():457`, `openDialog():498`, `withLoading():556`, `confirmDialog():569`, `promptDialog():594`, `toast():632`

### public/app/

- **public/app/board.js** (277 linhas) — Quadro e colunas: carregar, desenhar, criar, renomear, mover e excluir
  - `emptyState():13`, `errorState():17`, `skeletonRows():22`, `skeletonBoard():26`, `loadBoard():35`, `renderBoard():58`, `countBadge():85`, `renderColumn():93`, `renameColumnInline():134`, `moveColumn:159`, `deleteColumn():169`, `newColumnDialog():186`, `inlineForm():199`, `renderAddTask():230`, `renderAddColumn():260`
- **public/app/card.js** (236 linhas) — Cartão de tarefa: desenho, menu, renomear, mover, excluir, nova tarefa
  - `patchCard:15`, `renderCard():17`, `cardMenuItems():106`, `cardMenu():126`, `cardContextMenu():129`, `renameCardInline():140`, `moveCardTo:172`, `deleteCard():183`, `newTaskDialog():202`
- **public/app/dnd.js** (123 linhas) — Arrastar e soltar: tarefas e colunas
  - `dragCardId:9`, `placeholder:10`, `dropTarget:11`, `setupCardDrag():12`, `cardAfter():40`, `setupCardDrop():43`, `dragColId:91`, `setupColumnDrag():92`, `init():112`
- **public/app/live.js** (267 linhas) — Tempo real (SSE) e atualização periódica de reserva
  - `live:18`, `stopLive():19`, `connectLive():25`, `readLive():53`, `receiveLive():78`, `liveBusy():91`, `flushLive():96`, `resyncLive():104`, `projectItem:108`, `columnEl:109`, `applyLive():111`, `init():250`
- **public/app/login.js** (86 linhas) — Tela de login e saída
  - `loginEl:11`, `showLogin():12`, `logout():70`, `init():82`
- **public/app/lousa-agent.js** (272 linhas) — Lousa: mostra o agente (MCP) trabalhando. Cada alteração dele chega pelo tempo real com os elementos finais; aqui ela é encenada com cursores "Claude" do próprio Excalidraw (colaboradores remotos): vão até o lugar, desenham a forma crescendo, a seta se estendendo, o texto sendo digitado, e somem depois de um tempo parados. Pedidos com vários elementos são divididos entre até quatro cursores, que desenham ao mesmo tempo. Nada disso entra no desfazer nem é salvo no meio: no fim fica a cena final e quem chamou salva
  - `loadFonts():22`, `createAgentPlayer():31`
- **public/app/main.js** (43 linhas) — Ponto de entrada da interface: liga os módulos na ordem e abre a sessão
  - `startApp():15`
- **public/app/motion.js** (102 linhas) — Movimento: FLIP, entradas e saídas, tarefa viajando entre colunas
  - `reduceMotion:5`, `EASE_OUT:6`, `keyOf:7`, `cardEls:8`, `colEls:9`, `flip():11`, `flipCards:31`, `flipColumns:32`, `animateOut():33`, `staggerIn():38`, `flash():47`, `cardEl:54`, `travelCard():58`, `prevCounts:102`
- **public/app/panel.js** (347 linhas) — Painel de detalhes da tarefa: título, status, descrição, subtarefas e comentários
  - `activePanel:13`, `markActiveCard():14`, `openCard():18`, `openSeq:35`, `richBlock():38`, `renderPanel():44`
- **public/app/projects.js** (85 linhas) — Projetos: selecionar, criar, renomear, excluir
  - `loadProjects():12`, `selectProject():17`, `newProject():26`, `renameProject():38`, `deleteProject():53`, `init():76`
- **public/app/session.js** (62 linhas) — Sessão (access token em memória, refresh token em cookie httpOnly) e cliente da API
  - `session:9`, `clientId:12`, `AuthError:13`, `rawFetch():14`, `applySession():17`, `refreshSession():25`, `api():41`, `safe():58`
- **public/app/sidebar.js** (65 linhas) — Ícones estáticos do layout e barra lateral
  - `setIcon():8`, `setCollapsed():10`, `openDrawer:20`, `closeDrawer:21`, `renderSidebar():22`, `init():41`
- **public/app/state.js** (51 linhas) — Estado da tela, constantes e helpers de domínio
  - `PRIORITIES:4`, `PRIO_LABEL:10`, `SUBTASK_PREVIEW:11`, `COLUMN_PAGE:12`, `columnLimit:13`, `$:15`, `boardEl:16`, `state:17`, `appEl:28`, `columns:30`, `findCard():31`, `replaceCard():38`, `isOverdue:42`, `activeFilterCount:43`, `matches():44`, `prioPill():49`
- **public/app/toolbar.js** (71 linhas) — Topo (busca e botão Novo) e cabeçalho do projeto
  - `searchEl:11`, `searchSeq:12`, `runSearch():14`, `searchTimer:26`, `renderHeader():28`, `clearFilters():37`, `init():47`
- **public/app/whiteboard.js** (240 linhas) — Lousa: whiteboard (Excalidraw) para esboçar ideias, sem vínculo com projetos ou tarefas. O pacote do Excalidraw (React incluso) só é baixado na primeira abertura. A cena é salva sozinha pouco depois de cada mudança; outra aba ou aparelho que salvar avisa pelo tempo real
  - `isLousaOpen:20`, `openLousa():99`, `closeLousa():140`, `lousaUpdated():155`, `lousaAgent():179`, `init():233`

### scripts/

- **scripts/build-lousa.js** (43 linhas) — Gera o pacote da Lousa (Excalidraw + React) em public/vendor/excalidraw/, com as fontes ao lado. O Excalidraw tenta as fontes também numa CDN (esm.sh) como reserva; a CSP do app bloqueia isso e enche o console de avisos, então a reserva passa a apontar para a mesma pasta do pacote
- **scripts/mapa.js** (239 linhas) — Gera o MAP.md: rotas HTTP (com quem chama cada uma), eventos de tempo real, ferramentas do MCP, tabelas do banco e os módulos com o que cada um exporta. Tudo lido do código, sem nada escrito à mão
  - `buildMap():100`
- **scripts/token-mcp.js** (27 linhas) — Gera (ou troca) o token de acesso do MCP e guarda cifrado no banco (AES-256-GCM, chave KANBAN_ENC_KEY do .env). Uso (no servidor): docker exec kanban node scripts/token-mcp.js            -> imprime o token novo (só na saída padrão)
- **scripts/usuario.js** (46 linhas) — Cria ou troca o usuário único do kanban e encerra todas as sessões. Uso (no servidor): docker exec -it kanban node scripts/usuario.js <usuario> A senha é pedida no terminal (sem eco). Sem terminal, é lida da entrada padrão

### server/

- **server/auth.js** (266 linhas) — Autenticação: usuário único, senha com scrypt, JWT HS256 de curta duração e refresh token rotativo. Sem dependências: só node:crypto
  - `ACCESS_TTL:7`, `REFRESH_TTL:8`, `setupAuthSchema():13`, `MCP_TOKEN_PREFIX:41`, `encKey():42`, `encryptSetting():48`, `decryptSetting():54`, `setMcpToken():62`, `loadSecret():73`, `hashPassword():82`, `verifyPassword():87`, `signJwt():99`, `verifyJwt():105`, `createAuth():144`, `setUser():257`
- **server/db.js** (100 linhas) — Banco SQLite: abertura, esquema, migrações e transação
  - `openDb():7`, `seedColumns():92`, `transaction:97`
- **server/http.js** (40 linhas) — Utilitários HTTP: erros, validação de entrada, resposta JSON compactada e cabeçalhos de segurança
  - `PRIORITIES:4`, `str:5`, `isDate:6`, `HttpError:8`, `bad:9`, `notFound:10`, `intId:11`, `sendJson():14`, `securityHeaders():23`, `apiNotFound:33`, `errorHandler():36`
- **server/lousa.js** (301 linhas) — Elementos da Lousa criados e editados pela API (usada pelo MCP): monta elementos do Excalidraw a partir de uma descrição simples, liga setas a formas e mantém as ligações quando algo muda de lugar. O tamanho dos textos é estimado aqui; o navegador que estiver com a Lousa aberta mede de verdade e regrava
  - `TYPES:7`, `sceneIndex():134`, `addElements():141`, `updateElements():201`, `removeElements():274`, `setBackground():299`
- **server/queries.js** (70 linhas) — Consultas compartilhadas pelas rotas e formato dos cards nas respostas
  - `createQueries():14`
- **server/realtime.js** (46 linhas) — Tempo real (SSE): cada alteração feita pela API (app ou MCP) vira um evento para os navegadores conectados. Um processo só, então basta memória. Os últimos eventos ficam guardados para a retomada via Last-Event-ID
  - `createRealtime():5`
- **server/rich.js** (55 linhas) — Validação do texto rico (JSON do Tiptap) no servidor: só nós, marcas e atributos conhecidos. Também aceita texto puro (conteúdo antigo). Devolve { stored, text } ou lança erro de validação
  - `normalizeRich():40`

### server/routes/

- **server/routes/cards.js** (77 linhas) — Tarefas (cards) e subtarefas
  - `cardRoutes():5`
- **server/routes/columns.js** (52 linhas) — Colunas: criar, reordenar, renomear, excluir e mover/reordenar as tarefas de uma coluna
  - `columnRoutes():4`
- **server/routes/comments.js** (32 linhas) — Comentários das tarefas
  - `commentRoutes():5`
- **server/routes/projects.js** (52 linhas) — Projetos: listar, criar (com colunas padrão), renomear, excluir, quadro e busca
  - `projectRoutes():5`
- **server/routes/whiteboard.js** (67 linhas) — Lousa: uma cena do Excalidraw, independente de projetos e tarefas. Guardada inteira (JSON) a cada salvamento. O MCP desenha por /api/whiteboard/elements; cada alteração dele vai pelo tempo real com os elementos tocados, para o navegador mostrar o cursor do agente desenhando
  - `WHITEBOARD_PATH:8`, `whiteboardRoutes():11`

### src/

- **src/excalidraw-entry.js** (21 linhas) — Ponto de entrada do pacote da Lousa (Excalidraw + React), gerado em public/vendor/excalidraw/ por `npm run build`. A interface é JavaScript puro; este módulo só é baixado quando a Lousa é aberta
  - `mountExcalidraw():11`, `serializeAsJSON:8`, `restoreElements:8`, `CaptureUpdateAction:8`
- **src/tiptap-entry.js** (4 linhas) — Ponto de entrada do pacote do Tiptap (gerado em public/vendor/tiptap.js por `npm run build`)
  - `Editor:2`, `generateHTML:2`, `StarterKit:3`, `Placeholder:4`

### test/

- **test/api.test.js** (455 linhas) — Testes de integração da API (node:test, sem dependências). Sobe o servidor com banco temporário
- **test/drafts.test.js** (58 linhas) — Testes do módulo de rascunhos (public/drafts.js) com um localStorage simulado
- **test/mapa.test.js** (10 linhas) — O MAP.md é gerado do código (scripts/mapa.js); este teste falha se ele ficou para trás
- **test/mcp.test.js** (199 linhas) — Testes do servidor MCP: sobe a API com banco temporário e conversa com o mcp.js pelo stdio
- **test/stress.mjs** (93 linhas) — Teste de estresse da API (sem dependências). NÃO rodar contra produção: cria muitos dados. Uso: STRESS_URL=http://127.0.0.1:8091 STRESS_USER=admin STRESS_PASS_FILE=/caminho node test/stress.mjs
