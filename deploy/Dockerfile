# OpenKedai server: API, WebSocket and back office on one port, data in /data (ADR 0011).
#
#   docker build -f deploy/Dockerfile -t openkedai .
#   docker run -p 8080:8080 -v openkedai-data:/data openkedai
#
# Build arguments:
#   NODE_IMAGE  the Node.js 22 base image (a mirror works too, e.g. mirror.gcr.io/library/node:22-bookworm-slim)
#   VERSION     the version the server reports, e.g. 0.9.0 (release builds set it from the tag)

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /src
ENV CI=1
RUN corepack enable
COPY . .
ARG VERSION=
RUN if [ -n "$VERSION" ]; then cd apps/server && npm pkg set version="$VERSION"; fi
# Only what the server and the back office need, not the POS app's toolchain.
RUN pnpm install --frozen-lockfile --filter "@openkedai/server..." --filter "@openkedai/web..."
RUN pnpm --filter @openkedai/web build \
  && pnpm --filter @openkedai/server build \
  && node scripts/package-server.ts /app

FROM ${NODE_IMAGE}
ARG VERSION=
LABEL org.opencontainers.image.title="OpenKedai" \
      org.opencontainers.image.description="Offline-first, self-hostable point of sale: hub and back office" \
      org.opencontainers.image.source="https://github.com/OpenKedai/openkedai" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    OPENKEDAI_DATA_DIR=/data \
    PORT=8080
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8080
STOPSIGNAL SIGTERM
# Without --enable-source-maps: loading the map costs about 75 MB, half the idle memory budget.
# For readable stack traces while debugging, run with NODE_OPTIONS=--enable-source-maps.
CMD ["node", "apps/server/dist/main.js"]
