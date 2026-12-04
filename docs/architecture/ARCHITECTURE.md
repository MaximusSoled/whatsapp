# Arquitetura do Sistema — Plataforma Pessoal de Automação WhatsApp

**Autora:** `@architect` (Aria — System Architect)  
**Versão:** 1.0  
**Data:** 2026-12-04  
**Referência:** [PRD.md](file:///home/antigravity/MaximusSoled/whatsapp/docs/prd/PRD.md)

---

## 1. Decisões Arquiteturais Principais

1. **Arquitetura Monorepo Modular (Single-Tenant):**
   - **Frontend:** Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui (painel responsivo e rápido).
   - **Backend API + Workers:** Node.js 22 + Fastify (ou NestJS/Express TS) + **BullMQ** (filas persistentes e agendamentos) rodando no mesmo ecossistema Docker.
   - **Banco de Dados:** **PostgreSQL 16** com **Prisma ORM** (ou Drizzle) para dados relacionais (campanhas, grupos, leads, agendamentos, logs).
   - **Cache & Filas:** **Redis 7** (obrigatório para BullMQ, rate-limiting por chip e cache ultra-rápido do Redirector `/g/:slug`).
2. **Infraestrutura Alvo (Hostinger VPS + Cloudflare Opcional):**
   - **Hostinger VPS (KVM 1 ou KVM 2):** Roda todos os containers via `docker-compose` (ou gerenciador como Coolify / EasyPanel) com Reverse Proxy (Caddy/Traefik/Nginx + SSL automático).
   - **Cloudflare (Opcional na borda):** DNS + SSL + Cache/WAF na frente da VPS, protegendo o domínio contra picos de tráfego nos links de lançamento.
3. **Abstração de Provider (`WhatsAppProvider`):**
   - `UazapiProvider` (Principal): Implementa conexão QR Code, grupos, `@todos`, mídia, enquetes, `/send/menu` (botões/carrossel) e `/send/request-payment`.
   - `MetaCloudProvider` (Secundário/Futuro — apenas 1x1): Implementa envio de templates e botões nativos oficiais da Meta.
4. **Foco Mobile (Android/iOS):**
   - Redirector `/g/:slug` faz `302 Found` direto para `https://chat.whatsapp.com/<inviteCode>` (que o Android/iOS intercepta nativamente via Universal Links / App Links) sem página intermediária pesada.
   - Mensagens interativas no QR Code oferecem modo **"Botões Uazapi"** e modo **"Fallback Seguro (Enquete ou Menu 1/2/3)"** para evitar falhas de renderização em versões específicas de iOS/Android.

---

## 2. Diagrama de Arquitetura

```mermaid
flowchart LR
    Lead["📱 Lead (Android/iOS)"] -->|"Clique /g/lancamento"| CF["☁️ Cloudflare DNS/CDN"]
    Admin["👤 Admin (Você)"] -->|"Painel Web"| CF
    CF --> Proxy["🔀 Reverse Proxy (HTTPS)"]

    subgraph VPS["🖥️ Hostinger VPS (Docker Compose)"]
        Proxy --> Web["Next.js Frontend"]
        Proxy --> API["Node.js API + Redirector"]
        API <--> PG[("PostgreSQL 16")]
        API <--> Redis[("Redis 7")]
        Worker["⚙️ BullMQ Workers\n(Grupos, Agendador, 1x1 Anti-Ban)"] <--> Redis
        Worker <--> PG
    end

    API -->|"QR Code / Sync"| Uazapi["🔌 Uazapi.dev"]
    Worker -->|"Envio Grupos & 1x1"| Uazapi
    Uazapi -->|"Webhooks (Eventos/Status)"| API
    Worker -.->|"1x1 Oficial (Opcional)"| Meta["🟢 Meta Cloud API"]
```

---

## 3. Estrutura de Diretórios Sugerida

```text
whatsapp/
├── apps/
│   ├── web/                  # Next.js (Painel Admin)
│   └── api/                  # Node.js + Fastify + BullMQ Workers + Redirector
│       ├── src/
│       │   ├── modules/
│       │   │   ├── auth/         # Login Admin único
│       │   │   ├── instances/    # Conexão QR Code, Pair Code, Healthcheck
│       │   │   ├── campaigns/    # Lançamento Meteórico & Lote de Grupos
│       │   │   ├── redirector/   # Rota pública /g/:slug (Redis-cached)
│       │   │   ├── scheduler/    # Agendamento de mensagens e ações de grupo
│       │   │   ├── broadcasts/   # Disparador 1x1, CSV, rotação de chips
│       │   │   └── webhooks/     # Receptor Uazapi & Checkouts (Hotmart/Kiwify)
│       │   ├── providers/
│       │   │   ├── whatsapp-provider.interface.ts
│       │   │   ├── uazapi.provider.ts
│       │   │   └── meta-cloud.provider.ts
│       │   └── queues/           # Filas BullMQ (group-ops, scheduler, blast-1x1)
│       └── prisma/
│           └── schema.prisma
├── docker-compose.yml
├── .env.example
└── docs/
    ├── analysis/
    ├── prd/
    └── architecture/
```

---

## 4. Modelo de Dados (Core Entities)

```mermaid
erDiagram
    INSTANCE ||--o{ CAMPAIGN : "gerencia"
    INSTANCE ||--o{ BROADCAST : "dispara"
    CAMPAIGN ||--o{ WHATSAPP_GROUP : "contém"
    CAMPAIGN ||--o{ SCHEDULED_ACTION : "agenda"
    CAMPAIGN ||--o{ REDIRECT_LINK : "expõe"
    BROADCAST ||--o{ BROADCAST_ITEM : "enfileira"
    CONTACT ||--o{ BROADCAST_ITEM : "recebe"
    FUNNEL ||--o{ FUNNEL_NODE : "compõe"
    FUNNEL ||--o{ FUNNEL_EXECUTION : "executa"
    CONTACT ||--o{ FUNNEL_EXECUTION : "percorre"

    INSTANCE {
        uuid id PK
        string name
        string provider "uazapi | meta_cloud"
        string phone_number
        string status "connected | disconnected | qr_pending"
        string api_token_enc
        int daily_limit
        timestamp last_seen_at
    }

    CAMPAIGN {
        uuid id PK
        string name
        uuid instance_id FK
        string status "draft | active | finished"
        int max_members_per_group
        timestamp created_at
    }

    WHATSAPP_GROUP {
        uuid id PK
        uuid campaign_id FK
        string group_jid "@g.us"
        string name
        string invite_url
        int member_count
        int click_count
        boolean is_full
        boolean is_closed
        int sort_order
    }

    REDIRECT_LINK {
        uuid id PK
        uuid campaign_id FK
        string slug UK
        string fallback_url
        int total_clicks
        boolean active
    }

    SCHEDULED_ACTION {
        uuid id PK
        uuid campaign_id FK
        string action_type "send_message | open_group | close_group | update_meta"
        jsonb payload "text, mediaUrl, menu/buttons, mentionAll"
        timestamp scheduled_for
        string status "pending | processing | done | failed"
    }

    BROADCAST {
        uuid id PK
        string name
        string status "draft | running | paused | completed"
        int min_delay_sec
        int max_delay_sec
        jsonb message_payload
    }

    BROADCAST_ITEM {
        uuid id PK
        uuid broadcast_id FK
        uuid contact_id FK
        uuid instance_id FK
        string status "queued | sent | failed"
        string error_message
        timestamp sent_at
    }
```

---

## 5. Fluxos Críticos de Engenharia

### 5.1. Redirector de Grupos (`GET /g/:slug`)
1. Recebe o clique do lead (mobile) → busca no **Redis** a chave `redirect:{slug}` (contém lista ordenada de `{ groupId, inviteUrl, memberCount, maxMembers, clickCount }`).
2. Seleciona o primeiro grupo com `is_full = false` e `memberCount < maxMembers`.
3. Incrementa `clickCount` atomicamente no Redis (`INCR`) e envia evento assíncrono para persistir métrica no Postgres.
4. Retorna `302 Found` para `https://chat.whatsapp.com/...` em `< 20ms`.
5. Um job em background sincroniza `memberCount` real via Uazapi periodicamente (e via webhook `participant.join`) e atualiza o cache no Redis; quando o grupo enche, marca `is_full = true` e o próximo clique já cai no grupo seguinte.

### 5.2. Motor Anti-Ban no Disparador 1x1 (`BullMQ`)
- Cada campanha 1x1 cria jobs individuais na fila `blast-1x1`.
- **Rate Limiting & Jitter:** Antes de enviar o próximo item da instância $X$, o worker calcula um atraso aleatório `random(min_delay_sec, max_delay_sec)` e verifica se a instância não atingiu o `daily_limit`.
- **Rotação de Chips:** Se o disparo usar múltiplas instâncias conectadas, o scheduler distribui os contatos em round-robin entre os chips saudáveis.
- **Pausa Instantânea:** Ao clicar em "Pausar", a flag no Redis/Postgres muda para `paused`; o worker interrompe o consumo dos próximos jobs daquela campanha sem perder o progresso.

### 5.3. Botões Interativos e Fallback Mobile
- No envio via `UazapiProvider`:
  - `mode = 'native_buttons'`: chama `/send/menu` ou `/send/carousel` (botões `REPLY`, `COPY`, `CALL`) ou `/send/request-payment` (PIX).
  - `mode = 'poll'`: envia enquete nativa do WhatsApp (funciona 100% em grupos e 1x1 no Android/iOS).
  - `mode = 'text_menu'`: converte as opções em menu numerado (`1️⃣ ... 2️⃣ ...`) caso queira zero risco de incompatibilidade no QR Code.

---

## 6. Plano de Deploy (Hostinger VPS)

1. **Provisionamento:** VPS KVM 1 ou KVM 2 (Ubuntu 24.04) + Docker + Docker Compose (opcionalmente gerenciar via **Coolify** ou **EasyPanel** para ter SSL automático e deploy via `git push`).
2. **Containers (`docker-compose.yml`):**
   - `web` (Next.js)
   - `api` (Fastify + Redirector + Webhooks)
   - `worker` (BullMQ Workers isolados para não travar a API)
   - `postgres` (Volume persistente)
   - `redis` (Append-only `AOF` ativado para não perder filas em restart)
3. **Storage de Mídia:** Armazenamento local em volume Docker (`/uploads` servido via Nginx/API) ou **Cloudflare R2** (10 GB grátis, sem taxa de egress) para hospedar imagens, vídeos e áudios dos disparos.

---
— *Aria, arquitetando o futuro 🏗️*
