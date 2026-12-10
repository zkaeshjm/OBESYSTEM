# Complete File Reference

This is a path-oriented index. Detailed behavior is expanded in the numbered learning documents and later lessons.

## Root/configuration

| Path | Reference |
|---|---|
| `package.json` | scripts and dependencies |
| `README.md` | setup summary |
| `SYSTEM_DESIGN.md` | target architecture, not a line-by-line current implementation |
| `.env.example` | configuration contract |
| `frontend/vite.config.ts` | Vite/Tailwind/proxy |
| `playwright.config.ts` | browser test servers/project |
| `backend/vitest.config.ts` | test discovery/global setup |
| `frontend/tsconfig.json` / `backend/tsconfig.json` | TypeScript scopes |
| `.oxlintrc.json` | lint configuration |
| `frontend/index.html` | browser HTML shell |

## Frontend entry, state and API

| Path | Reference |
|---|---|
| `frontend/src/main.tsx` | React root/providers/router |
| `frontend/src/App.tsx` | route table and guards |
| `frontend/src/api/client.ts` | fetch, retry, API methods, downloads |
| `frontend/src/api/types.ts` | response/domain TypeScript types |
| `frontend/src/context/AuthContext.tsx` | session/user/permissions |
| `frontend/src/context/ToastContext.tsx` | toast state |
| `frontend/src/hooks/useAsync.ts` | request lifecycle and display formatters |
| `frontend/src/components/ui.tsx` | UI/accessibility primitives |
| `frontend/src/components/Layout.tsx` | authenticated shell/navigation/notifications |
| `frontend/src/index.css` | global styling |

## Frontend pages

| Path | Main responsibility |
|---|---|
| `frontend/src/pages/Login.tsx` | login form |
| `frontend/src/pages/Dashboard.tsx` | role-specific dashboard |
| `frontend/src/pages/Departments.tsx` | admin departments |
| `frontend/src/pages/Programs.tsx` | admin programmes |
| `frontend/src/pages/Semesters.tsx` | admin sessions |
| `frontend/src/pages/Courses.tsx` | course catalogue |
| `frontend/src/pages/CourseDetail.tsx` | CLOs, criteria, PLO mappings, offerings |
| `frontend/src/pages/Offerings.tsx` | offering list |
| `frontend/src/pages/OfferingDetail.tsx` | offering tabs, roster and panels |
| `frontend/src/pages/AssessmentDetail.tsx` | items, submissions, grading, history |
| `frontend/src/pages/PLOs.tsx` | PLO framework and mapping entry |
| `frontend/src/pages/PloDrillDown.tsx` | scoped PLO provenance view |
| `frontend/src/pages/CloPloMapping.tsx` | mapping matrix |
| `frontend/src/pages/Reports.tsx` | charts/tables/CSV/PDF export |
| `frontend/src/pages/Notifications.tsx` | notification list |
| `frontend/src/pages/Profile.tsx` | profile and password links |
| `frontend/src/pages/Settings.tsx` | settings/session actions |
| `frontend/src/pages/Users.tsx` | admin users/students |
| `frontend/src/pages/AuditLog.tsx` | admin audit search |
| `frontend/src/pages/Policies.tsx` | admin attainment policies |
| `frontend/src/pages/NotFound.tsx` | unmatched route |

## Offering components

| Path | Responsibility |
|---|---|
| `frontend/src/components/offering/AssessmentFormModal.tsx` | assessment/items/rubric/CLO mapping form |
| `frontend/src/components/offering/AttainmentPanel.tsx` | stored run result display |
| `frontend/src/components/offering/EnrollmentModal.tsx` | admin enrollment form |
| `frontend/src/components/offering/MaterialsPanel.tsx` | learning material CRUD |
| `frontend/src/components/offering/PlansPanel.tsx` | improvement plan CRUD |
| `frontend/src/components/offering/RosterProgressPanel.tsx` | roster evidence/progress display |

## Backend infrastructure

| Path | Reference |
|---|---|
| `backend/src/index.ts` | listener and reminder schedule |
| `backend/src/app.ts` | Express middleware/router/static host |
| `backend/src/config/env.ts` | environment parsing |
| `backend/src/lib/db.ts` | Drizzle connection and transaction types |
| `backend/src/lib/tokens.ts` | access/refresh tokens |
| `backend/src/lib/password.ts` | bcrypt wrapper |
| `backend/src/lib/authorization.ts` | ownership/viewer helpers |
| `backend/src/lib/audit.ts` | audit writes |
| `backend/src/lib/notify.ts` | notification writes/deduplication |
| `backend/src/lib/http.ts` | response/pagination helpers |
| `backend/src/lib/errors.ts` | typed application errors |
| `backend/src/lib/async-handler.ts` | async Express adapter |
| `backend/src/lib/logger.ts` | Pino logger |
| `backend/src/middleware/auth.ts` | authentication and role gates |
| `backend/src/middleware/validate.ts` | Zod request validation |
| `backend/src/middleware/error.ts` | error response mapping |

## Backend routes and services

| Path | Responsibility |
|---|---|
| `backend/src/routes/auth.ts` | login/session/profile/password |
| `backend/src/routes/structure.ts` | departments/programmes/sessions/courses/users/students |
| `backend/src/routes/offerings.ts` | offerings/enrollment/roster progress |
| `backend/src/routes/outcomes.ts` | CLO/PLO/mappings/measurement criteria |
| `backend/src/routes/assessments.ts` | assessment/evidence/grading lifecycle |
| `backend/src/routes/attainment.ts` | policies/runs/freeze/student progress |
| `backend/src/routes/reports.ts` | report data/PLO drilldown/CSV/PDF |
| `backend/src/routes/dashboard.ts` | role-specific metrics |
| `backend/src/routes/notifications.ts` | notifications/reminders |
| `backend/src/routes/audit.ts` | admin audit queries |
| `backend/src/routes/plans.ts` | improvement plans |
| `backend/src/routes/materials.ts` | course materials |
| `backend/src/services/attainment/engine.ts` | pure calculation |
| `backend/src/services/attainment/policy.ts` | policy validation/defaults |
| `backend/src/services/attainment/blueprint.ts` | assessment blueprint rules |
| `backend/src/services/attainment-service.ts` | evidence loading + persistence |
| `backend/src/services/deadline-reminders.ts` | reminder job |
| `backend/src/seed.ts` | development seed |
| `backend/scripts/embedded-db.ts` | local PostgreSQL process |

## Database and tests

| Path | Reference |
|---|---|
| `backend/src/db/schema.ts` | Drizzle tables, enums and constraints |
| `backend/src/db/relations.ts` | Drizzle relational query definitions |
| `backend/scripts/ensure-integrity.ts` | idempotent cross-table PostgreSQL triggers |
| `backend/tests/helpers.ts` | scenario factory and token helpers |
| `backend/tests/global-setup.ts` | `obe_test` setup/schema push |
| `backend/tests/setup.ts` | Drizzle connection close |
| `backend/tests/engine.test.ts` | pure engine |
| `backend/tests/constraints.test.ts` | database constraints |
| `backend/tests/rbac.test.ts` | auth/RBAC |
| `backend/tests/workflow.test.ts` | vertical workflow |
| `backend/tests/tutor-panel.test.ts` | tutor panel |
| `tests/e2e/global-setup.ts` | isolated browser database |
| `tests/e2e/critical-flows.spec.ts` | critical role flows |
| `tests/e2e/tutor-panel.spec.ts` | tutor panel browser flows |
| `tests/e2e/tutor-panel-complete.spec.ts` | full isolated tutor workflow |
