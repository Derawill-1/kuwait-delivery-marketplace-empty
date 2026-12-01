# Native RABTA application instructions

This folder contains the Expo / React Native mobile application shared by the Rider and Vendor apps. It also currently contains a legacy Admin screen, but the approved target architecture is **Rider native Android/iOS, Vendor web + native Android/iOS, Admin web-only**. Do not release or extend native Admin unless the product owner explicitly approves a change.

For product architecture, backend rules, security, build policy and working style, read the repository-root `CLAUDE.md` and `docs/RABTA_CLAUDE_HANDOFF.md`.

## Current stack (verify against package.json before changes)

- Expo SDK 58.x
- React Native 0.88.x
- React 19.3.x
- React Navigation 7
- Supabase JS 2.x
- Codemagic for cloud native builds

## Important project-specific rules

- Navigation currently uses **React Navigation**. Do not assume Expo Router or create `src/app/` routes.
- The app role is selected through `EXPO_PUBLIC_APP_ROLE`. Rider and Vendor are the target native release roles.
- App identity, bundle/package IDs, icons and plugins are configured in `app.config.ts`.
- Codemagic currently defines Android APK workflows. iOS workflows still need to be implemented and verified for Rider and Vendor.
- Do not trigger GitHub Actions. Do not start paid Codemagic builds without owner approval.
- Do not create or commit generated `android/` or `ios/` directories unless the project owner explicitly changes the native generation strategy. The checked-in app uses Expo prebuild during the Codemagic workflow.
- Never put Supabase service-role credentials, signing keys, keystores, passwords, Civil ID images or real personal data in source control or client bundles.

## Expo / React Native API changes

Expo releases can introduce breaking changes. Before changing Expo APIs or adding native dependencies:
1. Read the exact Expo version from `package.json`.
2. Consult the matching versioned Expo documentation and package compatibility table.
3. Prefer `npx expo install <package>` for SDK-compatible native dependencies.
4. Run typecheck/lint and Expo diagnostics where available.
5. State clearly whether a native rebuild is required after dependency/config changes.

## Verification

Run the relevant checks before declaring work complete. Report commands actually run and their results. Never claim device validation unless the owner has tested the build on a device.
