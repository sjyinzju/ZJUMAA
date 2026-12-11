FROM node:24-alpine AS backend-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-alpine AS backend
WORKDIR /app
ENV NODE_ENV=production
COPY --from=backend-dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY database/migrations ./database/migrations
USER node
CMD ["node", "server/index.ts"]

FROM caddy:2-alpine AS gateway
COPY deploy/Caddyfile /etc/caddy/Caddyfile
