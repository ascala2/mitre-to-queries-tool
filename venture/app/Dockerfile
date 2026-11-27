# syntax=docker/dockerfile:1
# IndexSiren: one slim image, three commands. Build context: venture/app.
#   web (default): node -r ./peer-xff.cjs server.js   (Next.js standalone + X-Forwarded-For peer append)
#   worker:        node dist/worker.mjs
#   release:       node dist/migrate.mjs               (run before each deploy)

FROM node:22-alpine AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
# Optional build secret "npm_ca": extra CA bundle for builds behind a TLS-intercepting proxy
# (local/CI only; Railway and normal hosts don't need it).
RUN --mount=type=secret,id=npm_ca,required=false \
    if [ -s /run/secrets/npm_ca ]; then export npm_config_cafile=/run/secrets/npm_ca NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund

FROM deps AS build
# Statically rendered pages bake canonical URLs from APP_URL at build time: pass the real URL.
ARG APP_URL=https://indexsiren.com
ARG NEXT_PUBLIC_UMAMI_URL=
ARG NEXT_PUBLIC_UMAMI_SITE_ID=
ENV APP_URL=$APP_URL NEXT_PUBLIC_UMAMI_URL=$NEXT_PUBLIC_UMAMI_URL NEXT_PUBLIC_UMAMI_SITE_ID=$NEXT_PUBLIC_UMAMI_SITE_ID
COPY . .
# next build (output: standalone) + esbuild bundles for the worker and migrations (postbuild)
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 APP_ENV=production
WORKDIR /app
# Unprivileged "node" user (uid 1000) from the official image. Only built artefacts are copied:
# no source, no dev dependencies, no tsx/TypeScript.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/content ./content
COPY --from=build --chown=node:node /app/peer-xff.cjs ./peer-xff.cjs
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "-r", "./peer-xff.cjs", "server.js"]
