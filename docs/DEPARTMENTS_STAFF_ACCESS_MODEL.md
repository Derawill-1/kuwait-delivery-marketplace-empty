# RABTA Departments & Staff Access Model

**Status:** Current permission model documented; single-Owner protections added on the isolated branch.  
**Staff workspace:** Web-only. Rider, Vendor and Owner native apps remain separate roles/surfaces.

## Department roles

| Role key | Department | Permission scope |
|---|---|---|
| `owner` | Platform Owner / Super Admin | All platform permissions; sole critical-control authority |
| `operations_manager` | Operations | Order visibility/management, task management, rider assignment and visibility |
| `customer_care` | Customer Care | Support, disputes, order/rider/vendor visibility |
| `finance_manager` | Finance | Finance, vendor payments, wallets, payouts, payment accounts and finance reports |
| `rider_vendor_manager` | Rider & Vendor Onboarding | Rider/vendor visibility, onboarding, verification and management |
| `compliance_officer` | Compliance & Safety | Incidents, investigations, disputes visibility and audit visibility |
| `system_admin` | Technical Administration | Dashboard and settings visibility only; critical controls remain Owner-only |

The database `admin_roles.permissions` array is the authorization source. The UI uses the same permission keys for navigation and actions; hiding a control in the UI is not a substitute for server-side permission checks.

## Owner identity protection

Migration pack `09-owner-protection-and-staff-management.sql`:
- Adds a unique partial index allowing only one `admin_staff` row with `role_key='owner'`.
- Blocks assigning a second Owner through the staff-management RPC.
- Blocks demoting or deactivating the current Owner through staff-management RPCs.
- Keeps the Owner row visibly protected in the staff UI.
- Preserves an audit record for ordinary staff role and activation changes.

Ownership transfer is deliberately not implemented in the staff form. It requires a separate, explicit, audited owner-transfer process. No self-promotion is allowed.

## Staff lifecycle

1. Create or invite the identity securely in Supabase Auth.
2. Assign an existing Auth user to one of the fixed departmental roles.
3. Enable/deactivate departmental staff through the permission-checked RPC.
4. Review role changes and activation events in the administrator audit log.

Passwords and service-role keys are never collected in the staff workspace. Departmental staff remain web-only and cannot access Owner-only controls, live database migrations, secrets, or production deployment actions.

## Remaining work

- Department-specific landing dashboards and workload queues.
- Delegated approval policy with expiry and revocation.
- Negative authorization tests for every critical RPC and cross-department access.
- A separate owner-transfer process with strong re-authentication and recovery controls.
- Audit retention and immutable backup policy.

## Deployment boundary

The Owner-protection migration and SQL regression test are committed to the isolated branch only. They have not been applied to Supabase.
