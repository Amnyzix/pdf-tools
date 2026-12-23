FROM --platform=$BUILDPLATFORM node:20-slim AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tailwind.config.js ./
COPY scripts ./scripts
COPY src/styles ./src/styles
COPY public ./public

RUN npm run build

FROM node:20-slim

RUN apt-get update && apt-get install -y \
    ghostscript \
    qpdf \
    --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY src ./src
COPY --from=builder /app/public ./public

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server.js"]
