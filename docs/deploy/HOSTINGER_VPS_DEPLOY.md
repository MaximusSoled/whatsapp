# Guia Final de Contratação & Deploy (Uazapi.dev + Hostinger VPS + Cloudflare)

Tudo do código (Backend, Workers BullMQ, Redirector Mobile-First, Construtor de Funis e Painel Next.js) está pronto. Agora falta apenas **contratar os 2 serviços** e subir na VPS.

---

## Etapa 1 — Contratar a API do WhatsApp (`uazapi.dev`)
1. Acesse **[https://uazapi.dev/](https://uazapi.dev/)** e crie sua conta.
2. Para uso pessoal, comece pelo plano **Básico (R$ 38/mês — 2 chips)** ou **LITE (R$ 138/mês — até 100 chips)** se for usar vários chips de contingência.
3. No painel da Uazapi, copie:
   - `UAZAPI_BASE_URL` (ex.: `https://seuservidor.uazapi.com`)
   - `UAZAPI_ADMIN_TOKEN` (token administrativo para criar instâncias direto pelo nosso painel)
4. Configure o Webhook global na Uazapi apontando para:
   - `https://api.seudominio.com/api/webhooks/uazapi`

---

## Etapa 2 — Contratar a VPS na Hostinger
1. Contrate uma **Hostinger VPS KVM 1 ou KVM 2** (NÃO use hospedagem compartilhada).
2. Escolha o sistema operacional **Ubuntu 24.04** (ou **Ubuntu 24.04 com Docker** pré-instalado).
3. Acesse via SSH e instale o Docker (caso não venha instalado):
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

---

## Etapa 3 — Configurar Cloudflare (DNS + SSL Grátis)
1. Aponte seu domínio para o Cloudflare e crie 2 registros `A` apontando para o IP da VPS Hostinger:
   - `app.seudominio.com` → IP da VPS (Proxy ativado ☁️)
   - `api.seudominio.com` → IP da VPS (Proxy ativado ☁️) — *usado para `/g/:slug` e webhooks*
2. Na VPS, instale o **Caddy** (ou Nginx/Coolify) para fazer proxy reverso automático para:
   - `app.seudominio.com` → `localhost:3000`
   - `api.seudominio.com` → `localhost:3333`

---

## Etapa 4 — Subir o Projeto na VPS
```bash
git clone https://github.com/MaximusSoled/whatsapp.git
cd whatsapp
cp .env.example .env
nano .env   # Preencha ADMIN_EMAIL, ADMIN_PASSWORD, JWT_SECRET, UAZAPI_BASE_URL, UAZAPI_ADMIN_TOKEN, WEB_URL e NEXT_PUBLIC_API_URL

# Subir banco, redis, API, worker e painel web
docker compose --profile prod up -d --build

# Aplicar tabelas no PostgreSQL
docker exec -it whatsapp_api npx prisma db push
```

Pronto! Acesse `https://app.seudominio.com`, faça login com o `ADMIN_EMAIL` / `ADMIN_PASSWORD` do `.env`, conecte seu primeiro chip via QR Code em **Instâncias** e comece seu lançamento.
