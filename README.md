# RABTA — Delivery Marketplace

**Your Business. Your Rider. Connected.**

RABTA is a delivery marketplace connecting businesses with independent riders. The platform is designed to support multiple countries while sharing one secure backend and a consistent product experience.

## Platform architecture

| Platform | Web | Android | iOS |
|---|---|---|---|
| Rider | Legacy/transition experience | Native app | Native app |
| Vendor | Full vendor portal | Native app | Native app |
| Admin staff | Full departmental admin portal | No | No |
| Owner / Super Admin | Owner workspace (web access as authorized) | Dedicated owner app | Dedicated owner app |

**Target architecture:** Rider is native Android/iOS. Vendor is web plus native Android/iOS. Departmental Admin staff use the web portal. The platform Owner/Super Admin also has a separate, owner-only native Android/iOS companion app for monitoring, alerts and essential owner actions. The Super Admin app is not a general staff Admin app; it must enforce owner-level authorization on the server and in the client. The full operational workspace remains on the web.

See [`docs/PLATFORM_ARCHITECTURE.md`](docs/PLATFORM_ARCHITECTURE.md) for the canonical platform matrix, Owner/Super Admin scope, app identities and release boundaries.

## Technology

- **Web:** React, TypeScript and Vite
- **Native:** Expo / React Native
- **Backend:** Supabase (database, authentication, storage and server-side functions)
- **Native builds:** Codemagic
- **Source control:** GitHub

The web portals and native apps use the shared Supabase backend. Preserve existing database contracts, authentication rules, role permissions and business workflows when making changes.

## Repository layout

| Path | Purpose |
|---|---|
| `src/` | Web application, including public pages and Vendor/Admin portals |
| `rabta-native/` | Role-configured native mobile apps: Rider, Vendor and Owner/Super Admin |
| `supabase/` | Supabase configuration and backend resources |
| `database/` | Database-related project resources, where present |
| `scripts/` | Development and maintenance scripts |
| `docs/` | Project documentation and handover notes |

The native Admin/Super Admin experience is a distinct owner-only mobile product, not the departmental Admin web portal. Some folders or resources may evolve. Check the actual repository before assuming a path or implementation exists.

## Product and design principles

- Use Material Design 3 principles and a consistent 8-point spacing grid.
- Maintain shared design tokens for color, spacing, typography, radius and elevation.
- Support English and Arabic, including correct right-to-left layouts where applicable.
- Preserve established role boundaries: Rider, Vendor and Admin must not receive one another's private workflows.
- Treat security, privacy, authorization and data integrity as core requirements.
- Prefer coordinated changes across platforms over isolated patches that create inconsistent behavior.

## Development and contribution guidance

1. Read `CLAUDE.md` before making project changes.
2. Read `docs/RABTA_CLAUDE_HANDOFF.md` for the current architecture, decisions and handover context.
3. Read `rabta-native/AGENTS.md` before changing native application code.
4. Inspect existing implementations, migrations, policies and server-side functions before modifying related behavior.
5. Do not treat RABTA as a greenfield project or replace working systems without an approved migration plan.
6. Do not commit secrets, environment files, signing credentials, private documents or real user data.
7. Do not trigger GitHub Actions workflows. Codemagic is the selected service for native build workflows unless the project owner explicitly approves a change.

## Build and release

- Use the repository's documented scripts and configuration; verify commands against the current project files.
- Use Codemagic for Android and iOS native builds.
- Do not assume an iOS workflow is configured or release-ready until it has been inspected and successfully validated.
- Test changes in the affected web and/or native applications before release.

## Project status

RABTA is an actively developed project. Documentation describes the intended architecture; always verify implementation and build readiness against the current source before reporting a feature as complete.

---

**Brand:** RABTA  
**Tagline:** Your Business. Your Rider. Connected.
