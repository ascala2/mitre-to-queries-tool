# syntax=docker/dockerfile:1
# IndexSiren: one image, two processes (web + worker). Build context: venture/app.
#   web:     npm start                (server.ts; Next.js + X-Forwarded-For peer append)
#   worker:  npm run worker
#   release: npm run db:migrate       (run before each deploy)

FROM node:22-bookworm-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# Optional build secret "npm_ca": extra CA bundle for builds behind a TLS-intercepting proxy
# (local/CI only; Railway and normal hosts don't need it).
RUN --mount=type=secret,id=npm_ca,required=false \
    if [ -s /run/secrets/npm_ca ]; then export npm_config_cafile=/run/secrets/npm_ca NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund

FROM deps AS build
# Statically rendered pages (canonical URLs, sitemap host for static pages) use APP_URL at build time.
ARG APP_URL=https://indexsiren.com
ARG NEXT_PUBLIC_UMAMI_URL=
ARG NEXT_PUBLIC_UMAMI_SITE_ID=
ENV APP_URL=$APP_URL NEXT_PUBLIC_UMAMI_URL=$NEXT_PUBLIC_UMAMI_URL NEXT_PUBLIC_UMAMI_SITE_ID=$NEXT_PUBLIC_UMAMI_SITE_ID
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 BIND_HOST=0.0.0.0 APP_ENV=production
WORKDIR /app
# Run as the unprivileged "node" user (uid 1000) that ships with the official image.
COPY --from=build --chown=node:node /app/package.json /app/package-lock.json /app/next.config.ts /app/server.ts /app/tsconfig.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/content ./content
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server.ts"]
