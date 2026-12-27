# Multi-stage lean Node 22 Alpine build for Google Cloud Run (europe-west2, 512Mi)
FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@12.21.0 --activate

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/kist-sdk/package.json packages/kist-sdk/
COPY apps/server/package.json apps/server/

RUN pnpm install --frozen-lockfile

COPY packages/kist-sdk packages/kist-sdk
COPY apps/server apps/server

RUN pnpm --filter @kist-cms/sdk build && pnpm --filter @kist-sites/server build
RUN pnpm --filter @kist-sites/server deploy --prod --legacy /prod/server

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

RUN addgroup -S kist && adduser -S kist -G kist

COPY --from=builder --chown=kist:kist /prod/server ./
COPY --from=builder --chown=kist:kist /app/apps/server/dist ./dist
COPY --from=builder --chown=kist:kist /app/apps/server/drizzle ./drizzle

USER kist
EXPOSE 8080

CMD ["node", "dist/index.js"]
