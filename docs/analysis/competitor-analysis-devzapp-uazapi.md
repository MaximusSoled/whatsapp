# Análise Competitiva & Viabilidade: DevZapp vs. Uazapi.dev

**Responsável:** `@analyst` (Atlas)  
**Data:** 2026-12-04  
**Objetivo:** Mapear todas as funcionalidades do benchmark (**DevZapp: DevGrupos + DevFunil**) e cruzar com o que a **Uazapi.dev** entrega nativamente versus o que precisa ser construído no nosso SaaS (`whatsapp`), considerando conexão via **QR Code** (principal) e **API Oficial da Meta** (opcional/secundária).

---

## 1. Resumo Executivo

| Critério | DevZapp (Benchmark) | Nosso SaaS com Uazapi.dev |
| :--- | :--- | :--- |
| **Motor WhatsApp** | API não oficial (WhatsApp Web) | Uazapi.dev (WhatsApp Web / Multi-device) + Adapter opcional Meta Cloud API |
| **Conexão** | QR Code (1–2+ celulares por plano) | QR Code e Pair Code (via API Uazapi) |
| **Grupos & Lançamento Meteórico** | Sim (`DevGrupos`: criação em lote, redirector, agendamentos, `@todos`, SuperLeads, guardião) | **100% viável** — Uazapi fornece endpoints de grupos, `@todos`/`@all`, mídia, webhooks e fila; nossa aplicação constrói a orquestração |
| **Funis & Disparos 1x1** | Sim (`DevFunil`: webhooks Hotmart/Kiwify/Eduzz, funil visual, Kanban, disparo em massa) | **100% viável** — Uazapi envia textos, áudios, mídia, botões/carrossel e PIX nativo; nossa aplicação constrói o motor de fluxo/CRM |
| **Custo de Infra WhatsApp** | Planos SaaS finais de R$ 197 a R$ 648+/mês por 1–2 chips | **Uazapi LITE:** R$ 138/mês (100 chips = R$ 1,38/chip)<br>**Uazapi PRO:** R$ 195/mês (300 chips = R$ 0,65/chip) |

---

## 2. Matriz de Funcionalidades: DevGrupos (Lançamento Meteórico & Grupos)

| Módulo | Funcionalidade no DevZapp | Suporte na Uazapi | O que construir no nosso App | Prioridade (Sugestão) |
| :--- | :--- | :--- | :--- | :--- |
| **Conexão** | Conectar celular via QR Code / Pair Code + alerta de desconexão | ✅ Nativo (`instance/connect`, webhook de status) | Tela de pareamento QR Code, monitor de saúde da instância e alerta (email/webhook) se desconectar | **MVP (P0)** |
| **Criação em Lote** | Criar dezenas de grupos em 1 clique já com nome, foto e descrição | ✅ Endpoints de Grupo (criar, atualizar título/foto/descrição) | Wizard de criação em massa (`Lançamento #01`..`#50`) com fila e delay anti-ban | **MVP (P0)** |
| **Edição em Lote** | Trocar nome, foto, descrição e permissões (abrir/fechar grupo) de todos os grupos juntos | ✅ Endpoints de Grupo (update metadata & settings) | Ação em massa por campanha ("Fechar todos os grupos", "Trocar nome para Carrinho Aberto") | **MVP (P0)** |
| **Redirector (Link Único)** | 1 link que redireciona automaticamente para o próximo grupo quando o atual lota | ❌ Não é papel da API | **Serviço de Redirector** (`/g/:slug`) com contador de cliques/membros e fallback automático | **MVP (P0)** |
| **Agendamentos & Recorrência** | Agendar mensagens de aquecimento, lembrete de live, carrinho aberto e mensagens recorrentes | ⚠️ Uazapi tem `async` e `delay`, mas não cronograma de campanha | **Scheduler / Worker** (BullMQ/Redis ou cron) para disparar sequências em múltiplos grupos | **MVP (P0)** |
| **Menção em Massa (`@todos`)** | Mencionar todos os membros do grupo (silencioso/ghost mention) para aumentar presença na live | ✅ Nativo (`mentions` / `@todos` / `@all`, suporte a `@lid`) | Checkbox "Mencionar todos" no editor de mensagem agendada | **MVP (P0)** |
| **Boas-vindas & Despedida** | Mensagem automática no privado (1x1) quando lead entra ou sai do grupo | ✅ Webhook de eventos de grupo (`participant join/leave`) | Listener de webhook que dispara fluxo 1x1 com delay anti-ban | **P1 (V1.1)** |
| **Guardiã Anti-Golpe** | Remove invasores, bloqueia links não autorizados ou mensagens em grupos fechados | ✅ Webhook de mensagens + endpoint de remoção/ban de participante | Motor de regras (Blacklist/Whitelist, anti-link, remoção automática) | **P1 (V1.1)** |
| **SuperLeads (Ranking)** | Ranking dos leads mais quentes por respostas, reações, votos em enquete e leituras | ✅ Webhooks entregam mensagens, reações e votos em enquete | Agregador de score por participante + painel de exportação CSV / envio para funil | **P2 (V1.2)** |
| **Comunidades** | Gestão de Comunidades do WhatsApp e grupos de avisos | ✅ Suportado na tag Grupos e Comunidades | Agrupamento lógico de grupos sob Comunidades no painel | **P1 (V1.1)** |
| **Limpeza / Exportação** | Exportar contatos de grupos e limpar grupos pós-lançamento | ✅ Listagem de participantes e remoção | Exportação CSV/Excel e rotina de encerramento de grupos | **P1 (V1.1)** |

---

## 3. Matriz de Funcionalidades: DevFunil (Disparos 1x1 & Recuperação de Vendas)

| Módulo | Funcionalidade no DevZapp | Suporte na Uazapi | O que construir no nosso App | Prioridade (Sugestão) |
| :--- | :--- | :--- | :--- | :--- |
| **Disparo em Massa 1x1** | Importar planilha/lista e disparar com intervalos/cadência | ✅ Envio de texto, áudio (PTT), imagem, vídeo, PDF, carrossel, PIX | Importador CSV, fila de disparo com jitter/delay aleatório, rotação de chips e botão pausar | **MVP (P0)** |
| **Gatilhos de Checkout** | Webhook para Hotmart, Kiwify, Eduzz, Monetizze, Braip, Ticto, Shopify | ❌ Recebido pelo nosso backend | Endpoints de webhook padronizados (`/webhooks/checkout/:provider`) para carrinho abandonado, PIX/boleto pendente e compra aprovada | **P1 (V1.1)** |
| **Construtor de Funil** | Fluxo visual (arrastar blocos), templates prontos e criação com IA | ❌ Camada de aplicação | Engine de fluxo (Espera → Mensagem → Condição se respondeu/comprou) | **P1 (V1.1)** |
| **Kanban / CRM & Tags** | Visualização de leads por etapa e tags automáticas | ❌ Camada de aplicação | Pipeline Kanban + histórico de eventos | **P2 (V1.2)** |

---

## 4. Arquitetura de Conexão: QR Code vs. API Oficial da Meta

> **Decisão estratégica importante:** A Uazapi **não substitui** a API Oficial da Meta; ela opera via protocolo WhatsApp Web (como o DevZapp).

1. **Canal QR Code (via Uazapi.dev — Foco Principal):**
   * **Usar para:** Criação/gestão de grupos, Lançamento Meteórico, `@todos`, Redirector, Guardiã anti-golpe, extração de leads e disparos 1x1 flexíveis (áudio gravado na hora, texto livre sem aprovação).
   * **Risco:** Banimento de chip se houver spam frio sem aquecimento.
2. **Canal API Oficial (via Meta Cloud API — Opcional):**
   * **Usar para:** Disparos 1x1 em altíssima escala com templates aprovados (recuperação de boleto/PIX/carrinho) e atendimento oficial sem risco de desconexão por QR Code.
   * **Limitação:** A API Oficial da Meta **não suporta** automação de grupos tradicionais de lançamento.
3. **Recomendação:** Criar uma interface `WhatsAppProvider` no backend para que o **Disparador 1x1** funcione com ambos os providers, enquanto o módulo **Grupos & Lançamento Meteórico** opere dedicado sobre o provider QR Code (**Uazapi**).

---

## 5. Conclusão para o Próximo Passo (`@pm` e `@architect`)

* A compra da **Uazapi.dev** (começando no plano básico R$ 38 para dev ou **LITE R$ 138/mês** para até 100 instâncias em produção) **atende tecnicamente 100%** das necessidades de mensageria e grupos para construir um concorrente direto do DevZapp.
* O diferencial do seu produto estará na **camada de orquestração**: Redirector de Grupos, Agendador de Lançamento Meteórico, Anti-Ban Queue e Guardiã/SuperLeads.
