# PRD — Plataforma Pessoal de Automação WhatsApp (Lançamento Meteórico & Disparos 1x1)

**Autor:** `@pm` (Morgan — Product Manager)  
**Versão:** 1.0  
**Data:** 2026-12-04  
**Status:** Aprovado para Arquitetura e Quebra em Stories (`@sm`)  
**Tipo de Produto:** Ferramenta Pessoal / Interna (Single-Tenant, não-SaaS)

---

## 1. Visão Geral e Objetivo

Construir uma plataforma pessoal completa para **automação de grupos de WhatsApp (Lançamento Meteórico e lançamentos)** e **disparos/funis 1x1**, inspirada no **DevZapp (`DevGrupos` + `DevFunil`)**, operando primariamente via **QR Code (`uazapi.dev`)** com camada de abstração preparada para **API Oficial da Meta (Cloud API)** no 1x1.

### Premissas Fundamentais
1. **Uso Pessoal (Single-Tenant):** Sem multi-tenancy, sem gestão de planos/billing, sem onboarding público. Acesso protegido por autenticação de administrador único.
2. **Mobile-First para o Lead:** Os destinatários (leads em grupos e 1x1) usam **celulares (Android e iOS)**. Links do redirector devem abrir direto no app do WhatsApp, e mensagens interativas (botões/enquetes/menus) devem priorizar compatibilidade em smartphones.
3. **Motor Principal (`uazapi.dev`):** Conexão por QR Code / Pair Code para criação e gestão de grupos, `@todos`, mídia, áudios, botões/enquetes e webhooks.
4. **Hospedagem:** **Hostinger VPS (Docker)** para backend, banco, Redis e workers de fila 24/7, com **Cloudflare** opcional na borda (DNS/CDN/Redirector).

---

## 2. Personas e Casos de Uso

| Persona | Descrição | Necessidade Principal |
| :--- | :--- | :--- |
| **Operador / Lançador (Admin)** | Dono da operação (você) | Criar dezenas de grupos em 1 clique, divulgar um único link de captação, agendar toda a sequência do lançamento meteórico e disparar campanhas 1x1 sem banir chips. |
| **Lead (Celular Android/iOS)** | Pessoa que entra no funil via anúncio/página | Clicar no link e entrar imediatamente em um grupo com vaga; receber mensagens claras, áudios e botões/enquetes legíveis no celular. |

---

## 3. Escopo do Produto (MVP vs. Evoluções)

### Fase 1 — MVP (P0): Operação Completa de Lançamento + Disparo 1x1 + Construtor de Funis
1. **Gestão de Instâncias (Chips):**
   - Conectar/desconectar chips via **QR Code** e **Pair Code** (`uazapi.dev`).
   - Monitoramento de status (conectado/desconectado) com alerta visual e notificação em caso de queda.
   - Cadastro opcional de credencial **Meta Cloud API** (para disparos 1x1 oficiais futuros).
2. **Campanhas de Grupos (Lançamento Meteórico):**
   - **Criação em Lote:** Criar $N$ grupos automaticamente (`Nome #01`, `Nome #02`...) já com foto, descrição, regras e permissões configuradas, respeitando delay anti-ban.
   - **Edição em Lote:** Alterar nome, foto, descrição e status (**Abrir Grupo** vs. **Somente Admins**) de todos os grupos da campanha de uma só vez.
   - **Redirector Inteligente (`/g/:slug`):** Link único de captação otimizado para celular (`chat.whatsapp.com/...`) que rotaciona automaticamente para o próximo grupo quando o atual atinge o limite de membros ou cliques configurado, com fallback se todos lotarem.
   - **Agendador de Lançamento:** Agendar mensagens de texto, imagem, vídeo, áudio (PTT), documento, **enquete** e **botões** para todos os grupos da campanha, com opção de **Mencionar Todos (`@todos` / `@all`)** e ações de grupo agendadas (ex.: abrir grupo às 20h, fechar às 21h).
3. **Disparador 1x1 (Comportamento Anti-Ban):**
   - Importação de lista de contatos (CSV/manual) com variáveis dinâmicas (`{{nome}}`, `{{produto}}`).
   - Envio via **Fila com Jitter** (delay aleatório configurável entre mensagens, ex.: 15s a 45s), limite diário por chip, rotação de instâncias e botão **Pausar / Retomar / Cancelar**.
   - Suporte a **Botões Interativos / Carrossel / Enquete** (via Uazapi `/send/menu` e `/send/carousel`) com opção de **Fallback para Menu Numerado (`1, 2, 3`)** para máxima compatibilidade em iOS/Android.
   - Exportação de participantes dos grupos para listas de disparo 1x1.
4. **Construtor de Funis (Estilo DevFunil / BotConversa):**
   - **Editor Visual de Fluxo (Drag & Drop / Blocos):** Montar sequências de conversa 1x1 conectando blocos de:
     - **Conteúdo:** Texto, Áudio (como gravado na hora / PTT), Imagem, Vídeo, PDF.
     - **Interação:** Botões / Enquete / Menu Numerado (aguarda clique ou resposta `1, 2, 3`).
     - **Controle:** Espera/Delay (minutos/horas/dias), Condição (se respondeu / escolheu opção X / possui tag) e Ações (aplicar Tag, encerrar funil).
   - **Gatilhos do Funil:** Iniciar funil por **Disparo em Massa**, **Palavra-chave recebida no WhatsApp** ou **Entrada/Saída em Grupo**.

### Fase 2 — V1.1: Proteção & Recuperação de Vendas
5. **Guardiã Anti-Golpe (Grupos):** Remoção automática de mensagens com links não autorizados, palavras proibidas ou invasores em grupos fechados + **Blacklist / Whitelist** de números.
6. **Webhooks de Checkout:** Receber eventos de Hotmart, Kiwify, Eduzz, Braip, Ticto e Shopify (PIX/boleto pendente, carrinho abandonado, compra aprovada) para disparar os funis criados no Módulo 4.

### Fase 3 — V1.2: Inteligência & CRM
7. **SuperLeads (Ranking de Engajamento):** Pontuação de leads nos grupos por respostas, reações e votos em enquetes, com exportação dos mais quentes para os funis.
8. **Pipeline Kanban:** Visualização dos leads por etapa/tag do funil.

---

## 4. Requisitos Funcionais (MVP)

- **FR-01:** O sistema deve autenticar o usuário administrador via e-mail/senha (JWT/Session segura).
- **FR-02:** O sistema deve permitir cadastrar instâncias da Uazapi (`instance_token` / `admintoken`) e exibir o QR Code atualizado em tempo real até o pareamento.
- **FR-03:** O sistema deve criar múltiplos grupos em fila assíncrona, salvando o `group_jid` (`@g.us`) e o `invite_link` de cada grupo no banco.
- **FR-04:** O endpoint público `/g/:slug` deve responder em `< 100ms`, consultar o grupo ativo com vaga disponível e retornar redirect HTTP `302` para o link de convite do WhatsApp.
- **FR-05:** O sistema deve sincronizar periodicamente (e via webhook) a contagem de participantes de cada grupo para acionar a virada automática no Redirector.
- **FR-06:** O agendador deve executar disparos em grupo e mudanças de configuração (abrir/fechar/renomear) no horário exato configurado (timezone `America/Sao_Paulo`).
- **FR-07:** O editor de mensagens deve suportar texto com variáveis, mídia (upload ou URL), áudio gravado (PTT), enquete, botões (`/send/menu`) e flag `mention_all` (`@todos`).
- **FR-08:** O disparador 1x1 deve enfileirar cada destinatário individualmente no Redis/BullMQ, aplicando delay aleatório `[min_delay, max_delay]` por instância e respeitando estado `paused`.
- **FR-09:** O sistema deve registrar logs de cada envio (sucesso, erro, timestamp, instância usada) para auditoria e reenvio de falhas.
- **FR-10:** O backend deve isolar chamadas WhatsApp atrás de uma interface `WhatsAppProvider`, permitindo adicionar `MetaCloudProvider` no 1x1 sem alterar as filas ou campanhas.
- **FR-11:** O construtor visual de funis deve persistir nós (`FunnelNode`) e conexões (`FunnelEdge`), permitindo executar fluxos com blocos de mensagem, áudio, botões/menu, espera (`delay`) e ramificação condicional por resposta.
- **FR-12:** O motor de funil deve manter o estado da execução por contato (`FunnelExecution`), retomando o fluxo automaticamente quando o webhook da Uazapi receber uma resposta ou clique de botão do lead.

---

## 5. Requisitos Não-Funcionais

- **NFR-01 (Confiabilidade de Filas):** Nenhum disparo agendado ou em lote pode ser perdido em caso de restart do container; jobs devem ser persistidos no Redis.
- **NFR-02 (Performance do Redirector):** A rota `/g/:slug` deve suportar picos de tráfego pago sem consultar a API da Uazapi a cada clique (usar cache em Redis).
- **NFR-03 (Segurança):** Credenciais da Uazapi (`admintoken`, `token`) e Meta API devem ficar criptografadas/protegidas via variáveis de ambiente no servidor, nunca expostas no frontend.
- **NFR-04 (Portabilidade):** Toda a aplicação deve subir via `docker compose up -d` em uma VPS Ubuntu (Hostinger).

---

## 6. Épicos Planejados (Para quebra em Stories pelo `@sm`)

- **Epic 1 — Fundação, Auth & Conexão Uazapi:** Setup do projeto, Docker, banco PostgreSQL, login admin, CRUD de instâncias e tela de QR Code + Webhooks.
- **Epic 2 — Campanhas de Grupos & Redirector Mobile-First:** Criação/edição de grupos em lote, sincronização de membros e serviço de Redirector `/g/:slug` com cache Redis.
- **Epic 3 — Agendador de Lançamento Meteórico:** Cronograma de mensagens (texto, mídia, áudio, enquete, botões, `@todos`) e ações agendadas de grupo (abrir/fechar/renomear).
- **Epic 4 — Disparador 1x1 Anti-Ban & Provider Abstraction:** Importação CSV, extração de leads de grupos, fila BullMQ com jitter/rotação de chips, fallback de botões e interface `WhatsAppProvider`.
- **Epic 5 — Construtor Visual de Funis (Motor de Fluxo 1x1):** Editor visual (React Flow), motor de execução assíncrono (`FunnelExecution`), espera/delay, captura de resposta/botão via webhook e gatilhos por palavra-chave ou entrada em grupo.
- **Epic 6 — Guardiã Anti-Golpe & Webhooks de Checkout (V1.1):** Regras de moderação em grupos e gatilhos Hotmart/Kiwify/Eduzz conectados aos funis.

---
— *Morgan, planejando o futuro 📊*
