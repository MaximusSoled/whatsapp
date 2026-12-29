# DECISIONS.md — Fonte Única de Verdade (ZapLaunch)

> Documento vivo de decisões de produto, UX/UI, arquitetura e restrições definidas pelo dono do projeto.
> **Todo agente ou desenvolvedor DEVE ler este arquivo antes de sugerir ou executar qualquer alteração.**
>
> **Última atualização:** 2026-12-27

---

## 1. Regras Inegociáveis ("NÃO FAZER" / Proibido)

| ID | Regra | Motivo / Contexto |
| --- | --- | --- |
| **NO-01** | **NÃO criar ou reintroduzir `Playbook` em `apps/web/src/`** | O usuário pediu pesquisa de lançamento pago/gratuito apenas como referência de poder da ferramenta — não quer nenhum playbook na interface. |
| **NO-02** | **NÃO usar classes Tailwind `purple-*`, `violet-*`, `fuchsia-*` ou `pink-*`** | Identidade visual oficial é **Obsidian dark + emerald** (com acentos neutros/funcionais: `zinc`, `emerald`, `amber`, `rose`, `sky`, `cyan`, `teal`, `orange`). |
| **NO-03** | **NUNCA enviar `mentions: 'all'` na Evolution API v2** | Quebra a exibição de mensagens no WhatsApp Web. |
| **NO-04** | **NUNCA adicionar chips reservas/admins automaticamente sem seleção explícita** | `backupInstanceIds` deve iniciar `[]` por padrão. O usuário pode ter chips de outros projetos que não são admins da campanha. |
| **NO-05** | **NÃO conectar cards automaticamente ao clicar em "Adicionar Bloco" no editor de fluxos** | O usuário quer controle manual das conexões arrastando das bolinhas e desconectando com o botão direito na linha. |
| **NO-06** | **NÃO abrir o menu lateral direito automaticamente ao carregar o editor de fluxos** | Ele só deve abrir quando o usuário clicar em um card (ou no botão *Testar* / ícone de toggle). |
| **NO-07** | **NÃO fazer fallback silencioso entre `replied` e `timeout` em `resolveNextNodeId`** | Se um handle específico não estiver conectado, retornar `null` — nunca rotear lead silencioso pelo caminho oposto. |
| **NO-08** | **NÃO fazer alterações destrutivas no Prisma** | Migrations sempre aditivas; preferir reaproveitar campos JSON quando fizer sentido sem migration. |
| **NO-09** | **NÃO alterar, pausar ou apagar campanhas/funis reais do usuário sem pedido explícito** | Preservar `Meteórico Maximus 21D`, `Jornada X1 90 Dias — Interativa & Score`, `Jornada Anual X1 (365D) — Interativa, Links & PIX`, `tete`, etc. |
| **NO-10** | **NÃO imprimir ou expor credenciais, tokens ou senhas** | Variáveis como `ZAP_ADMIN_EMAIL` / `ZAP_ADMIN_PASSWORD` e tokens em `/opt/antigravity/tokens` nunca devem aparecer em logs ou chat. |
| **NO-11** | **NÃO remover ou quebrar endpoints `/api/external/*`** | Usados por integrações externas. |
| **NO-12** | **NÃO encher a UI de abas/formulários manuais burocráticos** | Simplificar a experiência mantendo o motor de automação poderoso para casos complexos. |
| **NO-13** | **NÃO expor jargões de programador, slugs técnicos ou IDs internos na UI** | Usar sempre linguagem simples e humana em PT-BR: **`Campanha`** (não `Smart Link`/`/g/...`), **`Horário`** (não `Timer`), **`Áudio`** (não `PTT`), **`Modelos salvos`** (não `presets`), **`Ritmo de envio`** (não `anti-ban`), **`Enviar para`** (não `filtro`), e nunca exibir `NO-XX`/`MUST-XX`/`ID - LINK`/`tag:` na interface. Links técnicos aparecem só como ação secundária (ex.: `Copiar link`). |

---

## 2. Padrões Obrigatórios ("DEVE TER")

### Campanhas & Smart Links (`/g/:slug`)
- **MUST-01:** Ao criar um link automático de grupos (**Novo Lançamento**), é **obrigatório** configurar **nome do grupo**, **foto** e **descrição**.
- **MUST-02:** Na tela de carregamento/espera e erro do `/g/:slug`, exibir apenas a **foto**, **nome limpo** (sem `#01`, `#20`, etc.) e **descrição** do grupo.
- **MUST-03:** Auto-escala inteligente de novos grupos (`#02`, `#03`...) ao atingir limite de membros/cliques com trava Redis, `maxAutoGroups` e chips reservas explicitamente selecionados (`backupInstanceIds`).

### Editor de Fluxos X1 (`/funnels/[id]`)
- **MUST-04:** Menu lateral direito abre **somente ao clicar em um card**, fecha ao clicar fora no canvas (`onPaneClick`) e possui botão explícito **`X`** para fechar.
- **MUST-05:** Bolinha verde padrão de saída (`source`) fica posicionada no **topo** do card (`!top-6`), para nunca sobrepor `Respondeu` e `Sem resposta` quando **"Aguardar resposta"** estiver marcado.
- **MUST-06:** Clicar com o **botão direito** em qualquer linha de conexão abre menu de contexto com opção **"Desconectar"** (além de `interactionWidth={24}`).
- **MUST-07:** Paleta de blocos deve manter a opção **"Fim do Fluxo"** (`end`), sem handle de saída, com encerramento imediato no backend (`completeFunnelExecution`) e no simulador.
- **MUST-08:** Suportar jornadas longas (até 365 dias / 1 ano): `stepCount` de segurança `>= 250`, atalhos de espera (`3d`, `7d`, `14d`, `30d`, `60d`, `90d`, `180d`, `365d`), preview de `add_lead_score` / `set_temperature` nos cards CRM e simulador com `guard >= 80`.

### Lead Score, Pesquisas & Disparos 1x1
- **MUST-09:** Pesquisas públicas (`/p/[slug]`) vinculadas ao WhatsApp do lead com **Lead Score 360°** e temperatura (`hot`/`warm`/`cold`) integrados ao CRM, filtros do disparador 1x1 e gatilhos/condições/ações dos funis.
- **MUST-10:** **Disparos 1x1** devem registrar **Objetivo**, **Origem do Público** (`audienceLabel`), **Observação/Meta** opcional, **Taxa de Interação real** (`message_received` após `sentAt`), modal **"Ver detalhes"** com filtros e retargeting em 1 clique.

### Operação & Comunicação
- **MUST-11:** Responder sempre de forma concisa em **Português do Brasil**, com links `file://` clicáveis e resultados exatos de testes/CI/smoke checks.
- **MUST-12:** Toda mudança enviada para `main` deve passar por `typecheck`, testes da API, `next build`, GitHub Actions (`CI Quality & Security Gate` + `Deploy ZapLaunch to Hostinger VPS`) e smoke checks em `https://api.fluxohub.tech/health` e `https://zap.fluxohub.tech/login`.
- **MUST-13:** Usar o agente **`decisions-guardian`** (`.agents/decisions-guardian.md`) como padrão para auditar o pedido do usuário + a proposta da IA contra este documento antes de executar ou sugerir alterações, corrigindo qualquer violação (`NO-XX`/`MUST-XX`) e atualizando este arquivo quando o usuário definir ou alterar regras.
- **MUST-14:** Suportar menção de todos (**`@todos` / `mentionAll`**) nas automações de grupo de lançamento (agendamentos de campanha e `group_action` no funil), usando **exclusivamente** o campo oficial `mentionsEveryOne: true` na Evolution API v2 (somente em grupos `@g.us`), nunca enviando `mentions: 'all'` (`NO-03`).
- **MUST-15:** Links rastreados por lead usam preferencialmente o **encurtador nativo `GET /l/:code`** (tabela aditiva `ShortLink`, código base62 de 7 chars via `crypto.randomBytes`, `clickCount`/`lastClickAt`, proxy `handle /l/*` no `Caddyfile`, header `Cache-Control: no-store` e filtro de bots de preview do WhatsApp/Meta), mantendo `GET /api/track-link` (HMAC com subchave derivada de `jwtSecret`) ativo para compatibilidade retroativa e fallback. Validação estrita de destino `http`/`https`, registro em `LeadEvent` `link_click` e `customFields.clickedLinks`, gatilho `link_clicked` com dedupe de 60s, condições `clicked_link` e `replied_ever` + bloco `pix` no padrão seguro de 2 mensagens para Evolution API v2 (contexto + chave isolada para cópia em 1 toque). Formulários internos (`/p/[slug]`) são confirmados via `survey_completed`; formulários externos exigem webhook/callback para confirmar envio (link rastreado confirma clique + horário + histórico).
- **MUST-16:** **Projetos / Clientes Isolados (Fase 1, estilo SellFlux):** tabela aditiva `Project` (`name`, `slug`, `color`, `isDefault`) + `projectId` opcional (`onDelete: SetNull`) em `Instance`, `Campaign` (pesquisas incluídas), `Contact`, `Broadcast`, `Funnel` e `ShortLink`, com bootstrap/backfill idempotente para o projeto padrão **`Principal`**. Seletor compacto de Cliente/Projeto no topo da sidebar (sem trocar de login, enviando header `x-project-id`), validação estrita de UUID (`400` se inválido; fallback para `Principal` apenas quando o header não for informado), isolamento de `backupInstanceIds` por projeto (`NO-04`), retrocompatibilidade de `/api/external/*` com fallback para `Principal` (`NO-11`) e preservação integral das rotas públicas (`/g/:slug`, `/p/:slug`, `/l/:code`) e webhooks sem exigir `x-project-id`. `Contact.phone @unique` permanece global na Fase 1 (aviso amigável em PT-BR se já existir em outro projeto).
- **MUST-17:** **Agendamentos de Grupo Evoluídos (P1+P2+P3, zero migration Prisma `NO-08`):** semáforo compacto `[fila | ok | erro]` direto em cada card (+ estado esmaecido quando `0 grupos` alvo); `expiresAt` em `ScheduledAction.payload` ("Não enviar se atrasar depois de...", marcando `failed` com `expired: true` em vez de enviar mensagem vencida); multi-bloco sequencial retrocompatível `payload.blocks[]` (até 8 blocos com atraso curto `1..15s` e `mentionsEveryOne: true` só em `@g.us` `NO-03`/`MUST-14`); barra compacta de saúde operacional na campanha (`envios/min` + `chips online` estritamente do projeto ativo `MUST-16`/`NO-04`); contador `XX/100` + aviso explícito de preservação automática de `#01/#02` no `GroupIdentityDrawer`; botões rápidos **Duplicar / Reexecutar falhos** no header do drawer (com *backdrop blur*, `Esc`/clique fora e sem disparo imediato acidental); e alternância **`Lista | Raias`** com card unificado sem fios espaguete e sem tocar no editor X1 (`/funnels/[id]`, `NO-05`/`NO-06`/`MUST-04`).
- **MUST-18:** **Áudio sempre como mensagem de voz nativa (gravada na hora):** todo áudio vinculado (gravado, arquivo ou link) em automações de grupo, funis X1 ou disparos 1x1 **DEVE** ser enviado obrigatoriamente como mensagem de voz nativa (gravada na hora / `ptt`), como padrão fixo e **sem opção/toggle** na interface para enviar como arquivo de áudio comum.
- **MUST-19:** **Visão `Fluxo` de Grupos (`Lista | Raias | Fluxo`) + Ponte Grupo ↔ `/l/:code` ↔ Checkout ↔ X1:** no painel de campanha (sem alterar `/funnels/[id]`, `NO-05`/`NO-06`/`MUST-04`..`MUST-08`), manter card `Horário` separado da ação ligado à `Campanha`, curvas Bézier suaves, zoom-out até `12%` (`0.12`), wheel pan/`Ctrl+wheel` zoom, `ObsidianSelect`, puxador vertical `↕` centralizado, ordem visual `Principal → 1º → 2º → 3º reserva` (apenas chips explícitos, `NO-04`), campo aditivo `ShortLink.metadata`, reescrita automática de links externos nos grupos (sem duplo encurtamento), página opcional de confirmação do WhatsApp em `/l/:code` + `POST /l/:code/confirm` (proteção cross-project), votos de enquete em `@g.us` via Redis `poll_ctx:<msgId>` (TTL 14d, validação estrita `choices`), `quietHours` opcional no bloco `start` ("Horário permitido para envio", desligado por padrão), botão **"Criar acompanhamento de checkout"** (ramos explícitos `comprou`/`não comprou` sem fallback silencioso, `NO-07`) e convite opcional pós-compra para grupo de alunas no mesmo `projectId`.
- **MUST-20:** **Exclusão por `comprador` e etiquetas bloqueadas nos fluxos X1:** campos aditivos `excludeBuyers` e `excludeTags` no JSON `data` do bloco `start` (sem migration, `NO-08`), com selo visual no card `INÍCIO` do canvas, botões rápidos de 1 clique (`comprador`, `reembolso`, `assinatura-cancelada`, `vip`), linguagem simples `etiqueta`/`etiquetas` (`NO-13`) e validação tanto na **entrada** (`startFunnelExecution`) quanto com leitura fresca do banco **antes de cada envio** (`stepFunnelExecution`), encerrando como `canceled` + `LeadEvent` (`funnel_skipped`) sem fallback silencioso (`NO-07`). **Dependência de checkout em runtime:** quando `excludeBuyers` estiver ativo, a UI **DEVE** consultar `/api/integrations` em tempo de execução (sem persistir `checkoutConnected` no banco e diferenciando `loading`/`erro` de lista vazia), exibindo alerta âmbar com link direto para `/integrations` se nenhuma plataforma de pagamento estiver conectada (lembrando que a etiqueta também pode ser aplicada manualmente/em fluxo) ou confirmação verde com o nome público das plataformas ativas (`NO-10`).
- **MUST-21:** **Canvas Full-Screen de Grupos (`/campaigns/[id]/canvas`) + tela hub `/campaigns`:** espelhando o fluxo X1 (`/funnels` → `/funnels/[id]`), `/campaigns` atua como a tela anterior com o **mesmo padrão visual de pastas + pílulas de filtro + tabela limpa** de `/funnels`: coluna esquerda `PASTAS / CAMPANHAS` (usando `autoProvisionConfig.folder` sem migration `NO-08` e pastas locais escopadas por `projectId` `MUST-16`), pílulas `Todos | Ativos | Rascunho | Encerrados | Grupos do WhatsApp`, busca, tabela (`STATUS | LANÇAMENTO | PASTA | GRUPOS & ESCALA | AÇÕES`) com switch real (confirmação ao reativar encerrada/excluir `NO-09`), `ObsidianSelect` de pasta com merge seguro, nome humano em primeiro plano + `Copiar link` secundário (`NO-13`), **`Canvas ↗`** e **`Painel`**, preservando `+ Novo Lançamento` (`MUST-01`, `NO-04`, `slugTouched`) e a aba `Grupos do WhatsApp`. Abre a rota standalone **`/campaigns/[id]/canvas`** (fora de `(dashboard)`, sem sidebar, coberta por `/campaigns/:path*` no `middleware.ts` e envolvida por `ProjectProvider` `MUST-16`). Layout visual e funcional fiel ao protótipo aprovado (`canvas_grupos_sellflux_prototipo.html`): rail esquerda estreita (`82–90px`) com seções `ORIGEM`, `AGENDA`, `DISPAROS`, `EXTRAS` + botão verde fixo **`GERENCIAR GRUPOS`**, nós icônicos compactos `54×54px` com bolinhas `○→○` (arrastar conecta / botão direito `Desconectar`), sublabel e semáforo real `[fila | ok | erro]`, pills `DIA X · DD/MM` (botão direito `Duplicar dia (+1 dia)` sem duplicar a campanha), notas locais, curvas Bézier cinza-prata (`#d4d4d8`/`#e4e4e7`) com hover verde, estado esmaecido honesto quando desconectado/pausado (`NO-07`), `Desfazer` (`Ctrl+Z`, ignorando inputs/textareas), topbar compacta com `Buscar` (`Ctrl+K`), `-1d/+1d` e `Enviar agora` com confirmação (`NO-09`), `Auto-organizar` e slide-over `Eventos` com backdrop blur (dados sanitizados, `NO-10`). **Paridade completa (7 itens, zero migration `NO-08`):** modais calmos separados de 1 coluna com blur (`ScheduleTimerModal` no ícone `Horário` e composer centrado com botão de olho `Prévia | Editar` sem data/hora duplicados no `canvasOnly`), agendamento relativo (`scheduleMode`/`relativeToId` com proteção contra ciclo + recálculo em cascata dos filhos pendentes) + `weekdays` em BRT (`UTC-3`) + `"Enviar para"` (`inherit`/`only_open`/`only_first` determinístico por `sortOrder`/`paused`), player de áudio com barras de onda clicáveis e duração (`MUST-18`, limpeza ao desmontar), edição/ordem (`↑`/`↓`/remover/adicionar) dos números reservas direto em `CampaignGroupsTab` (somente projeto ativo, opt-in `NO-04`), reenquadramento automático no topo ao filtrar uma fase, e persistência server-side `autoProvisionConfig.canvasState` (`GET/PUT /api/campaigns/:id/canvas-state`, preservada em `PATCH /api/campaigns/:id`) sincronizando `payload.disconnected` real e BullMQ apenas em ações `pending` (`NO-07`/`NO-09`). Zero IDs técnicos (`NO-13`), zero auto-conexão ao soltar (`NO-05`), drawers fechados no load (`NO-06`) e movimento livre `x/y` (incluindo negativos).

---

## 3. Lembretes Ativos & Pendências

- **PEND-01 — Plano WhatsApp Dual-API (Meta Cloud Oficial + Não Oficial):**
  - Salvo no artefato `whatsapp_dual_api_plan.md`.
  - Sempre lembrar brevemente o usuário até que as 3 decisões abertas sejam aprovadas:
    1. Fase 1 vs Fase 2 para Embedded Signup;
    2. Fallback da janela de 24h (opção A vs B);
    3. Auto-pausa em `smb_message_echoes` (Coexistence).

---

## 4. Bugs Já Resolvidos (Não Regredir)

| Commit | Problema | Solução aplicada |
| --- | --- | --- |
| `17979b4` | Erros Zod apareciam como `[object Object]` | Formatação legível em `apps/web/src/lib/api.ts`. |
| `56dff81` | Truncamento de slug em campanhas / UUID inválido dando 500 | `slugTouched` em `campaigns/page.tsx` e `P2023 -> 400` em `server.ts`. |
| `134c2a2` | `/g/:slug` sem foto/descrição e mostrando `#01`/`#20` | Campos obrigatórios no cadastro e strip de `#NN` na tela pública. |
| `010cfc8` | `surveyResponses` em array não gerava variáveis no funil | Parser de array + `{{pesquisa_<id>}}` + fallback `{{var\|default}}` em `funnel-engine.ts`. |
| `c368f1f` | `/g/tete` travado em "Preparando sua vaga..." | Evolution v2 `connectionState` omite `owner`; fallback em `fetchInstances` + self-heal de `phoneNumber`. |
| `c9c4cf4` | Drawer sempre aberto, bolinhas sobrepostas, sem desconectar linha, sem bloco fim | `inspectorOpen: false`, `onPaneClick`, botão `X`, handle verde em `!top-6`, menu direito `Desconectar` e bloco `end`. |
| `922825c` | `timeout` cruzando para `replied` + limite de 100 passos | `resolveNextNodeId` retorna `null` se handle exato não existir; `stepCount` -> `250`; simulador -> `80`. |
| `46e1340` | Disparos sem objetivo, origem ou rastreio de interação | Metadados em `messagePayload` + cruzamento `LeadEvent` (`message_received`) + modal de detalhes. |
| `2026-12-27` | Fallback silencioso para `outgoing[0]` em `condition`/`randomizer` quando handle alvo não está conectado (`NO-07`) | `resolveNextNodeId` retorna `null` em vez de rotear pelo primeiro edge arbitrário. |
| `ad5ce0e` | Votos de enquete (`pollUpdateMessage` / `pollUpdates`) descartados na Evolution API v2.3.8 | Confirmado ao vivo: `vote.selectedOptions` chega como **`string[]`** (não `[{ name }]`). Corrigido em `evolution.webhook.ts` (aceita string ou `{ name }` validado contra `lastPoll.choices`), além de `MESSAGES_UPDATE` (`syncWebhook`), `fromMe` em `messages.update`, `data` em array, lookup por `pollMsgId` e fallback criptográfico `poll-crypto.ts` (união PN/LID). |
| `link-bot` | Falso clique `userAgent: "node"` gerado pelo fetch de preview da Evolution API logo no envio do link (`MUST-15`) | Filtro `^node(\/|\s|$)|undici` em `PREVIEW_BOT_REGEX` de `link-tracker.ts`. |
| `8cd45fb-fix` | Dados legados ficaram ocultos após deploy `MUST-16` porque API subia antes do `prisma db push` criar `projects`/`project_id` | Backfill single-flight lazy em `ensureDefaultProjectAndBackfill()` (chamado em `GET /api/projects` e `resolveRequestProject`, reseta em erro) + `UPDATE ... WHERE project_id IS NULL` idempotente no `deploy.yml` após `prisma db push`. |
| `2026-12-28` | `checkout.webhook.ts` cancelava todos os funis sem filtrar `projectId`/`productFilter`, criava contato sem `projectId` e descartava abandono sem telefone; `triggerFunnelsByEvent()` sem escopo de `projectId`/`campaignId`; `comprador` levava despedida/`-10` pts ao sair do grupo; `audio` separado de `ptt` no backend | Isolamento `projectId` + `shouldCancelFunnelOnCheckoutEvent()` + fallback por `email` no mesmo projeto (`checkout.webhook.ts`), escopo `projectId`/`campaignId` em `triggerFunnelsByEvent()` e `group_action`, supressão de `goodbyeMessage` e penalidade `-10` para `comprador` (`evolution.webhook.ts` + `tracking.service.ts`), coerção obrigatória `audio -> ptt` em `scheduler-enhancements.ts`, `scheduler.routes.ts`, `broadcasts.routes.ts`, `workers.ts` e `funnel-engine.ts` (`MUST-18`). |
| `2026-12-29` | Popup `FunnelBlockPalette` cortava `CRM & Ações` e `Grupos & API` abaixo da dobra em `max-h-[72vh]` (fazendo o bloco de adicionar/remover etiquetas parecer ausente) + texto `"áudio PTT"` (`NO-13`) | Grade compacta 3 colunas (`w-[min(820px,calc(100vw-2rem))]`, `max-h-[82vh]`, `overflow-y-auto` para telas baixas), rótulo claro **`Etiquetas & Ações CRM`** (`"Adicionar ou remover etiqueta, pontuação, temperatura e etapa"`) e remoção de `"PTT"`/`"tag"` nas descrições visíveis de `funnel-catalog.ts`. |

---

## 5. Como Atualizar Este Documento

Sempre que o usuário disser algo como:
- *"não quero mais X"* → adicionar em **1. Regras Inegociáveis (`NO-XX`)**.
- *"sempre faça Y"* / *"tem que ter Z"* → adicionar em **2. Padrões Obrigatórios (`MUST-XX`)**.
- *"guarda esse plano e sempre me lembra"* → adicionar em **3. Lembretes Ativos (`PEND-XX`)**.
- *"corrigiu um bug que não pode voltar"* → registrar em **4. Bugs Já Resolvidos**.

Manter itens curtos, objetivos e acionáveis — nunca transformar este arquivo em um texto longo e difuso.
