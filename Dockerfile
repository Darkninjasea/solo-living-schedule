# SOLO LIVING SCHEDULE: one container with the API and the web app.
#   docker build -t solo-living-schedule .
#   docker run --env-file .env -p 4000:4000 -v sls-backups:/app/backups solo-living-schedule
# MySQL 8 runs separately (a managed database, or the mysql service in docker-compose.prod.yml).

# ── Build ───────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
COPY server/package.json server/
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# ── Run ─────────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    SERVE_WEB_DIST=true \
    WEB_DIST_DIR=/app/apps/web/dist \
    BACKUP_DIR=/app/backups \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1
# Prisma's migration engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
COPY server/package.json server/
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
RUN npm ci --omit=dev --workspace @sls/server --include-workspace-root=false --no-audit --no-fund \
    && npm cache clean --force
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/server/src/generated server/src/generated
COPY --from=build /app/database database
COPY --from=build /app/server/prisma.config.ts server/prisma.config.ts
COPY --from=build /app/apps/web/dist apps/web/dist
RUN mkdir -p /app/backups && chown -R node:node /app/backups
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/system/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply any new migrations, then start.
CMD ["sh", "-c", "npx --no-install prisma migrate deploy --config server/prisma.config.ts && node server/dist/index.js"]
