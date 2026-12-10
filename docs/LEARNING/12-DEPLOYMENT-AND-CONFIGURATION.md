# Deployment and Configuration

## 1. Environment contract

`.env.example` defines the actual runtime variables:

| Variable | Used by | Meaning |
|---|---|---|
| `NODE_ENV` | `config/env.ts` | development/test/production behavior |
| `PORT` | `backend/src/index.ts` | Express port |
| `DATABASE_URL` | Drizzle connection | PostgreSQL connection |
| `JWT_ACCESS_SECRET` | token signing | access JWT secret; production rejects the development default |
| `ACCESS_TOKEN_TTL_MINUTES` | tokens | access token lifetime |
| `REFRESH_TOKEN_TTL_DAYS` | tokens | refresh session lifetime |
| `COOKIE_SECURE` | refresh cookie | HTTPS cookie flag |
| `CLIENT_ORIGIN` | CORS | comma-separated allowed browser origins |
| `SEED_*` | seed script | development seed credentials |
| `LOG_LEVEL` | Pino logger | log level |

`backend/src/config/env.ts:30-42` parses the values with Zod and refuses production if the JWT secret still contains the development
marker.

## 2. npm scripts and execution

| Script | Actual command | Use |
|---|---|---|
| `dev` | `concurrently` database/API/web | local development |
| `dev:web` | `vite` | frontend dev server |
| `dev:server` | `tsx watch backend/src/index.ts` | backend watch mode |
| `dev:db` | `tsx backend/scripts/embedded-db.ts` | local PostgreSQL helper |
| `db:push` | `drizzle-kit push` | synchronize the Drizzle schema with PostgreSQL |
| `db:seed` | `tsx backend/src/seed.ts` | seed development data |
| `build` | server build then web build | production compilation |
| `start` | `node dist-backend/index.js` | compiled server |
| `typecheck` | frontend + server `tsc --noEmit` | static checks |
| `lint` | `oxlint src server --deny-warnings` | lint |
| `test` | `vitest run` | integration/unit suite |
| `test:e2e` | `playwright test` | browser suite |

## 3. Vite and production hosting

Development Vite listens on port 5173 and proxies `/api` to port 4000 (`frontend/vite.config.ts:7-15`). In production, `app.ts:119-126`
serves `dist/` and sends HTML navigation requests to `dist/frontend/index.html`, allowing React Router paths to work on refresh.

## 4. Database deployment sequence

1. Start PostgreSQL.
2. Set `DATABASE_URL` to the intended database.
3. Back up persistent data, then run `npm run db:push` to synchronize the schema.
5. Run `npm run db:seed` only for a deliberately seeded development database.
6. Run `npm run build` and `npm start`.

Production records should never be reset with the test helper or forced seed. This project has no migration history; review schema
pushes carefully and back up production data before applying them.

## 5. Current deployment boundary

The repository contains a compiled backend/static-SPA mode but no Dockerfile or Kubernetes manifests in the current file inventory.
`SYSTEM_DESIGN.md` describes a future Docker Compose/Kubernetes and S3 architecture; learning must distinguish that target from the
current PostgreSQL + URL-material implementation.
