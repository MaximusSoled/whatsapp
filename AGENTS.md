# AGENTS.md — Protocolo Obrigatório do ZapLaunch

> **Regra de ouro:** Antes de **sugerir**, **planejar** ou **alterar** qualquer código, configuração ou dado neste repositório, leia [`docs/DECISIONS.md`](docs/DECISIONS.md) por completo.

## Checklist Obrigatório (Pré-execução)

1. **Ler `docs/DECISIONS.md`:** conferir:
   - Seção **1. Regras Inegociáveis ("NÃO FAZER")**
   - Seção **2. Padrões Obrigatórios ("DEVE TER")**
   - Seção **3. Lembretes Ativos & Pendências**
   - Seção **4. Bugs Já Resolvidos (Não Regredir)**
2. **Validar com o agente `decisions-guardian`:** antes de sugerir soluções, planejar ou executar alterações de código/UX/configuração, acione o subagente **`decisions-guardian`** (especificação em [`.agents/decisions-guardian.md`](.agents/decisions-guardian.md)) passando o pedido do usuário e o plano proposto.
   - Se o veredito for `CORRIGIR ANTES DE EXECUTAR`, ajuste o plano/código conforme os IDs (`NO-XX` / `MUST-XX`) apontados antes de prosseguir.
   - Se o veredito for `ATUALIZAR DECISIONS.md` (o usuário alterou ou criou uma nova regra), confirme se há conflito relevante e atualize `docs/DECISIONS.md`.
3. **Atualizar a memória do projeto:** sempre que o usuário definir uma nova preferência, restrição ("não quero X", "sempre faça Y", "lembra disso") ou aprovar uma decisão, **registre imediatamente em `docs/DECISIONS.md`** (no mesmo commit ou em commit próprio).

## Checklist Obrigatório (Pós-execução)

Antes de considerar qualquer mudança concluída:

- Paleta limpa: `rg -n "(purple|violet|fuchsia|pink)-" apps/web/src/ || echo CLEAN_PALETTE`
- Sem Playbook na UI: `rg -n -i playbook apps/web/src/ || echo NO_PLAYBOOK`
- Verificação completa:
  ```bash
  npm run typecheck && timeout 30 npm test --workspace=@whatsapp/api && NEXT_PUBLIC_API_URL="" npm run build
  ```
- Após `git push origin main`: acompanhar os workflows no GitHub Actions (`CI Quality & Security Gate` e `Deploy ZapLaunch to Hostinger VPS`) e rodar smoke checks em produção (`https://api.fluxohub.tech/health` e `https://zap.fluxohub.tech/login`).
- Responder de forma concisa em **Português do Brasil**, com links `file://` clicáveis, resultados exatos das verificações e lembrando pendências ativas de `docs/DECISIONS.md`.
