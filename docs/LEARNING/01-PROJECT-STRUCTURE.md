# Project Structure and Complete Inventory

## 1. Root files

| Path | Responsibility | Used by |
|---|---|---|
| `package.json` | Scripts, runtime dependencies and development dependencies | npm, Vite, TypeScript, Drizzle, Vitest, Playwright |
| `package-lock.json` | Reproducible npm dependency resolution | `npm install` |
| `README.md` | Basic setup and run instructions | Developers |
| `SYSTEM_DESIGN.md` | Target-system architecture/design baseline | Architects; it is not a precise description of every current implementation |
| `.env.example` | Names and safe placeholders for runtime configuration | Developers and deployment setup |
| `.env` | Local environment values; ignored and not a learning source for credentials | Local runtime only |
| `frontend/vite.config.ts` | React/Vite build and `/api` development proxy to port 4000 | Vite |
| `playwright.config.ts` | Browser test project, web servers and isolated test database setup | Playwright |
| `backend/vitest.config.ts` | Node test environment, test discovery, global setup and test database URL | Vitest |
| `frontend/tsconfig.json` | Frontend TypeScript compiler configuration; includes `src` | `npm run typecheck`, Vite |
| `backend/tsconfig.json` | Backend TypeScript compiler configuration; includes `backend/src` | `npm run typecheck`, backend build |
| `.oxlintrc.json` | Oxlint configuration | `npm run lint` |
| `frontend/index.html` | Vite HTML shell containing the `root` element | Browser/Vite |
| `frontend/public/` | Static favicon and SVG icon assets | Vite static serving |

## 2. Frontend tree

```text
frontend/src/
├── main.tsx                 React root, providers and BrowserRouter
├── App.tsx                  route table and auth/role route guards
├── index.css                global/Tailwind CSS
├── api/
│   ├── client.ts            fetch wrapper, refresh retry, API methods, downloads
│   └── types.ts             frontend representations of API/domain objects
├── context/
│   ├── AuthContext.tsx      current user, permissions, login, refresh, logout
│   └── ToastContext.tsx     transient success/error notifications
├── hooks/
│   └── useAsync.ts          loading/error/data lifecycle and formatting helpers
├── components/
│   ├── Layout.tsx           authenticated shell, nav, notifications, account menu
│   ├── ui.tsx               reusable buttons, cards, fields, modal, badges and tables
│   └── offering/             offering-specific panels and forms
├── pages/                   route-level screens
└── assets/                  bundled Vite/React assets
```

`frontend/src/App.tsx:47-89` imports every route-level page. `frontend/src/main.tsx:10-21` wraps the application in `StrictMode`,
`BrowserRouter`, `ToastProvider`, `ConfirmProvider` and `AuthProvider`. Provider order matters: pages can consume auth, toast and
confirmation contexts because those providers are above `App`.

## 3. Backend tree

```text
backend/
├── src/
│   ├── index.ts             HTTP server startup and reminder timer
│   ├── app.ts               Express app, security middleware and router mounts
│   ├── config/env.ts        Zod environment parsing and production secret guard
│   ├── lib/                 shared infrastructure and domain authorization helpers
│   ├── middleware/          authentication, validation and error translation
│   ├── routes/              authenticated REST route modules
│   ├── services/            attainment policy/engine and deadline reminders
│   ├── seed.ts              development data and persisted demonstration evidence
│   └── types/express.d.ts   Express Request.user type augmentation
├── scripts/embedded-db.ts   local embedded PostgreSQL launcher
└── tests/                   Vitest tests, fixtures and database global setup
```

The route modules are mounted under `/api/v1` in `backend/src/app.ts:104-115`. There is no separate controller directory: the route
handlers currently perform validation orchestration, authorization calls and Drizzle operations directly, while reusable calculation
logic is extracted into services.

## 4. Database schema

```text
backend/src/db/
├── schema.ts
└── relations.ts
backend/scripts/
└── ensure-integrity.ts
```

`schema.ts` is the canonical Drizzle schema and `relations.ts` defines relational query paths. `npm run db:push` synchronizes these
definitions and installs the custom cross-table integrity triggers. The repository intentionally has no migration history.

## 5. Tests and documents

- `backend/tests/engine.test.ts`: pure attainment and policy calculations.
- `backend/tests/constraints.test.ts`: database integrity constraints.
- `backend/tests/rbac.test.ts`: login, role and data isolation.
- `backend/tests/workflow.test.ts`: vertical OBE workflow.
- `backend/tests/tutor-panel.test.ts`: tutor-panel integration boundaries.
- `backend/tests/helpers.ts`: disposable scenario factory, tokens and test data helpers.
- `backend/tests/global-setup.ts`: creates `obe_test` and deploys migrations.
- `tests/e2e/critical-flows.spec.ts`: administrator, tutor and student browser flows.
- `tests/e2e/tutor-panel.spec.ts`: existing seeded tutor flows.
- `tests/e2e/tutor-panel-complete.spec.ts`: isolated full tutor workflow.
- `tests/e2e/global-setup.ts`: creates/seeds `obe_e2e` before Playwright.
- `docs/TUTOR_PANEL_*.md`: implementation, architecture, database, checklist and verification history.
- `docs/LEARNING/`: this repository-grounded course.

## 6. Runtime startup sequence

Run `npm run setup` and `npm run dev` from the repository root. The root scripts manage dependencies, database setup and startup;
the development process uses `concurrently` for the API and Vite servers. The browser loads `frontend/index.html`, Vite imports
`frontend/src/main.tsx`, and the API client talks to `/api/v1`; Vite proxies that path to Express at `http://localhost:4000`
(`frontend/vite.config.ts:7-14`).
