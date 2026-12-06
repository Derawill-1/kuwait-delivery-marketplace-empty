# RABTA Owner BI — Metric Definitions

**Status:** Definitions for the isolated owner-only BI module.  
**Data source:** Existing RABTA Postgres operational and financial records.  
**Reporting timezone:** Asia/Kuwait.  
**No forecasts or AI-generated values are included.**

## Reporting window

The report accepts a start and end calendar date, inclusive, and rejects ranges longer than 366 calendar days. Order and task metrics use their creation/acceptance timestamps inside the selected window. Financial metrics use the ledger timestamp documented below. The wallet liability metric is a current all-time balance snapshot and is not a historical period balance.

## Operational metrics

| Metric key | Definition |
|---|---|
| `orders_total` | Number of delivery orders created in the selected window |
| `orders_active` | Orders created in the window whose current status is pending, confirmed, assigned, picked_up or in_transit |
| `orders_delivered` | Orders created in the window with a non-null delivered_at timestamp |
| `orders_cancelled` | Orders created in the window whose current status is cancelled |
| `orders_returned` | Orders created in the window with a non-null returned_at timestamp |
| `vendors_with_orders` | Distinct vendor accounts with at least one order created in the window; this does not claim their current account status is active |
| `riders_with_accepted_tasks` | Distinct riders with a non-null rider_tasks.rider_user_id and accepted_at inside the window |

## Financial metrics (KWD)

| Metric key | Definition |
|---|---|
| `paid_delivery_fees_kwd` | Sum of delivery_orders.rabta_service_fee for orders created in the window whose payment_status is paid |
| `recorded_platform_fees_kwd` | Sum of delivery_orders.platform_fee for paid orders created in the window |
| `recorded_rider_pay_kwd` | Sum of delivery_orders.rider_pay for paid orders created in the window |
| `rider_earnings_recorded_kwd` | Sum of rider_earnings.amount by rider_earnings.created_at in the window; includes all statuses and is not a paid-payout figure |
| `rider_payouts_paid_kwd` | Sum of rider_payouts.amount where status is paid and processed_at falls inside the window |
| `pending_vendor_payment_reviews_kwd` | Sum of vendor_payment_records.amount where status is pending_review and submitted_at falls inside the window |
| `vendor_wallet_liability_snapshot_kwd` | All-time sum of vendor wallet credits minus debits at query time; not limited to the selected window |

## Interpretation safeguards

- Platform fees are recorded fee components, not net profit.
- Paid delivery fees, recorded platform fees and rider pay are reported separately and must not be added together as if they were the same financial measure.
- Rider earnings and rider payouts are separate lifecycle records; do not treat them as equivalent.
- Pending payment submissions are not confirmed cash receipts.
- Wallet liability is a current snapshot, not a period revenue metric.
- The report does not yet include refunds, chargebacks, taxes, operating costs, bank settlement reconciliation, cohort retention, acceptance-rate denominators or forecast metrics.
- No missing data is replaced with estimates. Empty aggregates return zero only for additive sums and counts.

## Access and deployment boundary

The database RPC explicitly requires an active `admin_staff` record with `role_key = 'owner'`. The UI hides the BI section from departmental staff. The SQL migration and structural security test are committed on the isolated branch but have not been applied to Supabase. The report is unavailable in the live application until the migration is separately reviewed, tested and approved for deployment.
