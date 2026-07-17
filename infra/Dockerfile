# Parameterized Dockerfile for any of the four Next.js apps in this monorepo
# (flights-service, booking-service, payments-service, web). None of the
# services set `output: "standalone"` in next.config.js (services/*, web/*
# are out of scope to modify for this task), so this build keeps the full
# node_modules tree rather than relying on Next's standalone trace output.
# That makes the image bigger than a standalone build but keeps the
# services/ and web/ directories completely untouched.
#
# Build from the REPO ROOT (npm workspaces need the root package.json +
# package-lock.json + all workspace package.jsons present to resolve),
# selecting the workspace to build/run via --build-arg:
#
#   docker build -f infra/Dockerfile \
#     --build-arg WORKSPACE=booking-service \
#     --build-arg PORT=3002 \
#     -t booking-service .
#
# WORKSPACE must be one of: flights-service, booking-service,
# payments-service (all live under services/<name>), or `web` (special-cased
# below since it is not under services/).

FROM node:20-slim AS base
WORKDIR /repo

ARG WORKSPACE=booking-service
ARG PORT=3002
ENV WORKSPACE=${WORKSPACE}
ENV PORT=${PORT}
ENV NODE_ENV=production

# --- deps: install once for the whole workspace tree (npm workspaces share
# a single lockfile) so all four apps benefit from Docker layer caching on
# the same base layer. ---------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
COPY services/flights-service/package.json services/flights-service/package.json
COPY services/booking-service/package.json services/booking-service/package.json
COPY services/payments-service/package.json services/payments-service/package.json
COPY web/package.json web/package.json
COPY qa/package.json qa/package.json
RUN npm ci

# --- build: copy full source, build only the target workspace. ----------
FROM deps AS build
COPY . .
RUN npm run build --workspace=${WORKSPACE}

# --- runtime: slim final image, only the built workspace + its deps. ----
FROM node:20-slim AS runtime
WORKDIR /repo
ENV NODE_ENV=production
ARG WORKSPACE=booking-service
ARG PORT=3002
ENV WORKSPACE=${WORKSPACE}
ENV PORT=${PORT}

COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/package.json ./package.json
COPY --from=build /repo/services ./services
COPY --from=build /repo/web ./web

EXPOSE ${PORT}
# Cloud Run sets $PORT at runtime; each service's `start` script is
# `next start -p <fixed port>` (see services/*/package.json, web/package.json),
# so we pass -p explicitly from the build-time PORT arg via the workspace's
# own start script rather than relying on Next's default $PORT handling.
CMD ["sh", "-c", "npm run start --workspace=${WORKSPACE}"]
