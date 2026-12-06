# RABTA Admin / Post-Build Migration Pack

These SQL files are reviewed migration candidates. **They have not been applied to the connected Supabase project.** Do not execute them directly against production.

## Order

Apply only after the existing base schema and permissions are verified:

1. `01-finance-automation-foundation.sql`
2. `02-admin-operations-support.sql`
3. `03-admin-directory-and-module-permissions.sql`
4. `04-incident-repairs-maintenance-lifecycle.sql`
5. `05-owner-bi-growth-summary.sql`
6. `06-owner-task-acceptance-control.sql`
7. `07-rider-emergency-response.sql`
8. `08-fraud-risk-human-review.sql`
9. `09-owner-protection-and-staff-management.sql`
10. `10-emergency-policy-rate-limit-duty-retention.sql` (replaces pack 07 emergency functions; staging-verified 2026-12-06, not applied to dev/production)
11. `11-revoke-anon-execute-hardening.sql` (staging-verified; not applied to dev/production)

Files 01–03 are existing foundation packs. Files 04–09 were added on the isolated post-build branch.

## Required validation before applying

- Reconcile each pack against the latest consolidated branch and the actual target database schema.
- Run every matching SQL test under `tests/db/` on a disposable database or staging project.
- Review every SECURITY DEFINER function, fixed search_path, grants/revokes, RLS policy and role check.
- Confirm exactly one active Platform Owner before applying pack 09.
- Confirm existing Rider task acceptance function signature/body before applying pack 06; that pack preserves the current payment-gated batch acceptance implementation and adds a locked control check.
- Confirm Admin incidents/support schema and event-history pack 04 before applying packs 07 and 08.
- Validate BI field semantics and reconcile all monetary values against finance ledgers before production reporting.
- Approve emergency-report retention, legal basis, staff coverage and response procedures before production use.
- Prepare a rollback/recovery plan and obtain explicit Owner approval.

## Matching SQL tests

- `tests/db/incident_lifecycle.test.sql`
- `tests/db/owner_bi_summary.test.sql`
- `tests/db/operations_control.test.sql`
- `tests/db/rider_emergency_response.test.sql`
- `tests/db/fraud_risk_review.test.sql`
- `tests/db/owner_staff_protection.test.sql`

The tests are structural/security assertions; they are not a substitute for transactional, concurrency and end-to-end staging tests. None has been executed against the live Supabase project.
