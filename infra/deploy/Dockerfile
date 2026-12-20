# One image for both servers: the website and the API read the same config/ and content/.
#   docker build -f infra/deploy/Dockerfile -t scarride .
# NOT BUILT YET: the base image has not been downloaded on the development computer.
# Map packs and operators' timetables are never put in the image: their licences differ, and the
# Delhi licence forbids passing the raw data on. They are mounted at run time.
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# The partner guides are read from docs/ while the site runs, so they stay in the image.
RUN pnpm exec turbo run build --filter=@scarride/web --filter=@scarride/api
RUN rm -rf apps/web/.next/cache

FROM node:24-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /state /app/packs && chown node:node /state
USER node
# The website unless told otherwise; docker-compose.yml starts the API from the same image.
CMD ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "--port", "3000"]
