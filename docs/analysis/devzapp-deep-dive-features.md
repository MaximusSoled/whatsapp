# Pesquisa Profunda: Funcionalidades Reais & Fluxo Operacional do DevZapp (DevGrupos + DevFunil)

**Responsável:** `@analyst` (Atlas)  
**Data:** 2026-12-04  
**Objetivo:** Mapear em profundidade cada funcionalidade operacional e regra de negócio do **DevZapp** (`DevGrupos` + `DevFunil`) para garantir paridade funcional real no nosso app (`whatsapp`).

---

## 1. DevGrupos (Gestão de Grupos & Lançamento Meteórico)

| # | Funcionalidade Real no DevZapp | Como funciona na prática (UX/Regra de Negócio) | Status no Nosso App |
| :--- | :--- | :--- | :--- |
| 1 | **Campanha + Link Único (URL V3)** | Um único link (`/g/:slug`) para tráfego pago/bio/e-mail. Rotaciona automaticamente para o próximo grupo com vaga. | ✅ Implementado (`redirector.service.ts`) |
| 2 | **Controle por Cliques + Membros** | No pico de tráfego, a API demora para atualizar membros. O DevZapp permite definir **Máx. de Cliques por Grupo** (ex.: 1.600–2.000 cliques para ~1.000 membros) além do **Máx. de Membros**. | ❌ **Gap:** Hoje olhamos só `memberCount`. Precisamos adicionar `maxClicksPerGroup` no Redirector! |
| 3 | **Criação de Grupos em Massa** | Criar $N$ grupos em 1 clique já com **Nome (`#01..#N`)**, **Foto**, **Descrição** e **Fechado para Admins**. | ⚠️ Parcial: cria nome, descrição e fechado; falta **Foto do grupo** (`updateGroupPhoto`). |
| 4 | **Edição em Massa** | Trocar **nome, foto, descrição** e **abrir/fechar** todos os grupos da campanha de uma vez. | ⚠️ Parcial: falta **Foto em lote** e UI de edição de nome/descrição em lote. |
| 5 | **Agendamentos & Mensagens Recorrentes** | Programar todo o lançamento (texto, imagem, vídeo, áudio PTT, enquete) com **`@todos`** + **mensagens recorrentes**. | ⚠️ Parcial: temos agendamento único; falta **recorrência**. |
| 6 | **Boas-vindas e Saída do Grupo (1x1)** | Quando alguém entra (ou sai) do grupo, envia 1 mensagem automática no privado (regras, link de pesquisa, resgate). | ❌ **Gap:** Webhook `group.participant` ainda não dispara boas-vindas/saída 1x1. |
| 7 | **Guardiã Anti-Golpe + Blacklist/Whitelist** | Remove automaticamente invasores que postam em grupo fechado, apaga links de golpe e bane o número (respeitando Whitelist). | ❌ **Gap:** Ainda não implementado no webhook. |
| 8 | **Exportar Contatos dos Grupos** | Extrair telefones de 1 ou mais grupos em CSV para disparar no 1x1 ou subir Lookalike. | ❌ **Gap:** Falta endpoint/botão de exportação CSV de participantes. |
| 9 | **SuperLeads (Ranking de Engajamento)** | Pontua leads por **respostas, reações, votos em enquete e leituras** nos grupos e gera ranking dos mais quentes. | ❌ **Gap:** Planejado para V1.2 (precisa coletar eventos de reação/enquete no webhook). |
| 10 | **Limpeza Automática de Grupos** | Esvaziar/encerrar grupos após o fim do lançamento. | ❌ **Gap:** Falta ação em lote de encerramento. |

---

## 2. DevFunil (Automação 1x1 & Recuperação de Vendas)

| # | Funcionalidade Real no DevZapp | Como funciona na prática (UX/Regra de Negócio) | Status no Nosso App |
| :--- | :--- | :--- | :--- |
| 1 | **Webhooks de Checkout (Hotmart, Kiwify, Eduzz, Braip, Ticto, Shopify)** | Recebe **Carrinho Abandonado**, **Boleto Gerado**, **PIX Pendente** (com código **PIX Copia e Cola**), **Compra Aprovada** e **Novo Lead**. | ❌ **Gap:** Falta endpoint `/api/webhooks/checkout/:provider` mapeando variáveis (`{{nome}}`, `{{pix_copia_cola}}`, `{{link_boleto}}`, `{{checkout_url}}`). |
| 2 | **Parada Automática ao Comprar** | Se o lead está no funil de recuperação e chega webhook de **Compra Aprovada**, **cancela imediatamente** os envios pendentes daquele funil e move para pós-venda. | ❌ **Gap:** Crítico para não cobrar quem já pagou! |
| 3 | **Variação de Saudação (Spintax Anti-Ban)** | Suporte a `{Oi|Olá|Opa} {{nome}}` para variar a mensagem a cada disparo e reduzir risco de bloqueio. | ❌ **Gap:** Fácil de implementar no motor de texto! |
| 4 | **Blocos de Funil & Intervalos Flexíveis** | Texto, Áudio PTT (como gravado na hora), Imagem, Vídeo, PDF/Boleto, Espera (min/h/dias), Condição e Tags. | ✅ Implementado (`funnel-engine.ts`) |
| 5 | **Disparo em Massa (Planilha/CSV) + Pausa** | Subir lista, definir delay min/max, monitorar status e pausar envio em andamento. | ✅ Implementado (`broadcasts.routes.ts`) |
| 6 | **Kanban (CRM) & Lead Tags** | Visualizar leads por etapa do funil e filtrar por tags. | ❌ **Gap:** Falta tela Kanban no frontend. |
