# Story 1.2: Autenticação Admin Única & Layout Base do Painel

**Epic:** Epic 1 — Fundação, Auth & Conexão Uazapi  
**Status:** Ready for Dev  
**Depende de:** Story 1.1  
**Responsável:** `@dev`  

---

## Objetivo
Implementar autenticação simples de administrador único (single-tenant) na API e no painel Next.js, além do layout base responsivo com navegação para Instâncias, Grupos/Lançamentos, Agendamentos e Disparos 1x1.

---

## Critérios de Aceite (Acceptance Criteria)
- [x] `POST /api/auth/login` valida `ADMIN_EMAIL` e `ADMIN_PASSWORD` (com suporte a hash ou comparação segura) e retorna cookie `httpOnly` / JWT válido.
- [x] `POST /api/auth/logout` e `GET /api/auth/me` implementados.
- [x] Middleware de proteção bloqueia todas as rotas `/api/*` privadas (exceto `/health`, `/g/:slug` e `/api/webhooks/*`) quando não autenticado.
- [x] Tela `/login` no `apps/web` funcional, redirecionando para `/dashboard` após login.
- [x] Layout principal do painel com sidebar responsiva (mobile e desktop) com links para: **Visão Geral**, **Instâncias (Chips)**, **Lançamentos & Grupos**, **Disparador 1x1** e **Construtor de Funis**.

---

## Tarefas
- [x] Implementar módulo `apps/api/src/modules/auth/` (login, logout, me, JWT guard).
- [x] Criar middleware de autenticação no Fastify (`authenticate`).
- [x] Criar página `/login` em `apps/web/src/app/login/page.tsx`.
- [x] Criar layout autenticado em `apps/web/src/app/(dashboard)/layout.tsx` com sidebar responsiva.

---

## File List
- `apps/api/src/modules/auth/auth.routes.ts`
- `apps/api/src/modules/auth/auth.guard.ts`
- `apps/web/src/app/login/page.tsx`
- `apps/web/src/app/(dashboard)/layout.tsx`
- `apps/web/src/app/(dashboard)/page.tsx`
