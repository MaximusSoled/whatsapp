FROM node:22-alpine AS base
WORKDIR /app

ARG NEXT_PUBLIC_API_URL=http://localhost:3333
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

COPY package.json package-lock.json* ./
COPY apps/web/package.json ./apps/web/
RUN npm install --workspace=@whatsapp/web

COPY apps/web ./apps/web
RUN npm run build --workspace=@whatsapp/web

WORKDIR /app/apps/web
EXPOSE 3000
CMD ["npm", "run", "start"]
