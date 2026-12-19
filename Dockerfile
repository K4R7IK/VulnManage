# syntax=docker/dockerfile:1
FROM docker.io/library/node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# All dependencies, for the build.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

# Production dependencies only, for the final image.
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM deps AS build
COPY . .
# Only read by the Prisma config while generating the client. Never connected to.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npx prisma generate && npx next build

FROM base AS run
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=3000 \
    HOSTNAME=0.0.0.0
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY package.json next.config.mjs prisma.config.ts ./
COPY prisma ./prisma
COPY public ./public
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Applies pending database migrations, then starts the server.
CMD ["sh", "-c", "npx prisma migrate deploy && exec npx next start"]
