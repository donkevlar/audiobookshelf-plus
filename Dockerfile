ARG NUSQLITE3_DIR="/usr/local/lib/nusqlite3"
ARG NUSQLITE3_PATH="${NUSQLITE3_DIR}/libnusqlite3.so"

### STAGE 0: Build the bundled Audiobookshelf Plus React client runtime ###
FROM --platform=$BUILDPLATFORM node:24-alpine AS build-client

RUN apk add --no-cache git
RUN npm install -g pnpm@12.11.2

WORKDIR /client-react
ENV CYPRESS_INSTALL_BINARY=0
ENV NEXT_TELEMETRY_DISABLED=1

COPY client-react/package.json client-react/pnpm-lock.yaml client-react/pnpm-workspace.yaml client-react/.npmrc /client-react/
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY client-react /client-react
RUN pnpm build && pnpm assemble-runtime && mkdir -p /out && mv /client-react/dist/client-react /out/client-react

# Apply the default base path at build time, so a container with the default
# ROUTER_BASE_PATH doesn't rewrite .next at startup.
RUN ROUTER_BASE_PATH=/audiobookshelf node --input-type=module -e "\
  const m = await import('/out/client-react/scripts/rewriteBuildBasePath.mjs'); \
  if (!m.rewriteBuildBasePath('/out/client-react/.next', m.getConfiguredBasePath())) throw new Error('Base path was not applied');"

### STAGE 1: Compile server on the builder CPU (avoid QEMU SIGILL from tsc on arm64) ###
FROM --platform=$BUILDPLATFORM node:24-alpine AS compile-server

WORKDIR /server
COPY index.js package* tsconfig.server.json /server
COPY /server /server/server
RUN npm ci --include=dev --ignore-scripts && npm run build:server

### STAGE 2: Install native server deps for the target arch ###
FROM node:24-alpine AS build-server

ARG NUSQLITE3_DIR
ARG TARGETPLATFORM

ENV NODE_ENV=production

RUN apk add --no-cache --update \
  curl \
  make \
  python3 \
  g++ \
  unzip

WORKDIR /server

RUN case "$TARGETPLATFORM" in \
  "linux/amd64") \
  curl -fSL --retry 3 -o /tmp/library.zip "https://github.com/mikiher/nunicode-sqlite/releases/download/v1.2/libnusqlite3-linux-musl-x64.zip" ;; \
  "linux/arm64") \
  curl -fSL --retry 3 -o /tmp/library.zip "https://github.com/mikiher/nunicode-sqlite/releases/download/v1.2/libnusqlite3-linux-musl-arm64.zip" ;; \
  *) echo "Unsupported platform: $TARGETPLATFORM" && exit 1 ;; \
  esac && \
  unzip /tmp/library.zip -d $NUSQLITE3_DIR && \
  rm /tmp/library.zip

COPY index.js package* /server
COPY /server /server/server
COPY --from=compile-server /server/dist-server /server/dist-server

RUN npm ci --omit=dev

### STAGE 3: Create minimal runtime image ###
FROM node:24-alpine

ARG NUSQLITE3_DIR
ARG NUSQLITE3_PATH

# Install only runtime dependencies
RUN apk add --no-cache --update \
  tzdata \
  ffmpeg \
  tini

WORKDIR /app

# Keep .next writable for any user: Next writes its image cache to .next/cache,
# and a custom ROUTER_BASE_PATH is applied at startup. If .next/cache can't be
# written to, the client turns off Next's disk caches.
COPY --from=build-client /out/client-react /app/client-react
RUN chmod -R a+rwX /app/client-react/.next
COPY --from=build-server /server /app
COPY --from=build-server ${NUSQLITE3_PATH} ${NUSQLITE3_PATH}
COPY images/Logo.png /app/images/Logo.png

EXPOSE 80

ENV PORT=80
ENV NODE_ENV=production
ENV CONFIG_PATH="/config"
ENV METADATA_PATH="/metadata"
ENV SOURCE="docker"
ENV REACT_CLIENT_PATH="/app/client-react"
ENV NUSQLITE3_DIR=${NUSQLITE3_DIR}
ENV NUSQLITE3_PATH=${NUSQLITE3_PATH}

ENTRYPOINT ["tini", "--"]
CMD ["node", "dist-server/index.js"]
