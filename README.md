# OBESYSTEM

Outcome-Based Education (OBE) Attainment & Accreditation Management System.

## Overview
A comprehensive full-stack OBE management system featuring role-based access control, curriculum mapping (PEOs, PLOs, CLOs), assessment grading, attainment calculation, and reporting.

- **Frontend:** React 19, Tailwind CSS, Lucide Icons, Recharts, Vite
- **Backend:** Node.js, Express, TypeScript, Drizzle ORM
- **Database:** PostgreSQL

## Project layout

- `frontend/` contains the React application, static assets, and Vite configuration.
- `backend/` contains the API, Drizzle schema and backend tests.
- `docs/`, `SYSTEM_DESIGN.md`, and `Sample Course Folder/` remain at the repository root.
- Root `package.json` provides the shared dependency installation and project commands.

## Getting Started

### Prerequisites
- Node.js 22 LTS or newer
- npm
- System PostgreSQL 16 or newer

### Local development
Run these commands from the repository root.

The app connects only to the installed system PostgreSQL service; it never
starts a second, embedded server. Create a database role and the development
database once, then set `DATABASE_URL` in `.env` to that role's credentials:

```bash
sudo -u postgres createuser --login --pwprompt obe_app
sudo -u postgres createdb --owner=obe_app obe
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to the password entered for `obe_app` before running setup.

```bash
npm run setup
npm run dev
```

`npm run setup` installs dependencies, creates `.env` on the first run, verifies the configured system database, pushes the Drizzle schema, and seeds demo data. It never starts or stops PostgreSQL. Re-running setup preserves your `.env` and existing accounts.

Open the app at `http://localhost:5173` and sign in with `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` from `.env`.

`npm run dev` verifies and uses the configured system PostgreSQL database. Use Ctrl+C in the running terminal to stop the app stack.

### Build & Production
```bash
npm run build
npm start
```

## Verification

```bash
npm run test:unit
npm test
npm run test:e2e
npm run typecheck
npm run lint
npm run build
```

`tests/e2e/` contains Playwright browser tests that exercise the frontend, API, and
PostgreSQL together using isolated databases on the same configured PostgreSQL
server. The Playwright configuration defaults to headed installed Google Chrome.
Integration and browser suites use `obe_test` and `obe_e2e`, not the development
database.

## Continuous Integration

`.github/workflows/ci.yml` runs on every push to `main`, every pull request
targeting `main`, and on manual dispatch. It uses Node.js 22 with a PostgreSQL 18
service container, pushes the schema to a disposable database, and
runs — in order — schema validation, typecheck, lint, unit tests, the full
integration/API suite, production builds, and the headless Chromium browser suite.
Playwright reports and failure traces are uploaded as artifacts when a run fails.
No repository or environment secrets are required.

See [`docs/SYSTEM_REPORT.md`](docs/SYSTEM_REPORT.md) for the complete architecture,
authentication, relationship, security, role-workflow and test-execution audit, and
[`docs/POST_MERGE_REGISTRATION_AND_CI_REPORT.md`](docs/POST_MERGE_REGISTRATION_AND_CI_REPORT.md)
for the post-merge registration verification and CI report.
