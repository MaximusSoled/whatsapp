FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=@whatsapp/api

COPY apps/api ./apps/api
RUN npm run db:generate --workspace=@whatsapp/api && npm run build --workspace=@whatsapp/api

FROM node:22-alpine AS runner
WORKDIR /app/apps/api
ENV NODE_ENV=production

RUN mkdir -p /app/apps/api/uploads && chown -R node:node /app

COPY --from=builder --chown=node:node /app/node_modules /app/node_modules
COPY --from=builder --chown=node:node /app/apps/api/package.json ./package.json
COPY --from=builder --chown=node:node /app/apps/api/prisma ./prisma
COPY --from=builder --chown=node:node /app/apps/api/dist ./dist

USER node
EXPOSE 3333

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3333/health >/dev/null 2>&1 || exit 1

CMD ["node", "dist/server.js"]
