# RABTA — Project Handover and Architecture Brief

**Prepared for:** a fresh Claude account / Claude Project  
**Repository:** `Derawill-1/kuwait-delivery-marketplace-empty`  
**Branch at preparation:** `rabta/native-suite-consolidated`  
**Baseline commit:** `14796d43e5a33d6e4b643c9698d9fe0c3a4903b5`  
**Supabase project ref:** `wqsmorcuqyqbecacazpq`  
**Product tagline:** “Your Business. Your Rider. Connected.”

This document records the product decisions and repository state known at the handoff point. Always compare it with the live branch and migrations before acting; code and decisions may have moved on.

## 1. What RABTA is

RABTA is a vendor-to-rider delivery marketplace. It connects businesses that need deliveries with independent riders who accept and complete eligible delivery tasks. It is not currently a customer-facing app ecosystem.

The three operational roles are:
- Vendor / business
- Rider
- Admin / operations team

The platform uses one shared Supabase backend for identity, data, business rules, database functions, storage, notifications and access control.

## 2. CRITICAL: current target app architecture

The architecture decision changed from the earlier approach. This is the target and must guide future work:

| Role / audience | Web | Native Android | Native iOS |
|---|---:|---:|---:|
| Rider | Legacy/transition experience | Yes | Yes |
| Vendor | Yes — full vendor portal | Yes — companion app | Yes — companion app |
| Departmental Admin staff | Yes — full operations/admin portal | No | No |
| Platform Owner / Super Admin | Owner access where authorized | Yes — dedicated owner app | Yes — dedicated owner app |

Clarifications:
- **Rider is native-first:** Android and iOS.
- **Vendor is dual-channel:** web portal plus native Android and iOS apps. The website is not being replaced.
- **Departmental Admin staff are web-only.**
- **The Platform Owner/Super Admin has a separate native Android and iOS app.** This is an approved target architecture, not legacy code. It is owner-only and must enforce owner-level permissions; departmental staff accounts must be denied.
- The detailed operational Admin workspace remains on the web. The owner app is a focused companion for platform monitoring, alerts, financial/payout oversight, approvals and essential owner actions; it must not become a second unrestricted staff portal.
- The root web app still includes a Rider web experience. Preserve it for compatibility until the owner approves a migration/removal plan.
- Old TWA assets and Capacitor dependencies may be transitional/legacy. Do not assume they are the new native architecture.

## 3. Repository map (verified at baseline)

### Root web app
- `src/App.tsx`: public landing experience, entry point and shared informational content.
- `src/VendorApp.tsx` plus `src/VendorHome.tsx`, `src/VendorOrderCards.tsx`, `src/VendorQuote.tsx`, `src/VendorWhen.tsx`, `src/VendorWallet.tsx`, `src/VendorAlerts.tsx`, etc.: Vendor web portal and order workflow.
- `src/AdminApp.tsx` plus `src/AdminVerification.tsx`, `src/AdminDirectoryList.tsx`, `src/AdminPayouts.tsx`, `src/AdminPricing.tsx`, `src/AdminTestDataReset.tsx`, etc.: Admin web portal.
- `src/RiderApp.tsx`, `src/RiderScreens.tsx`, `src/RiderTabs.tsx`, `src/RiderEarnings.tsx`, etc.: legacy/transition Rider web experience.
- `src/design-system/`: design tokens, component styling, RTL foundation and compatibility styles.
- `src/lib/supabase.ts`: web Supabase client.
- `src/LocationPicker.tsx`, `src/AddressFields.tsx`, `src/lib/geocode.ts`, `src/lib/routing.ts`: location, address and routing helpers.
- `src/main.tsx`: role/path entry routing and portal mounting; inspect this before changing route behaviour.
- Root stack: Vite 8, React 19, TypeScript, Supabase JS 2, Leaflet / React Leaflet, Capacitor dependencies (legacy/transition status to be confirmed).

### Native app
- `rabta-native/App.tsx`: app shell, role selection, launch animation, authentication/session and role dashboard selection.
- `rabta-native/app.config.ts`: role-dependent Expo app identity, package ID and icon.
- `rabta-native/src/screens/RiderDashboard.tsx`: Rider native experience.
- `rabta-native/src/screens/VendorDashboard.tsx`: Vendor native experience.
- `rabta-native/src/screens/AdminDashboard.tsx`: dedicated Owner/Super Admin mobile dashboard; owner-only, distinct from departmental Admin web.
- `rabta-native/src/screens/AuthScreen.tsx`: native authentication.
- `rabta-native/src/components/AddressAutocomplete.tsx`, `RabtaMap.tsx`: native address/map UI.
- `rabta-native/src/lib/`: Supabase, auth, authorization and preferences.
- Native dependencies at baseline: Expo ~58.1, React Native 0.88.1, React 19.3, React Navigation 7, Supabase JS 2.119, Expo Notifications, Expo Image Picker, WebView and safe-area/screens packages.
- Native app is role-configured by `EXPO_PUBLIC_APP_ROLE`. Current config recognises `rider`, `vendor` and `admin` (`admin` = Owner/Super Admin).

### Backend / database
- `supabase/migrations/`: core Rider/vendor workflows, task security, payout workflow, rider stop privacy, admin queue, owner test-data reset, function hardening, support settings and rider/vendor contact verification.
- `database/rabta-admin-migrations/`: admin finance automation, operations support and directory/module permissions.
- Supabase project reference: `wqsmorcuqyqbecacazpq`.
- Private Rider document bucket: `rider-private-documents`.
- Inspect all migrations in order and verify live schema/RPC definitions before changing backend code.

### Build / testing / deployment
- `codemagic.yaml`: current native Android workflows for Rider, Vendor and Owner/Super Admin APKs, plus unsigned iOS Simulator workflows for all three roles. Android workflows use Expo prebuild and Gradle debug APK output.
- iOS Simulator workflows are configured but have not been validated by an actual build. Physical iOS/TestFlight releases require Apple Developer membership and signing credentials.
- `.github/workflows/`: GitHub Actions workflows exist but are manual-only. Do not trigger them; the owner is preserving GitHub Actions minutes for another project.
- Root scripts: `npm run build`, `npm run lint`, `npm run test:source-audit`, `npm run test:e2e`.
- Browser smoke test: `tests/e2e/portal-smoke.spec.ts`.
- Source audit: `scripts/rabta-source-audit.mjs`.
- Codemagic native environment group expects secure variables `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in `RABTA_SUPABASE`. Never ask the owner to paste secret values into chat.

## 4. Product rules and workflows

### Vendor
- Vendor website and Vendor native app must provide aligned core workflows and use the same backend rules.
- Email/password authentication is the current model.
- A completed vendor profile can create orders while verification proceeds in parallel.
- Verification is based on WhatsApp and local-call checks; no commercial registration number requirement.
- Business profile stores business name and contact/location information; avoid adding an owner/contact-person field without approval.
- Categories: Clothing/Fashion, Footwear, Beauty, Books, Food, Other.
- Order scheduling: instant, same-day or scheduled.
- Timezone: `Asia/Kuwait`.
- Configured time windows: 08:00–11:00, 11:00–14:00, 14:00–17:00, 17:00–20:00, 21:00–00:00.
- Payment reference is not proof of payment until confirmed.
- Vendor wallet is cancellation/refund credit only, not a cash payout balance.

### Rider
- Civil ID/compliance approval is required before accepting or delivering tasks. Unapproved riders may browse but cannot accept.
- Verification requires Civil ID number, front/back images and profile photo.
- Civil ID images are sensitive and must remain in private storage.
- Vehicle types: Car or Bike.
- Payout details include WAMD or bank IBAN details.
- One active task at a time.
- Task lifecycle includes accepted, picked_up, in_progress and review_required; preserve recovery behaviour and task history.
- Active task should appear as the first History card with a distinct active colour so a rider can recover it if they leave the task flow. Completed history cards are green.
- Rider navigation: Jobs, History, Earnings, Account.
- Help/support and rider guidance should be available in the account experience. Support content is intended to be centrally managed from Admin and reflected across apps.

### Admin / compliance
- Admin web portal roles include owner, customer_care, finance_manager, operations_manager, rider_vendor_manager, compliance_officer and system_admin.
- Rider approval requires both WhatsApp and local-call checks to be acknowledged.
- Contact-check flags reset when a rider resubmits or a vendor is asked to update information, according to the relevant migrations.
- Admin should retain auditability, permission checks and safe settings workflows.
- Test-data cleanup must preserve admin identities/roles, platform settings and essential audit history unless the owner explicitly approves a different scope.

### Brand and design
- Global country-neutral RABTA master logo, no country-specific landmarks/symbols.
- Distinct Rider, Vendor and Admin role logos consistent with the master brand.
- Material Design 3 principles, 8pt grid, shared design tokens, responsive layouts, clear touch targets and consistent components.
- English + Arabic, with full RTL layout behaviour.
- Dark mode should be legible and consistent.
- Avoid cross-audience links/buttons in the role portals.

### Geography / expansion
- Current operational geography is Kuwait; use Kuwait defaults and `Asia/Kuwait` time where relevant.
- Nigeria (Abakaliki / Enugu) is a future expansion test ground, not the current map default.
- Do not mix map defaults or test addresses between countries.
- Goods-in-transit insurance may be included transparently in a vendor delivery charge only when a real policy is active and confirmed. Never claim an order is insured before confirmation.

## 5. Development environment and collaboration constraints

The owner currently develops from an Android phone using Termux and does not have a laptop. The owner relies on GitHub and Codemagic for remote source/build workflows.

Working style:
- Give one clear next action at a time.
- Keep explanations concise and commands ready to paste.
- Avoid asking for desktop-only tools or local Xcode/Android Studio.
- Do not provide inspection-only scripts when a direct fix is possible.
- Do not start builds or trigger GitHub Actions without approval.
- Make coherent root-cause fixes rather than layering repeated patches.
- Explain risks before database, auth, security, signing, billing or production changes.

## 6. Known status and next work

At the baseline commit:
- Rider native app exists and has been built by the owner in earlier iterations. The account screen was recently reorganised into separate Personal & Vehicle, Compliance, Account Details, Help & Support and Preferences cards, with Sign Out last and notifications accessed from a header bell. **The latest account-screen changes at baseline commit still need a fresh Codemagic build and device verification.**
- The Vendor native screen exists in the shared Expo app, but its completeness and parity with the Vendor web portal must be audited before treating it as release-ready.
- Owner/Super Admin native screen and Android/iOS Simulator workflows are part of the approved target architecture; they must remain distinct from departmental Admin web access.
- Vendor web address issues were reported: null address values caused a `trim` error; map default showed Abakaliki rather than Kuwait; typing did not consistently trigger address suggestions. These need a root-cause review in the web Vendor portal and shared location configuration.
- iOS build pipelines for Rider and Vendor are still to be designed/configured and validated.
- Do not assume the above bugs are still present without reproducing them on the current branch.

## 7. Required first audit for Claude

Before coding, produce a concise report covering:
1. Current branch head and source tree.
2. Actual root web routes, including how public, Vendor, Admin and legacy Rider views are selected.
3. Native role selection, navigation, app IDs, dependencies and screens.
4. Vendor web/native feature parity and gaps.
5. Rider native readiness and the latest account-screen changes.
6. Codemagic workflows: Android vs iOS, role targets, signing requirements and secrets groups.
7. Supabase schema/RPC/storage/RLS map, with particular attention to rider compliance, vendor verification, order creation, task acceptance/history, payouts and support settings.
8. Existing tests and what they actually cover.
9. Architecture mismatches and a recommended safe migration sequence for Rider native + Vendor web/native + departmental Admin web + Owner/Super Admin native.

Do not make code or database changes during this first audit unless explicitly asked.

## 8. Security checklist before sharing the repository with any AI service

- Keep repository access limited to the intended account.
- Never add `.env`, service-role keys, signing credentials, private keys, real Civil ID images or personal data to the handoff archive.
- Review for hardcoded test user IDs, private object paths, phone numbers, emails, and real personal data before uploading source to another service.
- Supabase anon/public key is designed for client use but must still be protected by correctly configured RLS; never confuse it with the service-role key.
- If any credential has ever been committed, rotate it; removing it from the latest commit alone does not erase it from Git history.
- Claude's GitHub connection grants repository-content access; select only this repository and only the necessary project files.

## 9. Suggested first message to Claude

“Read `CLAUDE.md` and this handover document completely. Connect to the repository and inspect branch `rabta/native-suite-consolidated`. Do not code yet. First audit the actual source and report the architecture, current build status, Supabase workflows, configured-but-unvalidated iOS Simulator workflows, Vendor web/native parity, Owner/Super Admin mobile scope and owner-only authorization, and the safest next step. Our target architecture is Rider native Android/iOS, Vendor web plus native Android/iOS, departmental Admin staff web-only, and a separate owner-only Super Admin native Android/iOS companion app. Codemagic is for native builds; do not trigger GitHub Actions. Treat source code and migrations as authoritative where this handover may be outdated.”
