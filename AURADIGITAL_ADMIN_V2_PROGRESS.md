# AuraDigital Admin 2.0 — Progress

Percentages count only backlog tasks marked **Done** (implemented, tested, committed). Partial tasks count as zero.

## Release 1 — production deploy (2026-12-06)
Fixes made before release:
- Viewers can no longer read invoices, subscriptions, expenses or overview finance totals through legacy routes (server-side, tested).
- Service worker no longer reloads the page on first install (it reloaded mid-task on every first visit). Regression check added with the service worker enabled.
- Command center no longer delays overview navigation.
- `npm test` 417/417 · admin browser tests pass (ops test 10/10 runs) · mobile acceptance 241 checks, 0 failures · `npm audit --omit=dev` 0 vulnerabilities.

## Milestone 1 — Foundation + mobile shell (2026-12-06)

| Measure | Value |
|---|---|
| Backlog tasks | 132 |
| Done | 44 |
| Partial | 17 |
| Blocked | 4 (DASH-08, PRD-02, PRD-06, INF-01) |
| **Verified progress** | **33.3 %** (44 / 132) |
| Section 21 (mobile) | 21 / 34 done = 61.8 % |
| Deployment status | Not deployed. Branch only. Migration 0042 not applied remotely. |

### Completed
AUD-01…06, FND-01…04, FND-12, FND-13, DASH-01…03, DASH-05, DASH-06, UI-07, PRD-08, FIN-01…03, MOB-01…13, MOB-15, MOB-20…24, MOB-28, MOB-34, QA-02.

### Tests
| Suite | Result |
|---|---|
| Baseline before changes (`npm test`) | 403 / 403 passed |
| `npm test` after milestone 1 | 416 / 416 passed (13 new) |
| `npm run check` (syntax, type check, builds) | passed |
| `npm run test:admin:mobile` (Chromium 8 widths, 239 checks) | 0 failures |
| Safari iOS / Chrome Android real devices | not run (no devices in this environment) |

### Commits
- `1e76808` Admin v2: capability map, product registry, payment ledger and command-center API
- `2cec425` Admin v2: mobile shell, executive command center and installable PWA
- docs commit: backlog, architecture, progress, acceptance

### Modified / added files
`src/admin-permissions.js`, `src/product-registry.js`, `src/admin-command-center.js`, `src/worker-entry.js`, `migrations/0042_admin_v2_finance_foundation.sql`, `admin/index.html`, `admin/mobile-shell.js`, `admin/mobile-shell.css`, `admin/manifest.webmanifest`, `admin/sw.js`, `admin/offline.html`, `admin/icons/*`, `scripts/test-admin-mobile-browser.mjs`, `test/admin-command-center.test.mjs`, `test/admin-mobile-pwa.test.mjs`, `package.json`, the four `AURADIGITAL_ADMIN_V2_*.md` files.

### Blockers
- Real-device Safari/Android testing (MOB-30/31) must be done by a person with devices.
- Applying migration 0042 to staging D1 needs Cloudflare credentials and owner approval.
- AuraControl and infrastructure modules need external read APIs/tokens.
- Profitability needs cost records that do not exist yet.

### Next priority
1. FND-05 + FND-07: capability checks on every legacy route and assignment scoping (security).
2. FIN-05 / FIN-12: link payments to invoices and an owner-reviewed backfill so period revenue reflects history.
3. FND-08 + CRM-01: unified customer identifier and single customer profile.
4. UI-01: grouped desktop navigation with planned modules marked.
5. QA-03/04: staging migration and preview deploy, then MOB-30/31 device runs.
