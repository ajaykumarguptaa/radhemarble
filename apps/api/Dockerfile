# Build from the repository root: docker build -f apps/api/Dockerfile -t showroom-api .
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts && npm run build -w @showroom/api

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=4000 MIGRATIONS_DIR=/app/apps/api/drizzle
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
COPY apps/api/package.json apps/api/
RUN npm ci --omit=dev --ignore-scripts -w @showroom/api
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/drizzle apps/api/drizzle
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s CMD wget -qO- http://localhost:4000/health || exit 1
# With ADMIN_EMAIL and ADMIN_PASSWORD set, the first administrator is created. An existing one is never changed.
CMD ["sh", "-c", "node apps/api/dist/db/migrate.js && if [ -n \"$ADMIN_PASSWORD\" ]; then node apps/api/dist/scripts/create-admin.js; fi && if [ \"$IMPORT_DEMO_CATALOGUE\" = \"1\" ]; then node apps/api/dist/db/seed.js; fi && exec node apps/api/dist/server.js"]
