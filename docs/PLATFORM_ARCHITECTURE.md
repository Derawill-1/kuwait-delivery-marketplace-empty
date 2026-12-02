# RABTA Platform Architecture

**Status:** Approved product architecture  
**Brand:** RABTA — Your Business. Your Rider. Connected.  
**Repository:** `Derawill-1/kuwait-delivery-marketplace-empty`  
**Working branch:** `rabta/native-suite-consolidated`

## Platform matrix

| Audience / role | Web | Android | iOS |
|---|---|---|---|
| Public website | Yes | No | No |
| Rider | Legacy/transition web only | Native Rider app | Native Rider app |
| Vendor | Full Vendor portal | Native Vendor app | Native Vendor app |
| Departmental Admin staff | Full Admin operations portal | No | No |
| Platform Owner / Super Admin | Owner access where authorized | Dedicated native Owner app | Dedicated native Owner app |

## Important distinction: Admin staff vs Owner/Super Admin

RABTA has two different administrative experiences:

1. **Departmental Admin web portal** — used by authorized staff such as customer care, finance, operations, rider/vendor management, compliance and system administration. Access is permission-scoped by role.
2. **Owner/Super Admin mobile app** — a separate Android and iOS companion app for the platform owner. It is not a general staff app and must not grant access merely because a user is an Admin.

The Owner/Super Admin app is intended for focused owner oversight: platform health and activity, alerts, orders/deliveries, rider and vendor activity, financial and payout monitoring, important approvals, audit visibility and essential owner actions. Detailed administration and complex configuration remain in the web workspace.

The native role value `admin` means **Owner/Super Admin**. It must be protected by server-side authorization and client-side route gating. The owner permission `*` (or a separately approved owner-level authorization mechanism) is required. Departmental permissions such as `finance_manager`, `operations_manager`, `customer_care`, `compliance_officer`, `rider_vendor_manager` and `system_admin` do not by themselves authorize the owner app.

## Native app identities

| Native app | Expo role | Android package / iOS bundle ID |
|---|---|---|
| RABTA Rider | `rider` | `com.rabta.rider` |
| RABTA Vendor | `vendor` | `com.rabta.vendor` |
| RABTA Super Admin | `admin` | `com.rabta.admin` |

App names, icons, launch experience and role-specific navigation must remain distinct while sharing the RABTA design system and Supabase backend.

## Source locations

- Web application: repository root, `src/`
- Native application: `rabta-native/`
- Role-specific Expo identity: `rabta-native/app.config.ts`
- Native role authorization: `rabta-native/src/lib/authorization.ts`
- Native owner dashboard: `rabta-native/src/screens/AdminDashboard.tsx`
- Native launch and app shell: `rabta-native/App.tsx`
- Cloud native workflows: root `codemagic.yaml`
- Shared backend: `supabase/`

## Build and release status

Codemagic configuration includes Android workflows and unsigned iOS Simulator workflows for Rider, Vendor and Super Admin. Configuration presence is not proof of a successful build. iOS Simulator artifacts are not installable physical-device/TestFlight releases. Those require Apple Developer membership, signing credentials and separate release validation.

Do not trigger GitHub Actions. Do not start paid Codemagic builds or production deployment without the owner's approval.

## Cross-platform principles

- One shared Supabase backend; clients do not duplicate authority for business rules.
- Enforce access with server-side permissions/RLS/RPC checks; UI hiding alone is not security.
- Departmental Admin roles never inherit owner privileges.
- Keep Rider, Vendor and Owner/Super Admin app identities, icons, navigation and launch animations separate.
- Use Material Design 3, shared design tokens, 8pt spacing, accessible states, English/Arabic and real RTL support.
- Preserve established workflows and data contracts.


## Vendor e-commerce API integration

See [Vendor API Integration Specification](VENDOR_API_INTEGRATION_SPEC.md). Global controls belong to the Owner app, daily operational management to the departmental Admin website, and vendor setup to Vendor web/native apps. API orders share backend order and finance rules; prepaid API balance is separate from cancellation/refund credit.
