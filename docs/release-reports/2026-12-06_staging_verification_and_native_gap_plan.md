# RABTA — Staging verification, emergency policy, native gap plan (2026-12-06)

Branch `rabta/native-suite-consolidated`. Evidence levels used: **committed**, **tested locally** (scratch PostgreSQL 16), **tested on staging** (free Supabase project `rabta-staging`, `jojrofkkkznklvsijgqo`), **CI**, **deployed**, **device-tested**.
The development project (`wqsmorcuqyqbecacazpq`) and production were not touched. No secrets or real data were used.

## 1. Classification

**DEVELOPMENT COMPLETE, with the database layer staging-verified. Not yet TEST READY.**
TEST READY needs three things I could not deliver: an installable Rider APK, a verified live website, and one real-device pass. Blockers are in sections 4–5.

## 2. Staging (affected: shared backend; web Admin, native Rider/Owner consumers)

Staging is a **dependency subset**, not a clone: 18 tables, 7 RLS policies and 4 helper functions extracted read-only from the live schema (`tests/staging/00-staging-base-schema.sql`), then packs 04–10 and new pack 11, applied in order. Triggers on delivery_orders / rider_profiles / vendor_profiles and all other live tables and functions are absent, so results prove the packs' own logic, RLS and grants, not every interaction with the full live schema.

| Check | Where | Result |
|---|---|---|
| Packs 04–10 apply cleanly in order | staging | Passed (each applied without error) |
| 51 behavioural checks (emergency policy, `rider_accept_task`, pause/resume, staff protection, incident lifecycle, fraud review, Owner BI) | scratch PostgreSQL | 51 / 51 passed (`tests/staging/run-local-pack-tests.sh`) |
| Two riders race for one order, real parallel sessions | scratch PostgreSQL | Exactly one winner, loser gets "no longer available", one task row |
| Pause waits for an in-flight acceptance, then blocks new ones | scratch PostgreSQL | Passed |
| 8 simultaneous emergency calls by one rider | scratch PostgreSQL | Exactly 3 reports, all 8 calls succeeded, notifications bounded |
| Same race via two MCP calls | staging | One winner, one "no longer available". **Not proof of concurrency**: the tool may have run them one after another |
| Pause / resume, single-active-task index, unapproved rider, non-owner pause | staging | Passed |
| Emergency: 5 calls → 3 reports, 1 escalation, 1 suppressed; only the on-duty member notified; ack/resolve audited; closed report cannot be updated; support role denied history; direct table read denied | staging | Passed |
| Anon cannot call emergency, staff or accept functions; anon sees 0 rows in notifications and audit log | staging | Passed (after pack 11) |
| Integrity: one Owner, no rider with 2 active tasks, no orphan report/recipient, all assigned orders linked to a task | staging | Passed |

Test limits to know:
- In staging all checks ran in one transaction, so every report had the same `created_at`. The "re-report after resolve" case therefore reopened a sibling report instead of the resolved one. Reopen-after-resolve passed in the local run with separate sessions (E5). It is not a code defect, but it was not re-proved on staging.
- Staging used synthetic users only. No RLS test through PostgREST/JWT HTTP was run; roles were simulated with `set role` and `request.jwt.claim.sub`.
- Rollback: not executed. Rollback SQL is written at the foot of pack 10 and pack 11 but was not rehearsed.

### Findings
1. **Pack 11 (new, staging-applied, not applied to dev/production):** pack 09's two staff functions and live `rider_accept_task` were executable by `anon` on a real Supabase project. Each rejects anon internally, so impact is low, but the surface is unnecessary. Pack 11 revokes it.
2. Security advisors on staging: four older helper functions (`rabta_admin_has_permission`, `rabta_admin_is_active`, `rabta_admin_write_audit`, `rabta_dispatch_allowed`) are anon-executable. These exist live today and were not changed. Review separately; do not change production without approval. "RLS enabled, no policy" notices are intentional deny-all tables. Leaked-password protection is off (also off on dev).
3. Pack 10 notification routing relies on the Owner putting staff on duty (`rabta_owner_set_emergency_duty`). Until someone is on duty, the active Owner is the sole recipient. There is no UI for the roster yet (see section 6).

## 3. Emergency policy as implemented (pack 10, committed `1794c20`)

- Max 3 new reports per rider per 15 minutes; further calls escalate the latest report (reopening it if staff closed it) and are never dropped. Re-notification at most every 2 minutes; calls inside that gap increment `suppressed_count`.
- Recipients: on-duty staff holding `incidents.view` or `*`; else the active Owner. Recipient rows record notification and acknowledgement time.
- Events table records created / escalated / reopened / notified / acknowledged / status_changed / legal_hold / redacted. Status changes also write `admin_audit_log`.
- Retention: `purge_after` = 90 days. Owner-only redaction function and legal hold exist. **Redaction is not scheduled**; period and schedule need legal review.
- Location is only what the rider explicitly sends with a report; no tracking.
- Open for approval: the 2-minute re-notify interval and the "Owner fallback" rule are my choices, not yours.

## 4. Website (public web)

`https://rabta-test-v2.derawill27.workers.dev` could not be fetched from this environment (the fetch tool failed and the network proxy blocks the host), so **active status and served commit are unverified**. Repo finding: `wrangler.jsonc` names the Worker **`rabta-test`**, while the URL and all `android-twa` manifests use **`rabta-test-v2`**. The live site was therefore probably deployed under a different name or manually, and may not follow this branch. No Cloudflare workflow exists in the repo, and I changed nothing. To close this: tell me how v2 is deployed (Cloudflare Git integration, a branch name, or a manual upload), or paste the page's asset file names (`/assets/index-*.js`) and I will compare them with a build of `0c81c24`/HEAD.

## 5. Rider Android APK — NOT BUILT (blocker)

- Approval referred to an "existing EAS workflow". **None exists**: `eas.json` is present but no workflow or `EXPO_TOKEN` is in the repo, and I have no Expo credentials.
- The repo's rule says Codemagic is the chosen build service and GitHub Actions must not be triggered. `codemagic.yaml` has a `rabta-rider-android` workflow (debug APK with bundled JS). I cannot start it without a Codemagic token or you pressing Start.
- `.github/workflows/build-android-apks.yml` would build all three apps; I did not run it.
- **Firebase: `google-services.json` is NOT required to build the Rider APK.** `app.config.ts` only attaches it if `GOOGLE_SERVICES_JSON` is set. It is needed only for Android push at runtime, which is not deployed. No file requested.
- Native TypeScript CI was green on `0c81c24`; no native code changed since.
- What I need from you (one of): (a) start `rabta-rider-android` in Codemagic and send me the build URL, then I verify the APK; (b) approve a one-line change adding a rider-only choice to the GitHub APK workflow and approve spending Actions minutes; (c) give an Expo token plan and I will propose a minimal EAS build profile for approval.

### Phone-testing checklist (Rider APK, once built)
1. Install APK (allow unknown sources); app opens; no crash; version 1.0.1.
2. Sign in as an **unapproved** rider: can browse Jobs, accept is refused with a clear message.
3. Sign in as an **approved** rider: Jobs, History, Earnings, Account tabs load.
4. Accept one order; confirm second accept is refused; active task visible as first History card; recover by killing and reopening the app.
5. Owner pauses acceptance (web): new accept shows the pause message; existing task still works. Resume works.
6. Complete delivery with proof; completed card is green; earnings update.
7. Arabic switch: RTL layout, no clipped text. Dark mode: text readable.
8. Airplane mode mid-task: sensible error, no data loss.
9. Location prompt appears only when proof of delivery needs it; denying it does not crash.
10. **Cannot be tested: Emergency/SOS and the "Recommended" job badge. They do not exist in native (section 6).**

## 6. Native gap assessment (native Android/iOS vs web). Nothing below is claimed as native unless stated

Verified by search of `rabta-native/src`:

| Feature | Web | Native | Evidence |
|---|---|---|---|
| Rider SOS / emergency report | Yes (`RiderApp.tsx`) | **Missing** | No call to `rider_report_emergency`; "Accident or emergency" in native is only a task-return reason |
| Dispatch "Recommended" badge | Yes (`RiderScreens.tsx`, `lib/dispatchRanking.mjs`) | **Missing** | No ranking code in native |
| Owner BI summary | Yes (`rabta_owner_bi_summary`) | **Missing** | RPC not referenced natively |
| Owner task-acceptance pause | Web Admin | **Missing** | RPC not referenced natively |
| Emergency duty roster, legal hold, retention | none yet (pack 10 RPCs only) | **Missing** | No UI anywhere |
| Fraud human review, incident lifecycle | Web only | **Missing** | Native admin uses older incident RPCs |
| System Health, Operations Control Centre | Web only | **Missing** | |
| Vendor API global switch | Web | **Present** (`rabta_owner_set_vendor_api_global_enabled`) | AdminDashboard.tsx |
| Native Admin dashboard | n/a | Present (828-line `AdminDashboard.tsx`, one screen file for the Owner app) | |

### Implementation plan (proposed order; each item is a separate approved step)
1. **Native Rider SOS (highest priority, safety):** hold-to-confirm button reachable from every Rider tab; category + short note; optional explicit "share my location once" using `expo-location` foreground permission already in the app; call `rider_report_emergency`; show the returned `rate_limited` / `escalated` message; offline queue with visible "not sent yet" state. Needs pack 10 applied to the target database first. Test with staging.
2. **Owner app emergency inbox:** list (`rabta_admin_list_rider_emergency_reports`), acknowledge/resolve (`rabta_admin_update_rider_emergency_report`), history (`rabta_admin_emergency_report_history`), duty roster (`rabta_owner_list_emergency_duty` / `set`). Push alert depends on the undeployed push system.
3. **Owner controls:** acceptance pause/resume with required reason, BI summary, legal hold. Server already enforces Owner-only.
4. **Rider dispatch recommendation:** port `dispatchRanking.mjs` as shared logic; show badge only; never auto-assign.
5. **Owner incidents / fraud review, System Health:** read-heavy screens after 1–4.
6. Keep web and native on the same RPCs; add native unit tests for shared logic; add Arabic RTL and dark-mode checks per screen.

## 7. Remaining limitations
Nothing deployed; no APK; no device tests; website unverified; production databases untouched; pack 10/11 not applied to dev or production; Vendor API v14 and Rider push still undeployed; staging is a subset; concurrency on staging unproven (proven locally); retention not scheduled and needs legal review; leaked-password protection off; earlier open items stand (replacement-order JWT impersonation, shadow-mode cancellation charges, API order intake, root lockfile drift).
