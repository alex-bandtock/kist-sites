# Multi-stage lean Node 22 Alpine build for Google Cloud Run (europe-west2, 512Mi)
# Bundles @kist-sites/server + built @kist-sites/customiser SPA into a single container.
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.21.0 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/kist-sdk/package.json packages/kist-sdk/
COPY apps/server/package.json apps/server/
COPY apps/customiser/package.json apps/customiser/

RUN pnpm install --frozen-lockfile

COPY packages/kist-sdk packages/kist-sdk
COPY apps/server apps/server
COPY apps/customiser apps/customiser

RUN pnpm --filter @kist-cms/sdk build \
  && pnpm --filter @kist-sites/server build \
  && pnpm --filter @kist-sites/customiser build
RUN pnpm --filter @kist-sites/server deploy --prod --legacy /prod/server

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV CUSTOMISER_DIST_DIR=/app/public

RUN addgroup -S kist && adduser -S kist -G kist

COPY --from=builder --chown=kist:kist /prod/server ./
COPY --from=builder --chown=kist:kist /app/apps/server/dist ./dist
COPY --from=builder --chown=kist:kist /app/apps/server/drizzle ./drizzle
COPY --from=builder --chown=kist:kist /app/apps/customiser/dist ./public

USER kist
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
