# OBE Management System — Post-Merge Registration Verification & CI Report

> **Execution date:** 2026-12-05 (local verification) · report committed 2026-12-05
> **Scope:** post-merge verification of the collaborator Registration Module (M. Ather, commit `6c5c77e`), safe migration application, full regression, new browser coverage, and the CI pipeline implementation.
> **Evidence rule:** every number under "newly executed" was produced during this task by running the project's own scripts against real PostgreSQL and real browsers. Historical figures from the 2026-11-05 audit are marked **historical** and were not re-counted as new evidence.

---

## 1. Executive summary

The Registration Module merged from the collaborator was **verified end-to-end and is sound**. The migration was inspected (purely additive), applied through the project's established `prisma migrate deploy` workflow, and validated at the SQL level. The integration suite passes 94/94 (including 8 collaborator registration tests plus 2 new concurrency regression tests), the browser suite passes 32/32 twice consecutively in CI mode (including 3 new registration-lifecycle scenarios), typecheck, lint and both production builds are clean.

One **genuine concurrency defect** was found in code review and fixed with two minimal additive changes: the reject endpoint used check-then-update (a rejection racing an approval could overwrite an APPROVED application, leaving a created account attached to a REJECTED request), and the approval's status check sat outside its transaction. Both now claim the PENDING application atomically inside their transactions; regression tests race the real endpoints over real PostgreSQL.

A GitHub Actions pipeline (`.github/workflows/ci.yml`) now runs the complete verification chain — Node 22, PostgreSQL 18 service container, isolated test databases, migrations, unit + integration + browser suites, typecheck, lint, production builds, and failure-only artifact upload. Every CI command was executed locally with Node 22 before the workflow was committed. Remote execution status is reported in §11.

## 2. Repository and merge inspection

- Branch `main`, remote `origin` (`github.com/zkaehjm/OBESYSTEM`). At task start the local branch was ahead 2 (the merge commit `38b6900` and the local documentation pass `56577de`) and behind 0 after fetch; nothing was rebased or rewritten.
- Merge inspection: collaborator commit `6c5c77e` "Registeration Module Added" — 15 files, +1,585/−431. The prior merge `38b6900` had combined it with the local documentation pass with **zero conflicts**.
- Changed files reviewed: `server/src/routes/auth.ts` (public register + options), `server/src/routes/structure.ts` (review queue), `prisma/schema.prisma` + migration, `src/pages/Register.tsx`, `src/pages/RegistrationRequests.tsx`, `src/api/*`, `src/App.tsx`, `src/components/Layout.tsx`, `src/pages/Login.tsx`, `server/tests/registration.test.ts`, `server/tests/helpers.ts`, `package.json`/lockfile.
- Scripts used are exactly the repository's own: `npm run db:migrate`, `npm run db:seed`, `npm run test:unit`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npx playwright test`.
- Node 22 (v22.14.0) from the machine's portable installation (`~/.local/node22`) was used for every command; the system Node 18 was untouched and remains the machine default.
- Existing test infrastructure confirmed: `server/tests/global-setup.ts` refuses any database not named `*_test`; `e2e/global-setup.ts` drops/recreates/seeds `obe_e2e` on every run. Both auto-start the embedded PostgreSQL with the documented NTFS/FUSE fallback.

## 3. Registration architecture (as merged — audited, not rebuilt)

- **Public submission** `POST /api/v1/auth/register` (Zod `registerSchema`, 10/hour rate limit, skipped in tests): role restricted to `TUTOR|STUDENT` (admin self-sign-up impossible), password policy (10+ chars, letter + number), department/programme references validated server-side against active records, `departmentId` **derived from the programme server-side** for students, roll-number conflicts checked against existing profiles *and* pending requests. Stores `RegistrationRequest` only — no `User`, no `StudentProfile`, no tokens, no session. Audit row with `actor: null`; all active admins notified. The partial unique index on `("email") WHERE status='PENDING'` is the last-line concurrency defence (P2002 → controlled 409).
- **Reference data** `GET /api/v1/auth/register/options` (public, rate-limited): active departments/programmes only, no user or enrolment data.
- **Review queue** `GET /api/v1/registration-requests` (`adminOnly`): paginated, status filter + counts, select list excludes `passwordHash` and any non-applicant data.
- **Approval** `POST /registration-requests/:id/approve` (`adminOnly`): PENDING guard, role-specific completeness checks, duplicate email/rollNo guard, single transaction creating exactly one `User` (+ nested `StudentProfile` for students), audit `APPROVE`, applicant notification "Account approved".
- **Rejection** `POST /registration-requests/:id/reject` (`adminOnly`): reason required (3–500 chars), preserves the record with `decisionNote`/`reviewedById`/`reviewedAt`, audit `REJECT`, applicant notified.
- **Frontend**: public `Register.tsx` (role toggle, confirmation state, links from Login) and admin-only `RegistrationRequests.tsx` (tabs, search, confirm/reject modals, toasts, list reload).

## 4. Registration security and validation findings

Verified by executed tests (§6) and code review:

| Invariant | Result |
|---|---|
| Valid application → exactly one PENDING request | ✅ test-executed |
| No User / StudentProfile / JWT / refresh token / session at submission | ✅ test-executed (DB counts + login 401) |
| Applicant cannot sign in before approval | ✅ test-executed |
| Admin self-sign-up rejected | ✅ test-executed (schema forbids ADMIN) |
| Duplicate open application per email refused | ✅ test-executed + DB partial unique index |
| Roll-number conflicts (profile + pending) refused | ✅ test-executed |
| Invalid/malformed payloads rejected by Zod | ✅ test-executed |
| Department/programme must reference active records | ✅ code-verified + test-executed |
| Review queue admin-only (401 anonymous / 403 tutor, student) | ✅ test-executed |
| Processed applications cannot be re-processed (409) | ✅ test-executed |
| Approval is transactional; concurrent approvals yield one account | ✅ test-executed (new) |
| Concurrent reject can never overwrite an approval | ✅ test-executed (new, after fix §13-D1) |
| Applicant password stored hashed (`passwordHash` never selected in list API) | ✅ code-verified |

No IDOR path was found: review endpoints take the request id from the URL, exist-check it, and sit behind `adminOnly`; students have no endpoint returning another applicant's data. Validation errors return field messages without echoing database internals.

## 5. Migration review and application result

- `20261124164142_registration_requests` inspected in full: creates enum `RegistrationStatus`, table `registration_requests`, three indexes (including the partial unique pending-email index) and four FKs (`SET NULL`). **Purely additive — no DROP/ALTER of existing academic objects.**
- Development database `obe` (embedded PostgreSQL 18, port 5433) was confirmed **brand-new and empty** immediately before migration (0 tables, 0 recorded migrations) — created by the launcher during this session, so no valuable records were at risk; the documented provisioning path for an empty database is `db:migrate` + `db:seed`, which is what was run.
- Post-application SQL verification (newly executed): 10/10 migrations recorded; all 4 indexes and 4 FKs present; seed intact (18 users, 1 department, 2 programmes, 9 CLOs, 4 assessments, 7 items, 36 submission grades, 2 attainment runs, 11 CLO–PLO mappings); `registration_requests` empty; integrity scan: **0 orphans, 0 duplicate emails, 0 duplicate roll numbers**.
- `prisma migrate status` equivalent confirmed "No pending migrations" (output of subsequent `migrate deploy` runs and test global-setups).

## 6. Registration API test results (newly executed, isolated `obe_test` database)

| Suite | Command | Executed | Passed | Failed | Skipped |
|---|---|---:|---:|---:|---:|
| Registration (collaborator, 8) | `npx vitest run server/tests/registration.test.ts` | 8 | 8 | 0 | 0 |
| Registration concurrency (new, 2) | same file after fix | 2 | 2 | 0 | 0 |
| Full integration set (8 files) | `npm test` | 94 | 94 | 0 | 0 |

New concurrency regression tests race two approvals, and an approval against a rejection, through the real Express app and real PostgreSQL via `Promise.allSettled` — asserting exactly one 200 + one 409, exactly one `User`, no partial commits, and status/decision consistency.

## 7. Registration Playwright results (newly executed, `obe_e2e`, real headed Chrome locally and headless chromium in CI mode)

`e2e/registration-lifecycle.spec.ts` — 3 scenarios, all passing (locally headed **and** twice in CI mode):

- **Scenario A — lifecycle:** anonymous public form → options loaded from API/database → submission → confirmation → no authenticated session (protected route redirects to login) → no User/StudentProfile (admin API roster search) → admin reviews queue in the real UI → approve → status Pending → Approved in UI → exactly one active STUDENT account via API → `APPROVE` audit row with applicant email → sign-out → first login with the password the applicant chose → Profile shows the created roll number and `BSCS — BS Computer Science` relationship.
- **Scenario B — rejection:** separate application → empty reason blocked (dialog stays open) → valid reason → `REJECTED` + stored reason visible in UI → `REJECT` audit row → zero accounts → direct login attempt 401.
- **Scenario C — authorization & finality (self-contained, order-independent):** anonymous approve 401 → tutor queue/approve 403 → rejected application cannot be re-approved or re-rejected (409/409). Creates its own rejected application via API so it never depends on Scenarios A/B.

Concurrency (Scenario D) is deliberately covered at the API level (§6) where simultaneous requests genuinely interleave on the database; racing clicks in a browser would only re-test the same atomic claim with flakiness. Traces/videos on failure follow the existing `retain-on-failure` config.

## 8. Full regression results (newly executed)

| Check | Command | Executed | Passed | Failed | Skipped |
|---|---|---:|---:|---:|---:|
| Unit (attainment engine) | `npm run test:unit` | 20 | 20 | 0 | 0 |
| Integration/API (incl. registration) | `npm test` | 94 | 94 | 0 | 0 |
| Browser E2E, headed Chrome (local default) | `npx playwright test` | 32 | 32 | 0 | 0 |
| Browser E2E, headless chromium (CI mode) | `PW_HEADLESS=1 PW_CHANNEL=chromium npx playwright test` | 32 | 32 | 0 | 0 (×2 consecutive) |
| Typecheck (both tsconfigs) | `npm run typecheck` | — | clean | 0 | — |
| Lint (deny-warnings) | `npm run lint` | — | clean | 0 | — |
| Production build (server + web) | `npm run build` | — | success | 0 | — |

Notes: the 32-test browser suite supersedes the historical 28 (the documentation pass added one auth test; this task added three registration tests). One first-run headless failure (cold Vite transform) did not reproduce in two consecutive clean runs. Historical baseline (20/20 · 84 · 28/28) was **not** re-counted as new evidence.

Test hygiene confirmed: suites run serially by config (`fileParallelism: false`, workers 1); `obe_test` is wiped per test via `resetDb`; `obe_e2e` is dropped/recreated/seeded per run; test data is uniquely identifiable; nothing writes to the development database (`*_test` guard in global setup).

## 9. Typecheck, lint and build results

See §8 table — all clean with Node 22.14.0. The only build output note is the pre-existing chunk-size advisory (route-level code splitting remains a backlog item, unchanged by this task).

## 10. CI architecture and workflow

`.github/workflows/ci.yml` — single `verify` job (one dependency install, one PostgreSQL provisioning, no duplicated work):

- **Triggers:** push to `main`, pull requests targeting `main`, `workflow_dispatch`. Concurrency group per ref cancels superseded runs.
- **Runtime:** `actions/setup-node@v4` with Node 22 + npm lockfile cache; `postgres:18` service container on `localhost:5433` with `pg_isready` health checks.
- **Stage 1:** `npm ci` → `prisma validate` → `npm run typecheck` → `npm run lint`.
- **Stage 2:** `npm run db:migrate` (established migration mechanism; test DBs are created/migrated by the existing global-setups, which refuse non-`*_test` names) → `npm run test:unit` → `npm test`.
- **Stage 3:** `npm run build` (server + web).
- **Stage 4:** `npx playwright install --with-deps chromium ffmpeg` → `npx playwright test` with the documented CI override (`PW_HEADLESS=1 PW_CHANNEL=chromium`).
- **Artifacts:** `playwright-report/` + `test-results/` uploaded **only on failure**, 7-day retention, `if-no-files-found: ignore`. No `.env`, dumps, applicant data or credentials are in those paths; `.gitignore` blocks them from version control.
- Every stage runs the identical command that was executed locally during this task (§8).

## 11. CI security configuration and remote execution status

- Least-privilege `permissions: contents: read`; no `continue-on-error` anywhere; job timeout 40 minutes.
- **No secrets are required or referenced** — the only credentials are the disposable `postgres:postgres` service credentials and the test-only JWT secrets already baked into the repository's test configs, so fork pull requests receive nothing privileged.
- Third-party actions are first-party GitHub actions pinned to major versions (`actions/checkout@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`); no untrusted actions.
- **Remote execution:** the workflow is committed locally, but the push is blocked by repository write permissions (§15), so **remote GitHub Actions execution is explicitly pending** — no workflow run exists on GitHub yet. Local execution of every identical CI command is fully verified (§8).

## 12. Database integrity results (newly executed)

- Development DB: 0 orphan profiles/enrollments/item-CLOs/mappings; 0 duplicate emails; 0 duplicate roll numbers; academic row counts stable before/after registration verification.
- Test DBs: disposable, recreated per run, `*_test` naming enforced by code.

## 13. Defects found and fixes

| # | Severity | Defect | Root cause | Fix | Regression test |
|---|---|---|---|---|---|
| D1 | Medium | A rejection racing an approval could overwrite an APPROVED application (created account left attached to a REJECTED request); approval's PENDING check sat outside its transaction | Check-then-update (TOCTOU) on `registration_requests.status` in both endpoints | Both endpoints now claim the application atomically inside their transaction with `updateMany({ where: { id, status: 'PENDING' } })`; zero rows claimed → controlled 409 and full rollback (no account created) | `registration.test.ts`: "lets only one of two simultaneous approvals create the account", "never lets a concurrent rejection overwrite an approval" |
| D2 | Low (environment) | Local headless runs failed before launch: Playwright ffmpeg/chromium-1248 missing from the browser cache | Local cache lacked the exact browser builds; CI installs browsers via `npx playwright install --with-deps chromium ffmpeg` | Installed the matching builds locally; CI step performs the same install | CI-mode E2E runs 32/32 twice consecutively |

## 14. Files changed

| File | Change |
|---|---|
| `server/src/routes/structure.ts` | Atomic status claim in approve + reject (D1 fix) |
| `server/tests/registration.test.ts` | +2 concurrency regression tests |
| `e2e/registration-lifecycle.spec.ts` | New: 3 registration lifecycle scenarios |
| `.github/workflows/ci.yml` | New: CI pipeline |
| `docs/POST_MERGE_REGISTRATION_AND_CI_REPORT.md` | New: this report |
| `README.md` | Node 22, test & CI documentation |
| `docs/SYSTEM_REPORT.md` | Dated post-merge addendum only (history preserved) |
| `docs/PROJECT_SUMMARY.md`, `docs/Project_Summary.docx` | Refreshed one-page summary |

## 15. Git commits and push status

- Local HEAD after work: four commits on `main` — `fix:` atomic registration review (+2 regression tests), `test:` registration browser workflow, `ci:` pipeline, `docs:` report/README/addendum/summary — on top of the preserved collaborator merge history. No history was rewritten and no force push was attempted.
- **Push blocked by permissions.** `git push origin main` failed with
  `remote: Permission to zkaeshjm/OBESYSTEM.git denied to zkaeshjm4-spec` (HTTP 403).
  The locally authenticated GitHub CLI account (`zkaeshjm4-spec`) has read but not write access to the repository owned by `zkaeshjm`. Per the task's git-safety rules the push was abandoned without workarounds; the commits remain safe on the local `main`. A collaborator with write access must either push this branch or grant the account write permission. Remote HEAD verified unchanged at `6c5c77e`.

## 16. Remaining risks and blockers

- **Remote CI result pending confirmation** — the workflow is committed, but its first GitHub Actions run must be observed on GitHub to claim remote success (no secrets are involved, so no fork-PR privilege risk).
- The one-off first-run headless E2E flake (cold Vite transform) did not reproduce in two consecutive runs; a future hardening could pre-warm or raise the webServer timeout.
- Route-level bundle splitting (500 kB advisory), external notification delivery, S3 evidence storage and non-Chromium browser coverage remain pre-existing backlog items, unchanged by this task.

## 17. Exact next steps

1. **Push the four local commits** — a collaborator with write access to `zkaeshjm/OBESYSTEM` must push `main` (or grant write permission to the `zkaeshjm4-spec` account); no history rewrite is needed, a normal push suffices.
2. Observe the first remote GitHub Actions run on `main`; fix any runner-specific issue it surfaces.
3. Require the CI check as a branch-protection gate on `main`.
4. Proceed to deployment hardening (Docker Compose packaging, backup/restore drills, secret rotation) only after the CI gate is green on remote.
