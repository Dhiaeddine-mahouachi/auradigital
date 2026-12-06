# AuraDigital Admin 2.0 — Architecture

## 1. Scope

`auradigitalworks.com/admin` is the founder's internal operating system. It is separate from AuraHub (`/hub`, customer-facing) and from Spinflow (kept independent). Everything runs on the existing Cloudflare stack: one Worker (`src/worker-entry.js`), static assets from the repository root, D1 (`env.DB`). No framework migration.

## 2. Audit of the existing implementation (commit `a306058`)

### 2.1 Frontend (`admin/`)
- `index.html` + classic scripts sharing globals (`NAV`, `state`, `api`, `openView`, `canWrite`, `visibleNav`).
- `admin.js` — router (`openView`), legacy resource CRUD (packages, services, portfolio, clients, orders, invoices, subscriptions, expenses), NFC / AuraMenu / QuickSite approval screens, team, audit log, analytics.
- `control-center.js/.css` — 2026 overview (request feed across five request systems, request metrics, quick actions) and group landing pages (Finance, Services & Pricing, Settings).
- Panels injected by reassigning the global `openView`: `menu-access-panel.js`, `aurapops-panel.js`, `workspace-panel-core.js`, `client-panel.js` (+ `crm-panel.js`), `staff-panel.js`, `ops-panel.js`. Load order matters; the chain is fragile (backlog AUD-07).
- Mobile before this branch: sidebar hidden ≤820px and replaced by a `<select>`; 790px-min tables scrolled horizontally; the overview grid used `1fr` so the request table overflowed the page at ≤1050px (fixed, UI-07).

### 2.2 Backend
- `src/worker.js` — login/logout/session, audit log, users, overview counts, analytics, settings, generic resources, NFC/AuraMenu/QuickSite admin.
- Separate modules: `crm.js`, `operations-center.js` (pipeline, tasks, quotes, assignments), `managed-employees.js`, `aurapops-admin.js`, `admin-workspace.js`, `auramenu-dashboard.js`, `global-pricing.js`, `ai-employee.js`.
- Auth: `admin_sessions` cookie `__Host-aura_admin`, 8-hour sessions, bcrypt/PBKDF2 hashes, login rate limiter, same-origin check on writes, audit log.

### 2.3 Permissions (as found)
Roles are `owner | manager | viewer` (CHECK constraint). Enforcement is per module and inconsistent:
- Global in `worker.js`: viewers cannot write; owner-only users and audit log.
- `global-pricing.js` and `ai-employee.js`: owner/manager.
- Viewers can read every legacy list including invoices and expenses (finance is not restricted).
- No assignment scoping; employees use separate portals.

### 2.4 Data findings
- Customers live in `clients` (CRM) and separately in `customer_users` (AuraHub), each request table (`nfc_requests`, `auramenu_requests`, `quicksite_projects`, `aurapops`), and `employee_clients`. `crm_links` connects some of them. No single customer identifier (FND-08).
- `invoices` have no currency and no paid date; "revenue" on the old overview was the sum of paid invoices with no period. Expenses have no currency. Shop orders are TRY-only with `paid_at`. Two pricing systems coexist (`settings` legacy prices and `global_pricing_*`).
- Migrations 0006–0020 are absent; those tables are created at runtime with `CREATE TABLE IF NOT EXISTS` in module code.

## 3. Target architecture

```
Browser (/admin, PWA)                      Worker (src/worker-entry.js)
 ├─ legacy panels (admin.js …)  ───────►  legacy /api/admin/* routes (unchanged)
 ├─ mobile-shell.js                         │
 │    bottom nav, sheets, quick actions     ├─ admin-command-center.js  /api/admin/v2/*
 │    command center ───────────────────►   │     ├─ admin-permissions.js  (capabilities)
 └─ sw.js (static shell only)               │     └─ product-registry.js   (products)
                                            └─ D1: legacy tables + admin_payments, admin_revenue_targets
```

### 3.1 Decisions
| # | Decision | Reason |
|---|---|---|
| D1 | New endpoints live under `/api/admin/v2/` in a separate module | Backward compatibility; legacy routes untouched |
| D2 | Capabilities, not role names, are checked in new code | Roles can grow (sales, finance…) without touching every route |
| D3 | Finance is hidden from viewers server-side (`finance: null`, `restricted: ["finance"]`) | Spec: server-side permissions, not hidden UI |
| D4 | Collected revenue comes only from a dated, currency-explicit ledger (`admin_payments`) | Invoices have no paid date/currency; estimating would invent numbers |
| D5 | Amounts stored in minor units; no currency conversion until rate records exist | Avoid misleading totals |
| D6 | Payments are voided, never deleted | Auditability; "never delete customer data" |
| D7 | Metrics return `null` with a reason when the source does not exist | "Never display invented numbers" |
| D8 | Products declare status `active/partial/planned` in one registry | UI never shows planned modules as operational |
| D9 | Mobile shell is an additive script loaded last, calling `openView` at click time | Works with the existing monkey-patch chain without rewriting it |
| D10 | Service worker never intercepts `/api/*`; caches only static `/admin/` files; purge on logout | "Never cache sensitive customer or financial information" |
| D11 | Daily briefing is deterministic facts, labelled as such; AI briefing is Phase 6 | Distinguish facts from recommendations |

### 3.2 v2 API contract
| Route | Capability | Notes |
|---|---|---|
| `GET /api/admin/v2/me` | any admin | user + capability list |
| `GET /api/admin/v2/registry` | any admin | product registry |
| `GET /api/admin/v2/command-center?from&to` | `dashboard.view` (+ `finance.view` for finance block) | UTC dates, YYYY-MM-DD |
| `GET /api/admin/v2/finance/payments?limit&offset` | `finance.view` | paginated |
| `POST /api/admin/v2/finance/payments` | `finance.write` | amount, currency (TRY/USD/EUR/TND), productKey, clientId?, invoiceId?, receivedAt, method, reference, notes |
| `POST /api/admin/v2/finance/payments/:id/void` | `finance.write` | sets `voided_at` |
| `PUT /api/admin/v2/finance/targets` | `finance.targets` (owner) | period YYYY-MM, amount, currency, productKey? |

### 3.3 Capability map (today)
- owner: all.
- manager: dashboard, finance view/write, CRM, products, ops, Auri, infrastructure view. Not team, audit, targets, pricing publish.
- viewer: dashboard, CRM view, products view, ops view.
Planned roles (administrator, sales, developer, designer, marketing, finance, support) are defined in `PLANNED_ROLES` and need FND-06 before assignment.

## 4. Mobile and PWA
- Breakpoints: ≤820px mobile shell (bottom nav, FAB, sheets); ≤620px tables become cards; ≤1050px overview grid fix.
- Files: `admin/mobile-shell.js`, `admin/mobile-shell.css`, `admin/manifest.webmanifest`, `admin/sw.js`, `admin/offline.html`, `admin/icons/*` (resized from the official `auradigital-mark-20260928.png`, colours unchanged). Auri is shown only from the existing `media/auri/studio-v1/avatar.webp`.
- CSP compatibility: no inline scripts; manifest and worker are same-origin (`script-src 'self'`, `manifest-src 'self'`).
- `/admin/*` keeps `Cache-Control: no-store`; the service worker's own cache holds only static shell files.

## 5. Migrations
- `0042_admin_v2_finance_foundation.sql`: `admin_payments`, `admin_revenue_targets` + indexes. Additive and idempotent; also created at runtime by the module (same pattern as the operations center).
- Not yet applied to any remote database.

## 6. Rollback strategy
1. Frontend: remove the `mobile-shell.css/js` tags and manifest link from `admin/index.html` (single commit revert of `2cec425`). To retire the service worker on clients, ship `sw.js` that calls `self.registration.unregister()` and deletes `aura-admin-shell-*` caches.
2. Backend: revert the two-line hook in `worker-entry.js`; legacy routes are unaffected.
3. Data: new tables can stay (unused) — no rollback migration needed and no existing table was altered.

## 7. Testing
- `test/admin-command-center.test.mjs` — permissions, registry, metrics from fixtures, validation, voiding, audit, migration safety.
- `test/admin-mobile-pwa.test.mjs` — manifest, metadata, service-worker API bypass, CSS requirements.
- `scripts/test-admin-mobile-browser.mjs` (`npm run test:admin:mobile`) — Chromium at 320/375/390/393/414/430/768/1024, 10 views, overflow, touch targets, sheets, quick actions, payment POST, contact links, RTL, dark mode, viewer role.
