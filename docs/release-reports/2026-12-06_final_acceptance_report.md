# RABTA final integration and release-readiness report — 2026-12-06

Source branch: `rabta/native-suite-consolidated`. Evidence levels used below: **C** committed · **L** run locally here · **CI** passed on GitHub Actions · **D** deployed · **P** production-verified · **Dev** tested on a phone.
Nothing in this report is **D**, **P** or **Dev**. No migration was applied, no Edge Function deployed, no secret or setting changed, no build started, no `main` merge.

## A. GitHub

| Item | Result |
|---|---|
| Final branch | `rabta/native-suite-consolidated` |
| Final integration commit | `0c81c24588f710f78eddc10b12b497111f34b3a1` (merge of PR #3 head `98737f3`; this report's own commit follows it) |
| PR #3 | **Merged** into the consolidated branch (GitHub: `merged: true`, closed). 89 commits, 41 files, +3573/−55. No conflicts. The PR base was 3 commits behind (my vendor-api, Admin and report commits); merged without squash, nothing discarded from either side. `main` untouched. |
| Pre-merge checks | PR head: web job and native typecheck green. Local trial merge: 95 unit tests and source audit passed before pushing. |
| CI on the merge commit | **Verify RABTA web — success**: source audit, 95 unit tests (0 fail), production build, Playwright (9 passed). **Validate RABTA Native TypeScript — success**: `npm ci` from the lockfile, TypeScript, Expo config for Rider, Vendor and Admin. |
| Not re-run on the merge commit | *Refresh RABTA native lockfile* (Expo Doctor, Android prebuild ×3) and *Verify vendor-api* (Deno check/tests, 54 DB tests): their path filters did not match. PR #3 changes nothing under `rabta-native/`, `supabase/functions/vendor-api` or the vendor-api migration, so their last green results (`d80214a`, `87f2380`) still describe the same code. |
| Workflow changes brought in by PR #3 | Strengthening only: web job now also runs Playwright; native job uses `npm ci` and checks all three roles; both run on push and on PRs to the consolidated branch. No test was disabled or skipped. |
| Outstanding failures | None in CI. Known weaknesses: root `package-lock.json` is stale (CI runs `npm install` to reconcile; this is labelled in the workflow); `npm run lint` is not part of CI and was not run. |
| Secrets in the repository | Pattern scan of every tracked file (private keys, JWTs, `sb_secret_`, cloud/GitHub/Slack/Google/Stripe-style keys, `.env`, keystores, `google-services.json`, service accounts): **no real secret found**. One match: `playwright.config.ts` holds a placeholder JWT for the browser tests (role `anon`, project ref `rabta-playwright`, not the real project). `.env*` is git-ignored. No `service_role` reference exists in `src/` or `rabta-native/src/`. Limitation: this scan covered the current tree, not the whole git history. |

## B. Supabase (project `wqsmorcuqyqbecacazpq`; read-only inspection; nothing written)

**Migration status.** Applied history ends at `20261205040615`. **Not applied:** `20261205100000_rider_push_notifications`, `20261205200000_vendor_api_atomic_status`, and packs 04 to 09 in `database/rabta-admin-migrations/`. Packs 01 to 03 are described as foundation packs; the objects they create exist live, but I did not compare their text with the live definitions.

**Data baseline (counts only, taken 2026-12-06, to compare after any future apply):** auth users 3 · admin_staff 1 (exactly 1 active Owner) · rider_profiles 1 · vendor_profiles 1 · delivery_orders 4 · rider_tasks 1 · rider_task_orders 1 · notifications 2 · admin_audit_log 9 · vendor_wallets 1 · wallet transactions 0 · vendor_payment_records 0 · rider_earnings 0 · rider_payouts 0 · admin_incidents 0 · admin_support_cases 1 · vendor_api_accounts 1. Every public table has RLS enabled. Storage bucket `rider-private-documents` is private (5 MB limit, 6 storage policies reference it).

**Review of packs 04 to 09 against the live schema** (catalog comparison; no test could run on a database):

| Pack | What it does | Result of review |
|---|---|---|
| 04 incidents lifecycle | adds statuses `fixing`/`monitoring`, new `admin_incident_events` table (RLS, no client access), trigger, 2 RPCs | Compatible. 0 incidents today, so low risk. Permission-checked and audited. |
| 05 Owner BI summary | read-only Owner RPC | Every column it reads exists live. Owner-only. Wallet/payment tables are empty, so the money metrics cannot be sanity-checked yet; reconcile before relying on them. |
| 06 task acceptance pause | **replaces `rider_accept_task`** and adds an Owner-only pause switch | Body compared with the live definition: identical except for the added pause check (setting read with `FOR SHARE`). This is the core delivery flow, so it must pass a concurrency test in staging before production. Setting type (`jsonb`) and `updated_by` column match. |
| 07 rider emergency | new table (RLS, no client access), rider RPC, admin list/update RPCs | Columns and check constraints match live. **Findings:** (1) no rate limit: each call creates a report, an incident, a support case and a notification for every active staff member, so one rider could flood them; (2) notifications go to all active staff, but only roles with `incidents.view` (today compliance officer and Owner) can open the report; (3) retention, legal basis and staffing for emergency data are undecided (the pack's own README says so). Location is optional, one-time, supplied by the rider with the report; no tracking. |
| 08 fraud review | human-review queue on existing incidents | Compatible. No automatic punishment, suspension or payment hold exists in it. |
| 09 Owner protection | unique index on the Owner role; hardens staff assignment/activation | Live has exactly one active Owner, so the index is safe. Blocks a second Owner and demoting or deactivating the Owner. Replaces two live functions; the new bodies are stricter than the live ones. |

**Authorization and audit.** Every new function is SECURITY DEFINER with an empty `search_path`, revokes access from `public`/`anon`, grants only `authenticated`, and checks the role or permission on the server (Owner-only for BI and pause; `incidents.*` for the others; `staff.manage` for staff). Critical actions write audit entries. These properties were read from the SQL, **not** tested. The six PR test files in `tests/db/` are structural assertions and were not run, because they need a database with the full schema.

**Backend and API.**
- *E-commerce gateway:* only a foundation exists: shared validation and HMAC-signature helper modules with unit tests (they pass in CI), plus design documents and an OpenAPI draft. The signature check is constant-time with a 5-minute clock window and format checks. **No gateway Edge Function exists, no replay (nonce) store, no order creation through it.** Status: foundation only, not operational.
- *Vendor API:* live v13 unchanged; order intake returns 503. v14 and its atomic-status migration are prepared and CI-tested but undeployed (approval needed). Vendor-API keys are stored hashed (SHA-256). Outbound vendor webhooks are saved as "pending Admin review"; signing and delivery are not implemented.
- *Payment-first processing, server-side pricing and serviceability:* implemented in live database functions from earlier work; not re-tested in this task.
- *Push notifications:* **not operational.** Code is committed and compile-checked; nothing is deployed and no push has ever been sent.

## C. Website

- **Build:** passes in CI (Vite). Browser tests, 9 passed in CI: public site (loads, navigation, theme and language switch), Rider entry showing download options and not registration, information pages, Vendor registration and menu, Rider login/registration switching, Admin shows only the secure sign-in when signed out, and three authenticated dashboards (Vendor, Rider, Admin Owner navigation through every department) running against a mocked backend.
- **Rider download page:** shows Android and iPhone cards with disabled "Coming soon" buttons and a "Downloads are not available yet" notice. No download link exists and iOS is not presented as ready. Real links can only be added when signed release builds exist.
- **Not verified:** mobile-versus-desktop layouts, Arabic/RTL appearance and dark-mode contrast of the new modules in a browser, and loading/empty/error states of each new Admin section. The tests above do not cover them.
- **Deployment URL: unknown to me. Mismatch check not possible.** `wrangler.jsonc` names the Cloudflare project `rabta-test`, but the repository records no URL and GitHub reports no deployment for this commit. I did not guess a URL and did not deploy. Send me the live URL and I will compare what it serves with `0c81c24`.

## D. Native apps

| App | Compile checks (CI) | APK built? | Device-tested? | Blockers |
|---|---|---|---|---|
| Rider `com.rabta.rider` | TypeScript, Expo config, Expo Doctor, Android prebuild (last on `d80214a`) | No | No | Push needs Firebase file plus backend deployment; **no SOS/emergency report screen and no dispatch recommendations exist in the native Rider app** (they exist only in the web Rider app). How the native app displays the server-side acceptance-pause message was not checked. |
| Vendor `com.rabta.vendor` | same | No | No | None specific; API order intake stays disabled. |
| Admin/Owner `com.rabta.admin` | same | No | No | None of the new modules (incidents, BI, health, operations control, fraud, emergency, staff) are in the native Owner app; they are in the web Admin portal only. Native Admin sends `expected_status` for API status changes. |

No build was triggered, so there is **no build URL and no APK artifact**. Package identifiers, Expo project ID and signing configuration were not touched. The brief refers to an "established EAS workflow", but the repository's chosen build service is Codemagic (`codemagic.yaml`), and there is also a manual GitHub workflow that builds all three apps. Please tell me which route to use and approve it; it also costs build minutes. Before any Rider build for push, `google-services.json` must be supplied (see the readiness report). Device-test checklist for the first APK: install, login, navigation, permissions, delivery workflow, history, Arabic/RTL, background/resume, push on a closed app. Emergency reporting cannot be tested in the native Rider app because it does not exist there yet. Nothing in this section has been run.

## E. Product functionality

- **Working in the sense of "built, compiled, covered by CI tests" (not device- or production-tested):** web portals and public site, Rider/Vendor/Admin native apps (Stages 12 to 14 work), web Admin sections for the new modules, transparent dispatch recommendation display in the web Rider app (never auto-assigns), updated Rider download page, Vendor API lifecycle (prepared, undeployed).
- **Partially working:** emergency reporting (web Rider app and database pack only; not native; database pack not applied); Owner operations control (pause switch UI in web Admin; database pack 06 not applied, so the control has no backend yet); BI, incidents, fraud review, staff protection (UI exists; backing packs 04 to 09 not applied, so these sections cannot work against the live database yet).
- **Awaiting external services or configuration:** push notifications (migration, Edge Function, dispatcher trigger, Firebase); e-commerce gateway (endpoint, replay store, provider credentials, billing design); real download links (signed release builds); iOS (Apple Developer membership and signing); staging database.

## F. Security

Outstanding risks: no staging environment, so packs 04 to 09 have never executed anywhere; no rate limit on emergency reports; emergency data retention and response staffing undefined; unrun database tests; leaked-password protection is off in Supabase Auth; 125 existing SECURITY DEFINER functions are executable by signed-in users (pre-existing, not reviewed here); Admin "system health" checks run from the browser against live services as the Owner (read-only checks, but a design choice to confirm); root lockfile drift; the full git history was not scanned.
Required secrets/configuration (none created or changed by me): `RIDER_PUSH_DISPATCH_SECRET`, optional `EXPO_ACCESS_TOKEN`, `GOOGLE_SERVICES_JSON` file for Android push, FCM v1 key in Expo, `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the build group, provider webhook secrets (≥32 bytes) for the e-commerce gateway when it exists.
Production restrictions respected: no migration applied, no function deployed, no secret or payment setting touched, no Cloudflare deploy, no `main` merge, Vendor API v14 not deployed, no automatic rider assignment, no continuous tracking, no automated fraud punishment or payment blocking introduced.
Security acceptance checks: single Owner and anti-elevation (read from pack 09 SQL, not tested); server-side authorization (read, not tested); audit trails (read, not tested); rider safety without continuous tracking (confirmed in the SQL and UI code: only an optional one-time location with a report); recipient information limited to the delivery (earlier RLS work; not re-tested); no credentials in frontend code (scan above); test accounts publicly exposed: none found in the tracked files, live data not inspected for exposure.

## G. FINAL VERDICT

**1. DEVELOPMENT COMPLETE — integration and builds successful, but functional testing remains.**
Qualification: integration and CI are successful; **no native build has been run yet** (it needs your approval), so the "builds successful" part of this classification is not yet met for APKs. The platform is **not** TEST READY: the new database packs have never run on any database, nothing is deployed, and nothing has been tested on a device.

## Needed from you (each blocks the next step)
1. Approve a staging database (separate free Supabase project) so packs 04 to 09, the push migration and the vendor-api migration can run on real schema, with seed data and the before/after counts above.
2. The live website URL, to check it matches `0c81c24`.
3. Which build route (Codemagic per `CLAUDE.md`, or the repository's GitHub/EAS route), approval of one Rider Android build, and the Firebase file.
4. Decisions on emergency reports: rate limit, who receives them, retention.
