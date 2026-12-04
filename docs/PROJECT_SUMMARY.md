# OBE Management System — Project Summary

**Project:** Outcome-Based Education (OBE) Attainment & Accreditation Management System
**Stack:** React 19 + TypeScript + Vite + Tailwind · Express 5 + Zod · Prisma 6 · PostgreSQL 18 · Vitest · Playwright

## What We Have Built

A full-stack, multi-user OBE platform with three roles (**Admin, Tutor, Student**) served from one identity model, covering the complete accreditation workflow:

- **Academic structure** — departments → programmes → courses → offerings → enrollments, with academic sessions and single-active invariants.
- **Outcome mapping** — CLO authoring with admin approval, PLO frameworks, CLO↔PLO mapping matrix with frozen-run protection.
- **Assessments & grading** — extended assessment types, questions, rubrics, item↔CLO evidence mapping, once-only submissions, late policies, publish/close lifecycle, audited regrades with full grade history.
- **Attainment engine** — pure, versioned (`attain-v1`) deterministic CLO→PLO calculation with persisted runs, policy snapshots and one-way freeze for accreditation evidence.
- **Reporting** — JSON / CSV (injection-safe) / PDF exports, PLO drill-down, gap analysis, improvement plans.
- **Self-service registration** *(added by collaborator M. Ather, 2026-11-24)* — public signup form with department/programme options; applications enter a PENDING queue with no account or session created; administrators approve (transactional account + student-profile creation, audited, applicant notified) or reject with a mandatory reason.
- **Platform** — JWT + rotating refresh-token auth, account lockout, RBAC with object-level ownership, audit log, in-app notifications, dashboards, policies versioning, profile/settings.

~95 API endpoints across 12 route modules, 23 React pages, 10 additive Prisma migrations, seeded demo dataset, and a full screenshot/diagram documentation set.

## Current Stage

**Feature-complete and independently audited (audit date 2026-11-05); collaborator Registration Module merged (2026-12-04).**

- ✅ **20/20** unit, **94/94** integration/API (incl. 10 registration tests), **32/32** browser E2E tests — newly verified post-merge (2026-12-05, see `docs/POST_MERGE_REGISTRATION_AND_CI_REPORT.md`)
- ✅ Registration migration applied and SQL-verified; clean `typecheck`, `lint` and production builds
- ✅ One concurrency defect found and fixed post-merge (review approve/reject now atomically claim the application; regression-tested)
- ✅ DB integrity scan: zero orphan/duplicate/over-mark violations
- ✅ CI pipeline added (`.github/workflows/ci.yml`): Node 22 + PostgreSQL 18, all suites on every push/PR

## What We Will Build Next

1. **Confirm the first remote CI run** on GitHub and make the check a required branch-protection gate on `main`.
2. **Deployment hardening** — Docker Compose packaging, backup/restore drills, migration rehearsal, health/metrics, secret rotation, load testing.
3. **Frontend performance** — route-based bundle splitting with before/after metrics.
4. **Broader coverage & enhancements** — Firefox/WebKit, mobile widths, WCAG; refresh-token reuse detection, tamper-evident audit chain, external notifications with retries, S3 evidence uploads, attendance/accreditation features via additive migrations.
