FROM node:22-alpine

RUN apk add --no-cache git \
 && git config --system --add safe.directory /repo

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.js store.js mcp.js hash-password.js ./
COPY public ./public

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3131 DOCS_ROOT=/repo
USER node
EXPOSE 3131
CMD ["node", "server.js"]
