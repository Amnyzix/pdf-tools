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

ARG ENABLE_OCR=false
ARG OCR_LANGS="fra eng"

RUN set -eu; \
    apt-get update; \
    PACKAGES="ghostscript qpdf"; \
    if [ "$ENABLE_OCR" = "true" ]; then \
        PACKAGES="$PACKAGES ocrmypdf tesseract-ocr tesseract-ocr-osd"; \
        for lang in $OCR_LANGS; do \
            PACKAGES="$PACKAGES tesseract-ocr-$lang"; \
        done; \
    fi; \
    apt-get install -y --no-install-recommends $PACKAGES; \
    rm -rf /var/lib/apt/lists/*

ENV HOME=/tmp \
    XDG_CACHE_HOME=/tmp/.cache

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
