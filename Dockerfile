FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM dependencies AS backend-dependencies
RUN npm prune --omit=dev

FROM dependencies AS frontend
COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src
COPY shared ./shared
COPY server ./server
COPY public ./public
RUN npm run build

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
COPY --from=frontend /app/dist /srv/web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
