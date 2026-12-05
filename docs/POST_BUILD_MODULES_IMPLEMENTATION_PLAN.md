# RABTA Post-Build Modules — Delivery Plan

**Workstream:** `rabta/ecommerce-gateway-foundation`  
**Status:** Active implementation roadmap; module specifications and runtime work must be tracked separately.  
**Integration target:** `rabta/native-suite-consolidated`  
**Rule:** This branch is isolated. Do not merge, deploy, apply migrations, alter secrets, or change production settings from this workstream.

## 1. Objective

Complete the agreed post-build platform capabilities without changing RABTA's core marketplace model or disrupting the consolidated native/web release work.

RABTA remains an independent delivery-task marketplace:
- Businesses and organizations create delivery requests.
- Eligible independent riders decide whether to accept.
- The recipient remains the business's customer; RABTA does not create consumer accounts or a consumer app.
- Existing vendor and rider registration stays intact.
- No company-affiliated rider onboarding is introduced.
- No recipient OTP or pickup/delivery photo workflow is added.
- GPS evidence is task/location-specific; no unapproved continuous tracking.
- AI may recommend, rank, detect and summarize; it does not force rider acceptance or make irreversible adverse decisions.
- Owner-only authority remains protected; departmental staff are web-only and least-privilege.

## 2. Delivery order and dependencies

| Sequence | Module | Primary dependencies | Completion evidence |
|---|---|---|---|
| 0 | Stabilize current consolidated release | Stage 14/15, API and native regression | CI, API/security review, build readiness report |
| 1 | E-commerce Integration Gateway | Vendor API, canonical order/payment path, audit | Sandbox connector, signature/idempotency/payment tests |
| 2 | Operations Control Centre | Feature flags, permissions, audit, order lifecycle | Pause/resume tests that preserve active deliveries |
| 3 | System Health & Security Centre | CI/deploy telemetry, service checks, alerting | Real monitored signals and alert tests |
| 4 | Incidents, Repairs & Maintenance | Staff permissions, audit, notifications | Full incident lifecycle and ownership history |
| 5 | Rider Safety & Incident Response | Rider task state, location permissions, Care/Admin | Emergency reporting, escalation and safe recovery tests |
| 6 | Fraud & Risk Management | Trusted event data, audit, case management | Explainable flags, human review, false-positive controls |
| 7 | Business Intelligence & AI Analyst | Financial ledger, operational events, role-scoped queries | Reconciled metrics and source-linked reports |
| 8 | Intelligent Dispatch | Serviceability, rider availability, route/distance, task suitability | Recommendation quality and voluntary acceptance tests |
| 9 | Departments & Staff Management | Permission matrix, audit, owner control centre | Negative authorization tests for every protected action |
| 10 | Final platform integration | All modules, migrations, web/native apps | Full regression, security sign-off, release and rollback |

The order is intentional: controls, audit and reliable data must exist before AI or automation can safely act on platform operations.

## 3. Module specifications and acceptance gates

### 3.1 E-commerce Integration Gateway
- Provider-neutral versioned API and canonical delivery request contract.
- First-class Shopify, WooCommerce, Adobe Commerce/Magento and custom-store adapters.
- Vendor ownership verification, per-connection credentials, least privilege, rotation and revocation.
- Raw-body signature verification, timestamp/nonce replay protection, durable event deduplication and database-enforced idempotency.
- Reuse the canonical RABTA order creation, server-side pricing, serviceability and payment path. Never insert directly into order tables or trust caller-supplied price, paid state, rider ID or dispatch state.
- RABTA delivery fee settlement is independent from the store's merchandise payment.
- Signed outbound status events, bounded retries, dead-letter visibility and SSRF-safe callback validation.
- Intake remains disabled until commercial billing policy, payment verification and security release gates are approved.

### 3.2 Operations Control Centre
- Owner dashboard with global and per-module operational switches: new vendor requests, new rider registrations, new task intake/dispatch, integration intake, payment initiation, categories, maintenance mode and selected automation.
- Every control requires an authorized permission, reason, timestamp, actor and audit event; high-impact controls require explicit confirmation.
- Optional scheduled expiry for temporary pauses, with visible expiry and automatic restoration.
- A pause of new dispatch/intake must not cancel, hide or interrupt already accepted/in-progress deliveries.
- Emergency recovery and break-glass actions must be separately permissioned and audited.
- No front-end-only feature flags: enforcement must occur server-side.

### 3.3 System Health & Security Centre
- Display measured status, last checked time, latency and error rate for web, native build pipelines, Supabase database/auth/functions/storage, payment provider, push delivery, maps and integration gateway.
- Distinguish healthy, degraded, unavailable, unknown and stale; never show green based only on a static badge.
- Track backup/restore verification, migration state, dependency/security alerts and deployment provenance.
- Alert routing to authorized Owner/technical staff with acknowledgement and incident linkage.
- Never expose credentials, tokens, personal data or sensitive infrastructure detail in dashboard/log output.

### 3.4 Incidents, Repairs & Maintenance Register
- Lifecycle: detected → investigating → fixing → monitoring → resolved; allow reopen with reason.
- Capture severity, affected service/module, summary, evidence references, assignee, timestamps, actions, customer/business impact and linked deployment/change.
- Keep append-only event history; corrections are new events, not silent edits.
- Maintenance windows require scope, reason, start/end, customer-facing message and rollback/expiry.
- Link alerts and system health failures to incident records; close only after verification.

### 3.5 Rider Safety & Incident Response
- Rider can report emergency/accident or safety concern at any task stage.
- Record incident ID, timestamp, task reference, rider-provided description and GPS only when permitted/available.
- Provide clear instruction to contact local emergency services first when immediate danger exists; RABTA reporting is not an emergency-service replacement.
- Alert authorized Care/Admin roles, preserve relevant task context and prevent unsafe automatic reassignment.
- Support assistance, safe handover, return/recovery and replacement workflows with human oversight.
- No medical diagnosis, continuous tracking by default, or automatic blame/suspension.

### 3.6 Fraud & Risk Management
- Detect explainable anomalies across orders, payments, refunds, cancellations, rider/vendor activity, credential use and integration events.
- Risk flags must show reason codes, supporting event references, confidence/limitations and recommended human checks.
- Separate alert generation from case decisions.
- No automatic guilt finding, irreversible suspension, confiscation or financial penalty solely from an AI score.
- Enforce role-based case access, evidence integrity, appeal/review trail and false-positive monitoring.

### 3.7 Business Intelligence & AI Analyst
- Daily, weekly, monthly, quarterly, yearly and custom reporting.
- Delivery volume, acceptance/completion/cancellation, fulfilment time, exceptions, vendor/rider activity and retention.
- Revenue, gross charges, platform fees, rider compensation, payments, refunds, adjustments and liabilities reconciled to authoritative ledgers.
- Explicitly separate gross charges, revenue and profit; never label gross order value as profit.
- Role-scoped analytics; staff see only authorized departments and records.
- AI analyst answers only from retrieved RABTA data, includes time window/filters/source metrics and states when data is missing or unreconciled.
- No invented forecasts or unsupported explanations.

### 3.8 Intelligent Dispatch
- Recommend/rank eligible riders using lawful and approved signals: task distance, rider availability, vehicle/task suitability, delivery constraints, workload/fairness and estimated travel.
- Show explainable recommendation factors and uncertainty.
- Rider remains free to accept or reject; no forced acceptance or hidden penalties.
- Do not use protected/sensitive traits or infer them.
- Monitor acceptance, completion, time, fairness and distribution outcomes; provide manual override to authorized operations staff with audit.
- Use road-network estimates when a trusted routing service is configured; do not present straight-line distance as route distance.

### 3.9 Departments & Staff Management
- Owner creates departments and grants granular, role-based permissions.
- Department dashboards and scoped work queues; staff accounts are web-only.
- Owner-only authority over critical settings, payment configuration, global controls, staff role assignment and security-sensitive integrations.
- No self-promotion, self-granting permissions, privilege escalation, audit deletion or financial-record deletion.
- Enforce authorization in database/RPC/Edge Function and UI; hiding a button is not security.
- Permission changes and staff lifecycle changes are audited and testable.

## 4. Shared engineering requirements

1. **Canonical domain services:** modules call shared server-side services; no duplicate order, payment, wallet or dispatch logic.
2. **Authorization:** deny by default; validate user, role, permission, resource ownership and state at the server boundary.
3. **Audit:** record actor, action, resource, reason, before/after safe fields, timestamp and correlation ID. Never log secrets or unnecessary recipient PII.
4. **Data integrity:** migrations are additive where possible, reviewed against the actual schema, transaction-safe and reversible where practical.
5. **Privacy:** collect the minimum data needed, define retention, avoid consumer profiles and restrict access to recipient details.
6. **Localization:** Arabic/English, RTL, accessible labels and light/dark themes for user-facing surfaces.
7. **Reliability:** idempotency, bounded retries, timeout handling, dead-letter/recovery paths and observability.
8. **Testing:** unit, integration, RLS/authorization, SQL, Edge Function/Deno, browser E2E, native config/build and manual device tests.
9. **Release safety:** feature flags default off for new high-impact capabilities; staging first; rollback and operational owner documented.
10. **No fabricated completion:** design, code, CI, staging, production and physical-device verification are reported as separate states.

## 5. Definition of done for each module

A module is complete only when all applicable items are true:
- Requirements and threat model are documented.
- Live schema and existing domain paths have been inspected.
- UI, server logic, database constraints and permissions are implemented consistently.
- Migrations are tested on a disposable/staging database and reviewed for grants, RLS, SECURITY DEFINER and search_path.
- Unit, integration, negative authorization, concurrency and regression tests pass.
- Arabic/RTL and dark/light checks pass.
- Monitoring, audit, failure recovery and rollback are documented.
- CI is green on the integration candidate.
- Staging acceptance is recorded; production enablement remains a separately approved action.

## 6. Branch and integration policy

- All work in this plan stays on `rabta/ecommerce-gateway-foundation` until an integration PR is reviewed.
- Recheck `rabta/native-suite-consolidated` before each integration attempt; it may advance independently.
- Never force-push, reset or overwrite the consolidated branch.
- Prefer small, reviewable commits and a draft PR when a module is ready.
- Resolve conflicts by preserving both sets of intended behavior; do not choose a side blindly.
- Run the combined suite after merge and before release builds.
- Do not apply Supabase migrations, deploy Edge Functions, enable intake, alter production settings or publish apps without explicit approval.

## 7. Current known first code correction

The public `/rider` route was rendering the rider sign-up form even though the agreed public journey is to show Android/iPhone app download options. The route now initializes the existing download screen on this branch. The download buttons remain unavailable until verified official distribution URLs and signing/release assets exist; no fake download links are introduced.

## 8. Current implementation focus

1. Finish the owner-only Incidents / Repairs / Maintenance lifecycle and verify the revised transitions in CI.
2. Finish owner BI & Growth reporting with explicit metric definitions and date-boundary checks.
3. Complete the first live System Health checks, keeping uninstrumented services visibly unknown.
4. Expand the Operations Control Centre only with server-side enforcement at every relevant intake/acceptance boundary; never ship cosmetic switches.
5. Continue Rider Safety, Fraud/Risk, Intelligent Dispatch, AI Analyst and Department/Staff modules in dependency order.

## 8.1 Current implementation ledger — 2026-12-06

### Implemented on the isolated branch
- Public `/rider` opens the app-download page; a Playwright regression covers the route and prevents accidental rider sign-up routing.
- Web CI runs source audit, unit tests, Vite production build and Playwright browser tests. Native CI validates dependencies, TypeScript and Rider/Vendor/Admin Expo configurations.
- E-commerce gateway foundation includes custom RABTA HMAC signing/verification, Shopify and WooCommerce raw-body webhook signature verification, and strict provider-neutral request validation.
- Read-only Supabase inspection documented the canonical payment-first vendor order RPC and why the service-role gateway must resolve a trusted vendor identity instead of blindly calling the user-authenticated RPC.
- Owner-only Incidents / Repairs / Maintenance UI added with lifecycle queue, timeline viewer, status progression and reasoned reopening. Migration pack `04-incident-repairs-maintenance-lifecycle.sql` adds an RLS-protected append-only event table, event trigger, owner/staff permission-checked RPCs and transition constraints.
- Owner-only BI & Growth UI added with Kuwait-local inclusive date range and separate operational/financial KPI cards. Migration pack `05-owner-bi-growth-summary.sql` provides the read-only reporting RPC; `OWNER_BI_METRIC_DEFINITIONS.md` explains every metric and prevents fees/earnings/liabilities being mislabeled as profit.
- Owner-only System Health & Security UI added with real read-only checks for database query access, Supabase Auth verification and active Owner authorization. Payment, push, maps, storage/backups, native app, deployment, vendor API intake and webhook telemetry are explicitly shown as unmonitored/unknown until instrumented.
- Structural SQL regression tests added for incident lifecycle permissions/RLS and owner BI authorization/date boundaries.

### Verification evidence
- Web CI fully passed at commit `d89c247044b54738a21b01e1b8dd9f0f30c74b1d`: source audit, unit tests, production build and Playwright browser tests for the initial incident register UI.
- Web and native CI passed at commit `8d1aff1c5a97150a589a5f7e316642d9a5f49b15`, including the BI dashboard UI and previous incident lifecycle code at that point.
- System Health UI web CI passed at commit `23b6f0d89c99c69d3441ddae9f0677bbcd0972e2`: source audit, unit tests, production build and Playwright browser tests.
- Native CI passed at commit `d1bc9c81e598562f1cfba378267645f63e05fea2`.
- Web and native CI passed at commit `eee41d58a02bbb5e60d1eb37a5df447c41fa8b14`, including the Rider emergency submission UI's TypeScript/build checks and the then-current Admin emergency queue.
- Web and native CI passed at commit `1893a8c2db63f730ea1bbc6f1ef833073ca01cf8`, including the Fraud & Risk human-review workspace and the Rider Safety queue.
- Web CI passed at commit `5020640e0d1809348a4d2c567a51a54f37ff8938` after the Fraud & Risk module documentation update.
- Native CI passed at commit `fa41e4c177b7bf05ae26b8a20e3af28b0a778aaf` for the protected Owner staff UI; the matching web workflow and subsequent owner-protection regression workflows are still running.
- Web and native CI passed at commit `aa473c607fdb70e89933faaedbfdc02d8166ee95`, including dispatch ranking unit tests, TypeScript validation, production build and Playwright browser regression tests.
- Web and native CI passed at commit `10324261e13b22a79866b747ea21340a1c783e36` after the Intelligent Dispatch scoring documentation update.
- The latest Owner-protection UI and SQL test workflows are still being checked; native CI passed at `6b06509ed1271fabe70e42c7b6655505c69c8168`, while its web browser regression workflow is still running.
- SQL migration packs and SQL structural tests have not been applied or executed against a disposable/staging database. They are review candidates only.
- No production migration, Edge Function deployment, API intake enablement or device test is claimed.

### Not yet implemented or enabled
- Durable e-commerce connection/event/idempotency schema, provider OAuth/onboarding, webhook endpoints, canonical service-role order wrapper, server-side route/pricing, payment-first intake and outbound status callbacks.
- Expand Operations Control Centre to cover new vendor requests, rider registration, e-commerce intake, payment initiation, dispatch controls and maintenance mode. Only the new rider task acceptance pause/resume is currently implemented and enforced.
- Full System Health telemetry for payments, push, maps, storage/backups, native apps, CI/deploy, vendor API and webhooks.
- Extend Rider Safety with a deployed push alert channel, staff escalation/coverage rules, recovery/reassignment workflows and an approved emergency-record retention policy.
- Automated fraud/risk signal ingestion and explainable risk ranking are not implemented; the current Fraud & Risk page is only a human review queue for manually created suspicion incidents.
- Department-specific landing dashboards, delegated approvals with expiry/revocation, full negative authorization tests and a separate owner-transfer process remain outstanding.
- Expanded BI trends, reconciliation, retention/cohort reporting and the separate AI Business Analyst.
- Full Intelligent Dispatch platform optimization remains outstanding; the Rider-side recommendation foundation is implemented, but multi-rider balancing, traffic-aware routing and demand prediction are not.
- Full Department/Staff dashboards, delegated approval controls and negative authorization tests.
- Final cross-module integration, staging acceptance and production release.
- No migration has been applied and no Edge Function has been deployed.

