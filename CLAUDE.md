# RABTA — Claude Project Instructions

Read this file first, then read `docs/RABTA_CLAUDE_HANDOFF.md` before making changes.

## Non-negotiable product architecture

RABTA is one delivery marketplace with shared Supabase backend and three role experiences:

- **Rider:** native Android and iOS apps.
- **Vendor:** web portal **and** native Android and iOS apps.
- **Departmental Admin staff:** web portal only.
- **Platform Owner / Super Admin:** dedicated, owner-only native Android and iOS companion app, separate from the departmental Admin web portal.

The root Vite/React application is the web platform (public landing site, Vendor portal, departmental Admin portal, and legacy Rider web experience). The `rabta-native/` Expo/React Native application contains role-configured Rider, Vendor and Owner/Super Admin apps. The Owner/Super Admin mobile app is an approved target, not legacy code. It is restricted to the platform owner (or an explicitly authorized owner-level identity), with server-enforced authorization; ordinary departmental Admin roles must not enter it. The full detailed operational workspace remains on the web. Do not conflate the owner app with the staff Admin portal.

The Vendor native app is an additional channel, not a replacement for the Vendor website. Both channels must use the same Supabase data model and business rules.

## Source of truth

- Repository: `Derawill-1/kuwait-delivery-marketplace-empty`
- Active working branch at handoff: `rabta/native-suite-consolidated`
- Handoff baseline commit: `14796d43e5a33d6e4b643c9698d9fe0c3a4903b5`
- Web application: repository root, `src/`, built with Vite.
- Native application: `rabta-native/`, built with Expo / React Native.
- Database migrations: `supabase/migrations/` and `database/rabta-admin-migrations/`.
- Codemagic configuration: root `codemagic.yaml`.
- Supabase project reference: `wqsmorcuqyqbecacazpq`.

Always inspect the current branch head before changing code. The baseline commit above is a handoff reference, not a claim that it will remain the latest commit.

## Build and release rules

- **Codemagic is the chosen cloud build service for native apps.** Do not trigger GitHub Actions workflows; they are intentionally manual and GitHub Actions minutes are being conserved for another project.
- The current `codemagic.yaml` contains Android workflows for Rider, Vendor and Owner/Super Admin, plus unsigned iOS Simulator workflows for all three native roles. The Admin-labelled native workflow is the dedicated Owner/Super Admin app, not the departmental Admin web portal. Treat the YAML as configured source, not proof that a build has passed.
- iOS Simulator workflows do not require Apple signing, but they do not produce installable physical-device/TestFlight releases. Those require Apple Developer membership, signing credentials, and separately validated release workflows.
- The departmental Admin portal is web-only. The owner companion app is native Android/iOS and must remain owner-only.
- Do not change build machine, workflow scope, signing, bundle identifiers, app versions or deployment configuration without explaining the impact and obtaining approval when it could affect cost, releases or existing users.
- Root web commands: `npm install`, `npm run build`, `npm run lint`, `npm run test:source-audit`, `npm run test:e2e`.
- Native project: `cd rabta-native && npm install`; Expo SDK is 58.x, React Native 0.88.x. Use SDK-compatible package versions and verify current official Expo documentation before using or adding Expo APIs.
- Native navigation currently uses React Navigation. Do not blindly apply Expo Router conventions from generic templates.
- Do not claim a build or test passed unless it was actually run and its result inspected.

## Secrets and data protection

- Never commit, print, request, or upload `.env` files, Supabase service-role keys, signing keys, keystores, passwords, access tokens, private Civil ID images, or real user records.
- Client apps should use the correct public/anonymous Supabase key with Row Level Security. Never put a service-role key in a client app or browser.
- Codemagic environment variables currently expected by the native build include `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the `RABTA_SUPABASE` group. Do not expose their values in chat or docs.
- Web code uses Vite environment variables; inspect the current Supabase client before assuming variable names.
- Treat rider identity documents and payout information as sensitive. Preserve private storage and server-side authorization.

## Product and design principles

- Brand: **RABTA**. Tagline: **“Your Business. Your Rider. Connected.”**
- Use one global, country-neutral master brand. Rider, Vendor, departmental Admin web, and Owner/Super Admin mobile experiences have distinct role identities consistent with the master brand. No Kuwait-only landmarks or national symbols in the global logo.
- Material Design 3 principles, 8pt spacing grid, shared design tokens, consistent components, responsive layouts, accessible controls, clear states and feedback.
- English and Arabic are supported. Arabic must be genuinely RTL, not merely translated text. Dark mode is required and must be tested for contrast and legibility.
- Preserve workflows and established business rules. Avoid cosmetic rewrites that break existing flows.
- User is building from an Android phone using Termux and does not currently have a laptop. Give concise, sequential steps and avoid requiring local Xcode/Android Studio. Prefer remote Codemagic builds.

## Marketplace rules already established

- No customer app is part of the current product scope.
- Vendor registration/profile completion can allow order creation while vendor verification runs in parallel. Vendor verification is based on WhatsApp and local-call checks; do not introduce a commercial registration number requirement without approval.
- Vendor categories: Clothing/Fashion, Footwear, Beauty, Books, Food, Other.
- Vendor scheduling uses Kuwait time (`Asia/Kuwait`): instant, same-day or scheduled; configured windows are 08:00–11:00, 11:00–14:00, 14:00–17:00, 17:00–20:00 and 21:00–00:00.
- Vendor payment references are not proof of payment until confirmed. Vendor wallet credit is for cancellations/refunds, not cash payout.
- Rider identity/compliance approval is required before a rider can accept or deliver jobs. Unapproved riders may browse but cannot accept tasks.
- Rider identity workflow includes Civil ID number, front/back Civil ID images and profile photo. The storage bucket `rider-private-documents` is private.
- Admin approval requires both WhatsApp and local-call checks to be acknowledged. Resubmission/update requests must reset the relevant contact-check flags.
- Rider task statuses include accepted, picked_up, in_progress and review_required; preserve recovery and history behaviour. One active task at a time.
- Rider navigation includes Jobs, History, Earnings and Account. Active task should remain recoverable from the first History card; completed history cards use green status styling.
- Support/help content is intended to be managed centrally from Admin and reflected across platforms.
- Any Nigeria expansion (e.g. Abakaliki/Enugu) is future scope. Current operations are Kuwait. Never hardcode Nigerian map defaults into Kuwait operations.
- Goods-in-transit insurance must not be represented as active/insured until a real policy is confirmed. If introduced, show delivery and insurance components transparently.

## How to work

1. Read the relevant source files, migrations and existing tests before editing.
2. State which app/channel is affected: public web, web Vendor, web departmental Admin, native Rider, native Vendor, native Owner/Super Admin, shared backend, or shared design system.
3. Reuse existing Supabase RPCs, schema and security policies. Do not invent table/column/function names; inspect migrations and live definitions where authorized.
4. Prefer a coherent root-cause correction over repeated patches. Do not create duplicate components or competing business logic between web and native.
5. Keep web and native Vendor behaviour aligned. Share backend rules through Supabase rather than duplicating authority in the clients.
6. Make focused changes, run relevant lint/typecheck/source-audit/build/tests, and report exactly what ran and what did not.
7. Before database changes, explain migration impact, data safety, RLS and rollback considerations. Never reset production data or delete records without explicit approval.
8. Do not deploy, run a paid build, trigger GitHub Actions, or modify production data without explicit user approval.
9. Keep a concise handoff note updated when architecture, workflow, database or product decisions change.

## First task for a new Claude session

Do not start coding immediately. First:
- inspect the full repository tree and current branch head;
- map the root web routes and role portals;
- map the native app role selection, screens, dependencies and navigation;
- inspect `codemagic.yaml` and identify exactly which Android/iOS workflows exist;
- inspect Supabase migrations and the current security-sensitive workflows;
- identify mismatches between the target architecture and existing legacy code;
- return a concise architecture/status report and proposed next task for approval.
