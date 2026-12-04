# Story 1.3: Provider Uazapi, Pareamento QR Code & Webhooks de Instância

**Epic:** Epic 1 — Fundação, Auth & Conexão Uazapi  
**Status:** Ready for Dev  
**Depende de:** Story 1.1, Story 1.2  
**Responsável:** `@dev`  

---

## Objetivo
Implementar a abstração `WhatsAppProvider`, o conector `UazapiProvider` (com suporte a criação de instância, QR Code, Pair Code e status), o receptor de webhooks da Uazapi e a tela de gerenciamento de chips no painel.

---

## Critérios de Aceite (Acceptance Criteria)
- [x] Interface `WhatsAppProvider` definida em `apps/api/src/providers/whatsapp-provider.interface.ts` cobrindo conexão, grupos e envio de mensagens (texto, mídia, áudio, enquete, menu/botões).
- [x] `UazapiProvider` implementado comunicando com `UAZAPI_BASE_URL` usando headers `admintoken` (admin) e `token` (instância).
- [x] Endpoints CRUD de instâncias (`/api/instances`): criar, listar, obter QR Code / Pair Code (`POST /api/instances/:id/connect`), verificar status (`GET /api/instances/:id/status`) e remover.
- [x] Endpoint `POST /api/webhooks/uazapi` recebe eventos de mudança de status (`connected`, `disconnected`) e atualiza a tabela `Instance` no banco em tempo real.
- [x] Tela `/instances` no `apps/web` exibe cards dos chips com badge de status, modal com QR Code / Pair Code e botão de reconexão.

---

## Tarefas
- [x] Definir `WhatsAppProvider` interface em `apps/api/src/providers/whatsapp-provider.interface.ts`.
- [x] Implementar `UazapiProvider` em `apps/api/src/providers/uazapi.provider.ts`.
- [x] Criar rotas de instâncias em `apps/api/src/modules/instances/instances.routes.ts`.
- [x] Criar receptor de webhook em `apps/api/src/modules/webhooks/uazapi.webhook.ts`.
- [x] Construir página `/instances` no `apps/web` com exibição de QR Code e atualização de status.
- [x] Escrever testes unitários para `UazapiProvider` (mockando HTTP) e webhook de status.

---

## File List
- `apps/api/src/providers/whatsapp-provider.interface.ts`
- `apps/api/src/providers/uazapi.provider.ts`
- `apps/api/src/modules/instances/instances.routes.ts`
- `apps/api/src/modules/webhooks/uazapi.webhook.ts`
- `apps/web/src/app/(dashboard)/instances/page.tsx`
