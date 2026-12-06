# AuraDigital Admin 2.0 — Master backlog

Branch: `codex/auradigital-admin-v2` · Scope: `/admin` (internal), not AuraHub.
Status values: **Done** (implemented, tested, committed) · **Partial** (part delivered, remainder named) · **Todo** · **Blocked** (needs an external decision or integration).
Priority: P0 (security / data integrity / blocker), P1 (core business value), P2 (important), P3 (nice to have).
Commits: `1e76808` = foundation API · `2cec425` = mobile shell + PWA · `docs` = the commit that adds these documents.
Test evidence: `T-cc` = `test/admin-command-center.test.mjs`, `T-pwa` = `test/admin-mobile-pwa.test.mjs`, `T-mob` = `npm run test:admin:mobile` (Chromium, 8 widths), `T-all` = full `npm test` (416/416).

Progress is counted only from tasks marked Done. See `AURADIGITAL_ADMIN_V2_PROGRESS.md`.

## Phase 0 — Audit and preparation

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| AUD-01 | Audit admin frontend, Worker APIs, D1 schema, auth and permissions | P0 | — | Findings documented with file references | Done | ARCHITECTURE §2 | docs |
| AUD-02 | Document current and target architecture | P0 | AUD-01 | ARCHITECTURE.md covers modules, data, auth, decisions | Done | ARCHITECTURE | docs |
| AUD-03 | Create isolated branch `codex/auradigital-admin-v2` | P0 | — | Branch exists, main untouched | Done | `git branch` | 1e76808 |
| AUD-04 | Establish regression baseline | P0 | — | Baseline `npm test` recorded (403/403) before changes | Done | PROGRESS §Tests | 1e76808 |
| AUD-05 | Add admin-specific regression tests to `npm test` | P0 | AUD-04 | New tests run in CI command | Done | T-cc, T-pwa | 2cec425 |
| AUD-06 | Browser acceptance harness for admin | P1 | — | Script runs Chromium against stubbed API and fails on layout/touch defects | Done | T-mob | 2cec425 |
| AUD-07 | Replace monkey-patched `openView` chain with a view registry | P2 | AUD-02 | Panels register views; no global reassignment; all views still open | Todo | — | — |
| AUD-08 | Inventory every `/api/admin/*` route with role requirements | P1 | AUD-01 | Table in ARCHITECTURE kept current; test asserts each route rejects anonymous calls | Partial (inventory done, route test pending) | ARCHITECTURE §2.3 | docs |

## Phase 1 — Shared business foundation

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| FND-01 | Central capability map (`src/admin-permissions.js`) | P0 | AUD-01 | Roles → capabilities; `can()/requireCapability()`; unit-tested | Done | T-cc "capability map" | 1e76808 |
| FND-02 | Shared product registry (`src/product-registry.js`) | P1 | AUD-01 | Every product has status active/partial/planned + missing deps; planned never routable | Done | T-cc "registry" | 1e76808 |
| FND-03 | `/api/admin/v2/*` module with auth, same-origin and capability checks | P0 | FND-01 | 401 anonymous, 403 cross-origin writes / insufficient role | Done | T-cc | 1e76808 |
| FND-04 | Additive migration 0042 (payments, revenue targets) | P0 | — | No DROP/DELETE/UPDATE; idempotent | Done | T-cc "migration" | 1e76808 |
| FND-05 | Apply capability checks to legacy routes (`/api/admin/clients`, invoices, …) | P0 | FND-01 | Viewer/manager limits enforced by capability, tests per route | Partial (invoices/subscriptions/expenses, overview finance fields and ops invoice/renewal alerts now require `finance.view`; remaining routes pending) | audit-regression "viewers cannot read financial records" | release |
| FND-06 | Extend `admin_users.role` to planned roles via additive table (`admin_user_roles`) | P1 | FND-01 | Sales/developer/finance/etc. assignable without rewriting CHECK; tests | Todo | — | — |
| FND-07 | Assignment-scoped access (employees see only assigned customers/projects) | P0 | FND-06 | Server filters by assignment; test proves no leakage | Todo | — | — |
| FND-08 | Unified customer identifier linking `clients`, `customer_users`, request tables | P0 | AUD-01 | `crm_links` extended or `customer_identity_map`; every request resolvable to one client | Partial (`crm_links` exists for some kinds) | — | — |
| FND-09 | Normalized status model across nfc/auramenu/quicksite/aurapops/orders | P1 | FND-02 | One mapping table; UI uses it | Todo | — | — |
| FND-10 | Pagination for legacy list endpoints | P1 | — | `limit/offset` honoured; default page size; tests | Partial (v2 payments paginated) | T-cc | 1e76808 |
| FND-11 | Rate limiting on admin write routes | P1 | — | Per-admin limiter on POST/PUT/PATCH/DELETE | Todo | — | — |
| FND-12 | Input validation schemas for v2 contracts | P0 | FND-03 | Invalid amounts/currencies/dates/products/clients rejected | Done | T-cc "payments validate" | 1e76808 |
| FND-13 | Audit log for all v2 writes | P0 | FND-03 | create/void/target writes logged | Done | T-cc audit assertions | 1e76808 |
| FND-14 | Session hardening review (rotation, idle timeout, device list, revoke-all) | P0 | — | Documented policy + tests | Todo | — | — |
| FND-15 | Error monitoring hooks (structured error events for admin APIs) | P2 | — | 5xx in admin APIs produce a security_events/observability record | Todo | — | — |

## Phase 2 — Administration interface

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| DASH-01 | Executive metrics API (`/api/admin/v2/command-center`) | P1 | FND-03 | Collected today/week/month/year per currency, outstanding & overdue invoices, expenses, net cash, MRR/ARR, subscriptions, renewals, leads, active customers, win rate, overdue tasks, pending requests; null + reason when unrecorded | Done | T-cc "real records only" | 1e76808 |
| DASH-02 | Executive command center on the overview | P1 | DASH-01 | Renders above legacy overview on all widths; drill-down buttons open source views | Done | T-mob | 2cec425 |
| DASH-03 | Priority action center | P1 | DASH-01 | Paid-awaiting-approval, overdue invoices/tasks, renewals, unpaid requests ranked by severity | Done | T-cc, T-mob | 1e76808 |
| DASH-04 | Date filtering | P1 | DASH-01 | Today/week/month/year presets | Partial (custom from/to supported by API, UI picker pending) | T-cc "date range" | 2cec425 |
| DASH-05 | Monthly revenue target with progress | P1 | FIN-02 | Owner sets target; progress from ledger | Done | T-cc, T-mob | 2cec425 |
| DASH-06 | Daily briefing (facts only) | P2 | DASH-01 | Built from records; labelled as non-AI | Done | T-mob screenshot | 2cec425 |
| DASH-07 | Revenue trend chart (12 months) | P2 | FIN-01 | Accessible chart from ledger; empty state | Todo | — | — |
| DASH-08 | Profitability by product | P2 | FIN-06 | Needs cost records | Blocked (no cost-of-goods data) | — | — |
| UI-01 | New grouped navigation (Command Center / Products / Company) with collapsible groups | P1 | FND-02 | Desktop sidebar groups, counters, permission visibility, planned modules marked | Todo | — | — |
| UI-02 | Universal search across customers, requests, invoices, products | P1 | FND-08 | One endpoint; keyboard shortcut | Partial (`/` and Ctrl/⌘+K focus existing search) | — | 2cec425 |
| UI-03 | Shared design tokens (emerald, forest, cream, acid) and components | P1 | — | Tokens in one CSS file used by v2 components | Partial (mobile-shell.css tokens) | — | 2cec425 |
| UI-04 | Full light/dark mode for every legacy panel | P2 | UI-03 | All views readable in dark mode | Partial (shell + command center only) | T-mob 390-dark | 2cec425 |
| UI-05 | Breadcrumbs | P3 | UI-01 | Group › view shown | Todo | — | — |
| UI-06 | Loading skeletons and actionable error states in every panel | P2 | — | No bare "Loading…" text | Partial (command center + sheets) | — | 2cec425 |
| UI-07 | Fix pre-existing overview overflow at ≤1050px | P0 | — | No horizontal page overflow at 768/1024 | Done | T-mob | 2cec425 |
| UI-08 | Replace `alert()/confirm()` with accessible dialogs | P2 | — | No native dialogs in admin | Todo | — | — |

## Phase 3 — Sales and operations

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| CRM-01 | Single customer profile (contacts, products, subscriptions, invoices, payments, balance, tasks, notes, activity) | P1 | FND-08 | One view, all sections from real records | Partial (CRM clientView exists; payments/balance missing) | — | — |
| CRM-02 | Customer deduplication with review before merge | P1 | FND-08 | Suggested duplicates; merge needs confirmation; reversible audit | Todo | — | — |
| CRM-03 | Pipeline stages New → Contacted → Interested → Meeting → Proposal → Negotiation → Won/Lost | P1 | — | Additive mapping from ops stages; Kanban | Todo | — | — |
| CRM-04 | Lead import (CSV) with preview | P2 | CRM-02 | Validates, dedupes, imports | Todo | — | — |
| CRM-05 | CSV export of customers/leads | P2 | — | Owner/manager only; audited | Todo | — | — |
| CRM-06 | Follow-up scheduling and reminders | P1 | — | next_follow_up per client; overdue list | Todo | — | — |
| CRM-07 | Quotations from authoritative pricing | P1 | FIN-08 | Uses existing ops_quotes + pricing catalogue | Partial (ops_quotes exists) | — | — |
| CRM-08 | Sales attribution and conversion analytics | P2 | CRM-03 | Won by employee/channel | Todo | — | — |
| CRM-09 | Consolidate CRM and Operations client workflows | P1 | CRM-01 | One client list; no competing editors | Todo | — | — |
| OPS-01 | Kanban board for tasks | P1 | — | Drag + accessible move buttons | Todo | — | — |
| OPS-02 | Calendar and timeline views | P2 | OPS-01 | Due dates on calendar | Todo | — | — |
| OPS-03 | Dependencies, checklists, comments, customer approvals | P2 | OPS-01 | Additive tables; tests | Todo | — | — |
| OPS-04 | Time tracking | P3 | OPS-01 | Start/stop entries per task | Todo | — | — |
| OPS-05 | Migrate tasks stored in client notes to `ops_tasks` (dry-run + apply) | P1 | — | Dry-run report; no note deleted | Todo | — | — |
| OPS-06 | Project templates | P3 | OPS-01 | Template creates tasks | Todo | — | — |
| OPS-07 | Link projects to customers, products and invoices | P1 | FND-08 | Foreign keys + UI | Todo | — | — |

## Phase 4 — Product administration

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| PRD-01 | AuraMenu module: accounts, menus, ownership, billing, publishing/suspension | P1 | FND-02 | Uses existing AuraMenu tables; no editor duplication | Partial (requests, billing, access exist) | — | — |
| PRD-02 | AuraMenu QR/NFC scan analytics | P2 | PRD-01 | Requires scan events at auramenu.space | Blocked (no scan data recorded) | — | — |
| PRD-03 | Websites module: domains, SSL, hosting, deployments, uptime | P1 | INF-01 | Registry table + read-only checks | Todo | — | — |
| PRD-04 | AuraPops module: profiles, activation, payments | P2 | FND-02 | Uses `aurapops` | Partial (approval panel exists) | — | — |
| PRD-05 | AuraWeddings admin list (invitations, RSVPs, status) | P2 | FND-02 | Read-only list from `wedding_invitations` | Todo | — | — |
| PRD-06 | AuraControl read API integration | P2 | — | Authorised API from AuraControl; shown as planned until then | Blocked (external system) | registry status | 1e76808 |
| PRD-07 | NFC Shop: inventory, suppliers, manufacturing cost, delivery tracking | P2 | FIN-06 | Additive tables | Todo | — | — |
| PRD-08 | Every product module reports revenue through the ledger | P1 | FIN-01 | product_key on payments | Done | T-cc revenueByProduct | 1e76808 |

## Phase 5 — Finance and analytics

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| FIN-01 | Dated, currency-explicit payment ledger | P0 | FND-04 | Register + list + void (never delete) | Done | T-cc | 1e76808 |
| FIN-02 | Monthly revenue targets | P1 | FND-04 | Owner-only; per currency | Done | T-cc | 1e76808 |
| FIN-03 | Per-currency reporting (TRY/USD/EUR/TND), no silent conversion | P0 | FIN-01 | Totals grouped by currency | Done | T-cc | 1e76808 |
| FIN-04 | Conversion-rate records and converted views | P1 | FIN-03 | Dated rates table; converted totals labelled | Todo | — | — |
| FIN-05 | Link payments to invoices; mark invoice paid from payment | P1 | FIN-01 | Paid-at date recorded; no double count | Todo | — | — |
| FIN-06 | Cost records (COGS, hosting, API/AI, employee) per product | P1 | — | Enables gross profit and profitability | Todo | — | — |
| FIN-07 | Refunds and discounts | P2 | FIN-01 | Negative entries linked to originals | Todo | — | — |
| FIN-08 | One authoritative pricing system; migrate legacy `settings` prices | P1 | — | Global pricing is source; legacy keys read-only | Todo | — | — |
| FIN-09 | Subscription intervals: annual, lifetime | P2 | — | Additive interval values handled in MRR | Partial (MRR handles annual/yearly) | T-cc | 1e76808 |
| FIN-10 | Cash-flow and forecast views (labelled projected) | P2 | FIN-04 | Separate collected vs contracted vs projected | Todo | — | — |
| FIN-11 | Expenses with currency and receipt upload | P2 | — | Currency column + R2 receipt | Todo | — | — |
| FIN-12 | Reconcile legacy paid invoices with ledger (opt-in backfill) | P1 | FIN-05 | Owner reviews each backfill; nothing estimated | Todo | — | — |

## Phase 6 — Auri intelligence

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| AURI-01 | Authorised business context builder (respects capabilities) | P1 | FND-01 | Context excludes data the caller cannot read; tests | Todo | — | — |
| AURI-02 | Daily briefing via AI with facts vs recommendations separated | P2 | AURI-01 | Facts cite records | Todo | — | — |
| AURI-03 | Answer example questions (contacts today, top product, target gap, overdue, renewals) | P2 | AURI-01 | Golden-question tests | Todo | — | — |
| AURI-04 | Controlled actions requiring confirmation | P2 | AURI-01 | No write without explicit confirm; audited | Todo | — | — |
| AURI-05 | Secret and PII redaction tests | P0 | AURI-01 | No secrets in prompts/logs | Todo | — | — |

## Phase 6b — Employees, marketing, infrastructure, knowledge base

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| EMP-01 | Role-based employee workspaces (assigned customers/projects/tasks) | P1 | FND-07 | Server-scoped data | Todo | — | — |
| EMP-02 | Workload, completed work, sales performance, commissions | P2 | EMP-01 | From ops_tasks/pipeline/ledger | Todo | — | — |
| MKT-01 | Content calendar and campaigns | P3 | — | Additive tables | Todo | — | — |
| MKT-02 | Ad spend and CAC (from expenses category Advertising) | P2 | FIN-06 | CAC = spend ÷ won | Todo | — | — |
| MKT-03 | Revenue attribution by channel | P3 | CRM-08 | — | Todo | — | — |
| INF-01 | Infrastructure overview via read-only Cloudflare API token | P2 | — | Workers/Pages/D1/R2 listing; no secrets shown | Blocked (needs scoped token decision) | — | — |
| INF-02 | Deployment/delete/config actions behind confirmation | P2 | INF-01 | Owner-only, audited | Todo | — | — |
| INF-03 | Backup status for D1 | P2 | INF-01 | Time Travel/export status shown | Todo | — | — |
| KB-01 | Internal knowledge base (SOPs, scripts, pricing policy) | P2 | — | Markdown docs, permissioned | Todo | — | — |
| KB-02 | Auri retrieval over knowledge base | P3 | KB-01, AURI-01 | — | Todo | — | — |

## Section 21 — Premium mobile administration

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| MOB-01 | Fixed bottom navigation: Home, CRM, Products, Auri, More | P0 | — | Visible ≤820px only; active tab synced; 44px targets | Done | T-mob, T-pwa | 2cec425 |
| MOB-02 | "More" sheet with Finance, Projects, Employees, Marketing, Infrastructure (planned), Settings, Log out | P0 | MOB-01 | Permission-filtered; planned items disabled | Done | T-mob | 2cec425 |
| MOB-03 | Products sheet from registry with Active/Partial/Planned | P1 | FND-02 | Planned products not navigable | Done | T-mob | 2cec425 |
| MOB-04 | Desktop sidebar not squeezed onto mobile | P0 | MOB-01 | Sidebar hidden, legacy select hidden | Done | T-mob | 2cec425 |
| MOB-05 | Mobile dashboard: swipeable KPI cards, target, priorities, pending payments, follow-ups, renewals, briefing | P1 | DASH-02 | Renders at 320–430 without overflow | Done | T-mob | 2cec425 |
| MOB-06 | Quick action button + 9 actions (customer, payment, invoice, task, lead, approve, contact, expense, Auri) | P1 | FND-03 | Role-filtered; write actions hidden for viewers | Done | T-mob (owner 9, viewer read-only) | 2cec425 |
| MOB-07 | Bottom sheets: focus trap, Esc, backdrop, swipe-down with close button alternative | P1 | — | Keyboard + touch close | Done | T-mob Escape check | 2cec425 |
| MOB-08 | Tables become structured cards ≤620px | P1 | — | data-label per cell; no overflow | Done | T-mob | 2cec425 |
| MOB-09 | Direct phone, WhatsApp and email actions | P1 | — | tel:, wa.me, mailto links | Done | T-mob contact check | 2cec425 |
| MOB-10 | 44 × 44 touch targets across all admin views ≤820px | P0 | — | Automated check passes in 10 views × 7 mobile widths | Done | T-mob | 2cec425 |
| MOB-11 | No horizontal overflow / elements outside viewport | P0 | — | Automated check passes at 8 widths | Done | T-mob | 2cec425 |
| MOB-12 | iOS safe-area support | P1 | — | viewport-fit=cover + env() insets | Done (device check pending in MOB-30) | T-pwa | 2cec425 |
| MOB-13 | Thumb-reach primary actions | P1 | MOB-01 | FAB above nav, sticky form actions | Done | screenshots | 2cec425 |
| MOB-14 | Preserve position between pages | P2 | MOB-01 | Scroll per view restored when navigating via shell | Partial (shell navigation only; browser back pending) | — | 2cec425 |
| MOB-15 | Searchable customer list in sheets | P2 | — | Contact sheet search | Done | T-mob | 2cec425 |
| MOB-16 | Searchable product list | P3 | MOB-03 | Filter in Products sheet | Todo | — | — |
| MOB-17 | Touch-friendly charts | P2 | DASH-07 | Tap tooltips, ≥44px hit areas | Todo | — | — |
| MOB-18 | Swipe gestures on list items with button alternatives | P3 | — | e.g. swipe to approve/contact | Todo | — | — |
| MOB-19 | Native camera/file upload where required (expense receipts, design files) | P2 | FIN-11 | `capture` inputs; R2 upload | Todo | — | — |
| MOB-20 | Web app manifest, official icons, maskable icon, standalone | P1 | — | Installable manifest | Done | T-pwa | 2cec425 |
| MOB-21 | Service worker: never caches /api, static shell only, versioned | P0 | — | Unit test proves API bypass | Done | T-pwa | 2cec425 |
| MOB-22 | Safe update mechanism (user-approved SKIP_WAITING) | P1 | MOB-21 | Toast + reload | Done | T-pwa | 2cec425 |
| MOB-23 | Offline handling (banner + offline page; forms refuse to save offline) | P1 | MOB-21 | — | Done | T-pwa | 2cec425 |
| MOB-24 | Cache purge on logout | P1 | MOB-21 | PURGE message | Done | T-pwa | 2cec425 |
| MOB-25 | Branded launch (iOS splash images per device) | P3 | MOB-20 | apple-touch-startup-image set | Todo | — | — |
| MOB-26 | Secure persistent authentication for installed app | P0 | FND-14 | Policy decided (e.g. 30-day device session + re-auth for finance) | Todo | — | — |
| MOB-27 | Push notifications (paid requests, overdue invoices) | P2 | MOB-26 | VAPID, opt-in, owner-only | Todo | — | — |
| MOB-28 | Reduced motion, dark mode for shell | P2 | — | prefers-reduced-motion/color-scheme | Done | T-pwa, T-mob | 2cec425 |
| MOB-29 | Arabic RTL compatibility | P1 | — | Logical CSS; RTL layout passes overflow check | Partial (shell verified in RTL; Arabic UI strings pending) | T-mob 390-rtl | 2cec425 |
| MOB-30 | Real-device test: Safari on iOS | P0 | MOB-01..24 | Checklist in ACCEPTANCE signed off | Todo | — | — |
| MOB-31 | Real-device test: Chrome on Android | P0 | MOB-01..24 | Checklist in ACCEPTANCE signed off | Todo | — | — |
| MOB-32 | No layout shift during loading (CLS < 0.1) | P2 | — | Measured with Lighthouse on 390px | Todo | — | — |
| MOB-33 | Mobile keyboard handling (inputmode, scroll-into-view, 16px inputs) | P1 | — | No zoom on focus; field visible above keyboard | Partial (implemented; real-device check pending) | — | 2cec425 |
| MOB-34 | Mobile acceptance required before production cutover | P0 | MOB-30, MOB-31 | Release checklist blocks deploy | Done (documented gate) | ACCEPTANCE | docs |

## Phase 7 — Final acceptance

| ID | Task | Pri | Deps | Acceptance criteria | Status | Evidence | Commit |
|---|---|---|---|---|---|---|---|
| QA-01 | Security review of all admin routes | P0 | FND-05 | Findings closed | Todo | — | — |
| QA-02 | Full regression run | P0 | — | `npm test` + `npm run check` green | Done (milestone 1) | T-all | 2cec425 |
| QA-03 | Apply migration 0042 to staging D1 and verify | P0 | FND-04 | `wrangler d1 migrations apply --remote` on staging | Todo | — | — |
| QA-04 | Staging deployment | P0 | QA-03 | Preview URL tested | Todo | — | — |
| QA-05 | Data reconciliation report | P1 | FIN-12 | Ledger vs invoices vs product records | Todo | — | — |
| QA-06 | Performance budget (admin JS/CSS size, API p95) | P2 | — | Budget documented and met | Todo | — | — |
| QA-07 | Rollback strategy | P0 | — | Documented and rehearsed | Partial (documented in ARCHITECTURE §6) | — | docs |
| QA-08 | Production readiness review with explicit owner approval | P0 | all P0 | Signed off | Todo | — | — |
