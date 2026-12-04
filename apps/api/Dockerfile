FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/
RUN npm install --workspace=@whatsapp/api

COPY apps/api ./apps/api
RUN npm run db:generate --workspace=@whatsapp/api && npm run build --workspace=@whatsapp/api

WORKDIR /app/apps/api
EXPOSE 3333
CMD ["node", "dist/server.js"]
