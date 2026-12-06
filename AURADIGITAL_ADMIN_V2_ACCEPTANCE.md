# AuraDigital Admin 2.0 — Acceptance

Production cutover requires every **Gate** item below to be checked and explicit approval from the founder. Nothing on this branch is deployed.

## Gate A — Automated (must pass on the release commit)
- [x] `npm test` — 416/416 at milestone 1
- [x] `npm run check`
- [x] `npm run test:admin:mobile` — 0 failures at 320, 375, 390, 393, 414, 430, 768, 1024 px (Chromium)
- [ ] Route-level permission tests for every `/api/admin/*` route (FND-05)

## Gate B — Data safety
- [x] Migration 0042 is additive and idempotent (tested)
- [ ] Migration applied to staging D1; legacy record counts unchanged before/after
- [ ] Command-center numbers reconciled against source tables on staging (QA-05)
- [ ] Rollback rehearsed (ARCHITECTURE §6)

## Gate C — Mobile acceptance on real devices (MOB-30, MOB-31)
Run on **Safari / iOS** (iPhone SE or 320–375pt, and a 390–430pt model) and **Chrome / Android** (360–412dp), both in the browser and installed to the home screen.

For every module — Overview, CRM, Projects & orders, NFC, AuraMenu, QuickSite, AuraPops, Operations, Finance (invoices, subscriptions, expenses), Services & pricing, Settings, Auri:
- [ ] Sign in, stay signed in after closing and reopening the installed app (policy per MOB-26)
- [ ] Bottom nav reaches Home, CRM, Products, Auri, More; More reaches Finance, Projects, Employees, Marketing, Settings
- [ ] No horizontal scrolling, nothing cut off, nothing overlapping the bottom bar or the home indicator / notch
- [ ] Lists show as cards; every button is easy to tap with a thumb
- [ ] Forms: keyboard does not hide the active field; no zoom on focus; correct keyboard (phone, email, decimal)
- [ ] Quick actions: add customer, add lead, register payment, create invoice, create task, record expense save correctly; approve request and contact customer open the right screens; Call / WhatsApp / Email launch the native apps
- [ ] Payment approvals on NFC / AuraMenu / QuickSite work from the phone
- [ ] Light and dark system themes are readable
- [ ] Arabic (dir="rtl") layout mirrors correctly
- [ ] Airplane mode shows the offline banner/page and nothing is saved; reconnecting restores
- [ ] After a new deploy, the "new version" prompt appears and reload picks up the update
- [ ] Logging out and reopening the installed app does not show any previous data

Record device, OS version, browser version, date and tester for each run here.

| Device | OS / browser | Installed? | Result | Tester | Date |
|---|---|---|---|---|---|
| | | | | | |

## Gate D — Security review
- [ ] QA-01 findings closed
- [ ] No secrets in client bundles, service-worker caches or logs
- [ ] Viewer account verified unable to see finance or perform writes on production-like data

## Gate E — Approval
- [ ] Founder approval for production cutover (date, commit)
