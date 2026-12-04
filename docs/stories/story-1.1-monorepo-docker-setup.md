# Story 1.1: Fundação do Monorepo, Docker Compose & Banco de Dados

**Epic:** Epic 1 — Fundação, Auth & Conexão Uazapi  
**Status:** Ready for Dev  
**Responsável:** `@dev`  
**Referências:** [ARCHITECTURE.md](file:///home/antigravity/MaximusSoled/whatsapp/docs/architecture/ARCHITECTURE.md), [PRD.md](file:///home/antigravity/MaximusSoled/whatsapp/docs/prd/PRD.md)

---

## Objetivo
Inicializar a estrutura do monorepo (`apps/api` e `apps/web`), configurar `docker-compose.yml` para rodar PostgreSQL 16 + Redis 7 localmente e na VPS Hostinger, e criar o schema inicial do Prisma ORM com as entidades principais.

---

## Critérios de Aceite (Acceptance Criteria)
- [x] Monorepo estruturado com `package.json` raiz (workspaces npm/pnpm) contendo `apps/api` (Fastify + TypeScript) e `apps/web` (Next.js + Tailwind CSS + TypeScript).
- [x] `docker-compose.yml` sobe `postgres` (PostgreSQL 16 com volume persistente) e `redis` (Redis 7 com AOF habilitado) sem erros.
- [x] `.env.example` atualizado com `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `UAZAPI_BASE_URL`, `UAZAPI_ADMIN_TOKEN`.
- [x] `apps/api/prisma/schema.prisma` contém os modelos `Instance`, `Campaign`, `WhatsappGroup`, `RedirectLink`, `ScheduledAction`, `Broadcast`, `BroadcastItem`, `Contact`, `Funnel`, `FunnelNode`, `FunnelEdge`, `FunnelExecution`.
- [x] Endpoint `GET /health` na API responde `{ status: "ok", db: "connected", redis: "connected" }`.

---

## Tarefas
- [x] Configurar `package.json` raiz com workspaces `apps/*` e scripts (`dev`, `build`, `lint`, `typecheck`).
- [x] Criar `docker-compose.yml` (serviços `postgres` e `redis`, além de targets para `api`, `worker`, `web`).
- [x] Inicializar `apps/api` com Fastify, TypeScript, Prisma e BullMQ/ioredis.
- [x] Modelar `apps/api/prisma/schema.prisma` e gerar cliente Prisma.
- [x] Inicializar `apps/web` com Next.js (App Router), TypeScript e Tailwind CSS.
- [x] Implementar rota `GET /health` testando conexão com Postgres e Redis.

---

## File List
- `package.json`
- `docker-compose.yml`
- `.env.example`
- `apps/api/package.json`
- `apps/api/tsconfig.json`
- `apps/api/prisma/schema.prisma`
- `apps/api/src/lib/prisma.ts`
- `apps/api/src/lib/redis.ts`
- `apps/api/src/server.ts`
- `apps/web/package.json`
- `apps/web/tsconfig.json`
- `apps/web/next.config.ts`
- `apps/web/postcss.config.mjs`
- `apps/web/src/app/globals.css`
- `apps/web/src/app/layout.tsx`
- `apps/web/src/app/page.tsx`
