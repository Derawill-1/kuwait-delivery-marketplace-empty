# RABTA consolidated readiness report — 2026-12-06

Branch `rabta/native-suite-consolidated`, head `87f2380` (verify with `git ls-remote`; this report's own commit comes after).
**Nothing in this report is deployed.** No production migration applied, no Edge Function deployed, no secret or setting changed, no Codemagic/EAS build started, no APK published. Live `vendor-api` is still v13.

## Status legend (used in every table)

| Mark | Meaning |
|---|---|
| **C** | Committed and pushed to the working branch |
| **L** | Tested locally in this session (scratch PostgreSQL / Node), not on a device |
| **CI** | Passed in GitHub Actions on the pushed commit |
| **D** | Deployed to Supabase / released |
| **P** | Verified in production |
| **Dev** | Tested on a physical phone |

No item below has **D**, **P** or **Dev**, except where a row says so. "Not run" means not run at all.

---

## 1. Vendor API atomic status change (affects: shared backend, web Admin, native Owner/Super Admin)

| Item | C | L | CI | D | P |
|---|---|---|---|---|---|
| Migration `20261205200000_vendor_api_atomic_status.sql` (one SECURITY DEFINER function) | yes | 54 DB tests pass, 3 deliberately broken versions caught | 54 pass on a GitHub PostgreSQL | no | no |
| Edge Function split into `index.ts` (wiring) + `handler.ts` (logic) | yes | 30 handler tests (Node) | strict `deno check` of both files + 30 tests on Deno 2.9.8 | no (live is v13) | no |
| Web + native Admin send `expected_status`; native refreshes after a failed change | yes | static test + source audit | web build + native TypeScript/Expo checks pass | no | no |
| Order intake via API stays disabled (503) | yes | tested | tested on Deno | n/a | not exercised live |

### Security review of the proposed function
Checked on a scratch copy and by read-only inspection of production. The Supabase advisors can only analyse objects that exist, so they have **not** analysed this function; re-run them right after a staging apply (step 3 below).
- SECURITY DEFINER, owner `postgres` (bypasses RLS, which is what lets it write the RLS-locked `notifications` and `admin_audit_log`).
- `search_path = public, pg_temp`; every table reference is schema-qualified (checked).
- EXECUTE: `service_role` only. `anon`, `authenticated` and `PUBLIC` are false (checked with `has_function_privilege`; the tests also prove `permission denied`).
- Re-verifies the acting Admin inside the transaction (active staff + `vendors.manage` or `*`), so the rule holds even if the Edge Function were wrong.
- Row lock (`FOR UPDATE`) + optional `expected_status`: two Admins cannot both apply a decision to the same account. Tested with real two-session races.
- Error codes RA403/404/409/422 map to HTTP 403/404/409/422; anything else becomes a generic 500 "not changed, safe to try again" (nothing was written).
- `verify_jwt` stays off because vendor API keys are not JWTs. Every session action is verified with `auth.getUser(token)`; the actor comes only from that verified user (tested: a forged `actor` in the body is ignored).

**Live advisor baseline (security, taken 2026-12-05, before any change):** 3 findings types, none caused by this work and none changed:
- INFO `rls_enabled_no_policy`: 37 tables (includes `notifications`, `admin_audit_log`, `vendor_api_credentials`). Intentional deny-all for clients; access is through functions.
- WARN `authenticated_security_definer_function_executable`: 125 existing functions are callable by signed-in users. The new function is **not** added to this list. I did not review those 125 functions in this task.
- WARN `auth_leaked_password_protection`: disabled. This is a dashboard setting I did not change.

### Read-only compatibility with the production schema (nothing applied)
Production has no function named `rabta_vendor_api_set_status`. Verified from the catalogs: every column the function reads or writes exists with the type, default and NOT NULL setting it assumes (`vendor_api_accounts`, `vendor_api_credentials`, `notifications`, `admin_audit_log`, `admin_staff`, `admin_roles.permissions` is `text[]`, `vendor_profiles.account_status`); status check constraints match the lifecycle; there are no triggers on the four tables; RLS is enabled but not forced and `postgres` has BYPASSRLS; `service_role` exists. One dependency to remember: `admin_audit_log.actor_id` has a foreign key to `auth.users`, which every real Admin satisfies. Current data: 1 API account, 0 credentials, 0 webhooks; global API switch on.
**Not verified:** that the function body compiles on the real database. Only applying it (to staging first) can show that.

### Staging deployment and end-to-end verification plan
There is no staging database. A Supabase branch is a paid feature, so none was created. Recommended: a **separate free Supabase project** created by you in the dashboard (I will not create projects or spend money without approval).
1. **Create** project `rabta-staging`. Copy the production *schema only* (no data). The repo migrations do not contain every base table, so a schema dump is needed; I can prepare a read-only schema export for you to run in the staging SQL editor if you approve that.
2. **Seed fake data only:** one Owner and one `rider_vendor_manager` Admin, one view-only Admin, one inactive Admin, two vendors (one active, one pending), API accounts in each of the four states, a few credentials.
3. **Apply** the migration to staging. Then run the security and performance advisors and confirm: function present, ACL = `service_role` only, nothing new in the "authenticated can execute" list.
4. **Deploy** `vendor-api` v14 (`index.ts`, `handler.ts`, `verify_jwt` off) to staging.
5. **End-to-end checks** (curl from Termux with real staging sessions; then one pass through the web Admin pointed at staging):
   - no/invalid/expired token gives 403 and changes nothing;
   - inactive Admin and view-only Admin get 403;
   - all 12 status pairs: 6 legal succeed, 6 illegal return 409 and write nothing;
   - suspend an account with 2 keys: both keys stop working at `/v1/account`, notification says "2 active API key(s) were revoked", one audit row;
   - suspend an account with no keys: notification says there were none;
   - reactivate: keys stay revoked, notification makes no revocation claim;
   - stale screen (`expected_status` wrong) gives 409 and writes nothing;
   - two Admins click at the same time: exactly one audit row;
   - `/v1/orders` still returns 503;
   - inject a failure (temporarily revoke INSERT on staging `notifications` from the function owner): the call returns 500 and status, keys and audit are unchanged.
6. **Go/no-go:** all of the above pass, advisors show nothing new, function logs are clean.
7. **Production (only after your explicit approval), in this order:** apply migration; confirm ACL with a read query; deploy v14; smoke test **without changing data** (`admin_list`, and a deliberately stale `expected_status` that must return 409 and change nothing); watch function logs for 15 minutes.

### Final rollback instructions
- **Function:** redeploy the snapshot `docs/rollback/vendor-api-v13-index.ts.txt` as the only file of `vendor-api` with `verify_jwt` off. It is the live v13 source, reconstructed and diffed against the repo (only the `admin_set_status` block differs). Save it first because Supabase does not let me re-read old versions after a new deploy. v13 brings back its known weaknesses: a revoked integration can be re-approved, key revocation is unchecked, no vendor notification.
- **Database:** after the function is rolled back, `drop function if exists public.rabta_vendor_api_set_status(uuid, uuid, text, text, text);`. The migration changes no tables and no data, so nothing else needs undoing.
- **Order matters:** roll back the function first. If you drop the SQL function while v14 is live, status changes return 500 and change nothing.
- **Clients:** the web/native Admin apps send an extra `expected_status` field. v13 ignores it, so they work with either function version.
- Status changes already made through v14 stay valid after rollback (same table columns, audit rows and notifications).

---

## 2. Rider real-time push notifications (affects: native Rider, shared backend; no web change)

Everything below is **C**. **L**: unit tests plus a scratch-database test. **CI**: TypeScript, Expo config for 3 roles, Expo Doctor and Android prebuild for 3 roles passed on `d80214a`. **D / P / Dev: none.**

### What was built
- **SQL migration** `supabase/migrations/20261205100000_rider_push_notifications.sql` (NOT applied):
  - `rider_push_devices` (one row per Expo token, token format check), `rider_push_outbox` (unique `dedupe_key`: `order:<id>` or `batch:<batch_id>`), `rider_push_deliveries` (unique per outbox + device).
  - Trigger on `delivery_orders` enqueues exactly once when an order first becomes dispatchable, i.e. `status = 'pending'` and `rabta_dispatch_allowed(payment_status)` (strictly `paid`). Unpaid and awaiting-verification orders never notify (your approved rule). Leaving and re-entering `pending` does not duplicate. A bulk batch is one push.
  - RPCs for riders: `rider_register_push_token`, `rider_unregister_push_token` (granted to `authenticated`; they check the caller is an approved rider; a token moves to the newest signed-in rider on a shared phone).
  - Service-role-only RPCs for the dispatcher: `rider_push_claim` (`FOR UPDATE SKIP LOCKED`, requeues stuck rows, fails after 5 attempts), `rider_push_record`, `rider_push_finish`, `rider_push_pending_receipts`, `rider_push_apply_receipt`.
- **Security / RLS design:** the three new tables have RLS enabled, **no policies**, and all privileges revoked from `public`, `anon` and `authenticated`. Riders can reach their own devices only through the two RPCs. The dispatcher RPCs are executable by `service_role` only. Eligibility (approved rider, no active task, enabled device) is computed on the server, never trusted from the app. History uses the existing `rabta_notify` / notifications table (kind `new_delivery`), so there is no competing notification system.
- **Edge Function** `rider-push-dispatch` (`index.ts`, `lib.ts`), NOT deployed: fail-closed shared-secret check, claims work, sends in chunks of 100 to the Expo Push API, records tickets, closes outbox rows, checks receipts after 2 minutes, disables a token immediately on `DeviceNotRegistered` and after 5 other errors, retries transient failures.
- **App (Rider only):** registration on sign-in, resume and token change; sign-out unregisters; Android channel `rider-deliveries` (max importance, default sound, vibration); notification handler; received notification refreshes jobs; tapping opens the Available (or Active) tab; a visible warning banner when permission or registration fails. The old local-notification-on-INSERT code was removed because it never fired for new orders (the realtime publication is empty and riders have no SELECT policy) and would have fired for unpaid orders.

### Required before it can work (all need your approval; I have done none)
1. Apply the migration (adds 3 tables + functions + 1 trigger; no existing rows touched). Rollback notes are in the file header; the safe rollback is dropping the trigger first, then the functions, then the three tables.
2. Deploy `rider-push-dispatch` with `verify_jwt` **off** and a new secret `RIDER_PUSH_DISPATCH_SECRET` (random, long). Optional secret `EXPO_ACCESS_TOKEN`. `SUPABASE_URL` and the service key are supplied by the platform.
3. **Something must call the function.** Options: (a) enable `pg_net` (not installed today) and have a trigger/`pg_cron` job call it, with the secret stored in Vault (`pg_cron` and Vault already exist); (b) an external scheduler. Without this, rows queue but nothing is sent. Recommended: (a) with a 10 to 30 second `pg_cron` interval. This changes production settings, so it needs your explicit yes.
4. **Firebase (Android push needs it):** create a Firebase project; register `com.rabta.rider`; download `google-services.json`; upload an FCM v1 service-account key to Expo credentials for project `ebb9d917-6a2e-4d06-9181-46d025abe0a5`. `app.config.ts` reads the file from env `GOOGLE_SERVICES_JSON`. **`codemagic.yaml` does not yet provide that file**, so a Codemagic build today would have no FCM config and Android would show the registration-warning banner instead of getting pushes. Fixing it means editing `codemagic.yaml` (a secure file or a secret that is written to a file in a build step); I have not touched it because your rules require approval for build-config changes.
5. iOS push needs Apple Developer membership and APNs credentials; iOS is unsigned simulator-only today, so Rider push is **Android-first**.

### Costs
Expo Push Service: free. FCM: free. Supabase: Edge Function invocations and `pg_cron`/`pg_net` activity fall within included quotas at this scale (confirm against your current plan; I have not seen billing). No paid service was activated. Codemagic build minutes are billed per your plan and are not changed by this work.

### Test results (actual)
- 42 unit tests (push routing, location, profile, map helpers), all pass locally and in CI (`test:unit` step).
- Scratch-database test of the migration: 10 checks pass, including a mutation check where removing the payment gate made the new unpaid-order test fail.
- **Not run:** the integration test against the real order RPCs (`tests/db/rider_push.test.sql`), because it needs the full live schema; a live rolled-back dry run (you did not approve it); any call to the Expo Push API; any real device.

### Known risks
- Delivery speed depends on the dispatcher interval and on Android battery optimisation. Some phone makers kill background apps; riders may need to exempt RABTA. Only a real-device test will show this.
- Notification permission denied by a rider means no push for that rider (the banner tells them).
- Expo tokens can rotate; the app re-registers on resume and on token change.

---

## 3. Stage 15 regression report

| Check | Result | Where |
|---|---|---|
| Web source audit (`test:source-audit`) | pass | L and CI |
| Unit tests (`test:unit`) | 72 pass, 0 fail (42 rider/vendor/helpers, 30 vendor-api handler) | L and CI (web job) |
| Web production build (`npm run build`) | pass | CI on `d80214a` |
| Native `npm ci`-style clean install | pass | CI |
| Native TypeScript | pass | CI |
| Expo config for Rider, Vendor, Owner/Super Admin | pass | CI |
| Expo Doctor | pass | CI |
| Android native prebuild, 3 roles | pass | CI (prebuild only, not a compiled APK) |
| Deno strict type check of `vendor-api` + Deno tests | pass (Deno 2.9.8) | CI |
| New database tests (vendor API status) | 54 pass | L and CI |
| Push scratch-database test | 10 checks pass | L only |
| Older DB test files (`payment_first`, `pricing_and_lockdown`, `contact_verification`, `cancelled_orders`) | **not run in this session** (hand-run SQL against a live schema) | none |
| Push integration DB test (`rider_push.test.sql`) | **not run** | none |
| `npm run lint` | **not run** (not part of CI) | none |
| Playwright e2e (`test:e2e`) | **not run** (no installable browser dependencies/network in this environment) | none |
| Any APK compile (Gradle) | **not run** (no Codemagic/EAS build started, by your instruction) | none |
| Physical-device test of any role | **not done** | none |

Stage 12 (Rider), Stage 13 (Vendor) and Stage 14 (Arabic/RTL/themes/formatting/web dark mode/native Admin colours) are **C** and compile-checked in **CI**; their behaviour has had unit-level tests only. Layout, RTL appearance, dark-mode contrast, maps, GPS and every user flow are unverified visually and on devices. The web `src/` code is also unchanged by the vendor-api work except for one Admin request field.

---

## 4. Build readiness (all three Android apps)

Overall: **code-complete for a first test build, not release-ready.** A test APK can be produced as soon as you approve a Codemagic run; the points below decide how much will work in it.

| App (package) | Compile-checked in CI | Builds as APK | Device-tested | Known gaps for this build |
|---|---|---|---|---|
| Rider (`com.rabta.rider`) | TypeScript, Expo config, Doctor, prebuild | not yet built | no | Push needs Firebase files + backend deployment (section 2); location, maps, profile, nationality, approval gating are untested on a phone |
| Vendor (`com.rabta.vendor`) | same | not yet built | no | Same data rules as web; payments are references only, not proof; API order intake intentionally disabled |
| Owner/Super Admin (`com.rabta.admin`) | same | not yet built | no | Sends `expected_status`, but status changes only work as designed once the migration + v14 are deployed (v13 ignores it harmlessly); native Admin contact-check UI unchanged |

Codemagic: `codemagic.yaml` defines Android workflows for Rider, Vendor and Owner/Super Admin plus unsigned iOS **Simulator** workflows for all three. Android workflows produce debug-style APKs with the JavaScript bundled; they are not signed release builds. The YAML is configuration, not proof a build passes. `versionCode` is 3 and `version` 1.0.1 for all roles.

### Release blockers and open items
1. Nothing deployed: push migration, `rider-push-dispatch`, vendor-api v14 + its migration (approvals needed; staging plan in section 1).
2. Rider push has no way to run: needs dispatcher trigger (`pg_net`/cron), Firebase credentials, and a `codemagic.yaml` change to supply `google-services.json`.
3. No device testing of any role. First priority after the first APK: sign in, approval gating, accept a job, active-task recovery, GPS/geofence, Arabic RTL, dark mode, push on a closed app.
4. No Playwright, lint or older DB tests run in this session.
5. iOS: simulator builds only; no physical-device or TestFlight path (needs Apple Developer membership and signing).
6. Items documented earlier and still open: replacement-order flow impersonates the vendor through a JWT claim (review item); cancellation charges run in shadow mode; API order intake not implemented; root `package-lock.json` drift; "both references" labels; a concurrent-order test; leaked-password protection is off in Supabase Auth.
7. No staging environment exists.

### Next steps, in the order I recommend
1. You decide on the staging project (free, separate). With it: apply and test the vendor-api migration + v14, then the push migration + function, with fake data.
2. You approve, separately, any production apply/deploy, the `pg_net`/cron change, and the `codemagic.yaml` Firebase change.
3. Then one Codemagic Android build of all three apps ("build once"), followed by the device checklist in blocker 3.
