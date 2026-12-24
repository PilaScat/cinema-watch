FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:06d7adf3e0ef61a13f1d28682726366f97a15aa1888c934d3ecec86c33918b53 AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY scripts/build-css.mjs ./scripts/
COPY src ./src
COPY assets/icons ./assets/icons
RUN npm run build

FROM node:24-alpine@sha256:06d7adf3e0ef61a13f1d28682726366f97a15aa1888c934d3ecec86c33918b53 AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev \
  && rm -rf node_modules/zod/src \
  && find node_modules -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' \) -delete

FROM alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc AS apprise
RUN apk upgrade --no-cache \
  && apk add --no-cache python3 py3-pip
COPY requirements.txt /tmp/
RUN python3 -m venv --without-pip /opt/apprise \
  && pip --python /opt/apprise/bin/python3 install --no-cache-dir --only-binary=:all: --require-hashes -r /tmp/requirements.txt

FROM alpine:3.25@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc
RUN apk upgrade --no-cache \
  && apk add --no-cache libstdc++ python3 su-exec \
  && mkdir -p /data \
  && chown 99:100 /data
COPY --from=deps /usr/local/bin/node /usr/local/bin/node
COPY --from=apprise /opt/apprise /opt/apprise
RUN ln -s /opt/apprise/bin/apprise /usr/local/bin/apprise
ARG VERSION=dev
LABEL org.opencontainers.image.source="https://github.com/PilaScat/cinema-watch" \
  org.opencontainers.image.description="Cacce ai biglietti dei cinema italiani (UCI, The Space, i cinema Webtic e 18Tickets): avvisi con la pianta della sala quando escono gli spettacoli o si liberano posti buoni" \
  org.opencontainers.image.licenses="MIT" \
  org.opencontainers.image.version="$VERSION"
ENV NODE_ENV=production \
  DATA_DIR=/data \
  PORT=8790 \
  APP_VERSION=$VERSION
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY assets ./assets
COPY package.json LICENSE NOTICE ./
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
EXPOSE 8790
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8790) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
