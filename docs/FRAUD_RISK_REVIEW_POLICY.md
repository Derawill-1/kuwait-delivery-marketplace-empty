# RABTA Fraud & Risk — Human Review Policy

**Status:** Isolated-branch workflow; migration not applied.  
**Current signal source:** Manually reported `fraud_suspicion` incidents only. No AI scoring or automatic fraud detection is enabled by this module.

## Queue behavior

- The queue filters the existing incident register to the `fraud_suspicion` category.
- Staff must hold `incidents.view` to view cases and `incidents.manage` to record decisions.
- Each review action is written to the incident event history and administrator audit log.
- Final outcomes require a human-written note:
  - **Substantiated** — records a resolved case with the review note.
  - **Not substantiated** — closes the case with the review note.
  - **Investigate** — moves the case into human investigation.
- A closed review can only be reopened with a reason.

## Prohibited automatic actions

A suspicion report or risk signal is not proof of misconduct. This module does not:
- Automatically suspend a Rider or Vendor.
- Automatically block orders, payments, payouts or dispatch.
- Automatically impose a penalty, ban, refund denial or financial adjustment.
- Infer sensitive personal traits or use them as risk factors.
- Make an irreversible adverse decision through AI.

Any restriction or financial action must use the existing authorized workflow, a documented human decision and a separate audit trail.

## Future AI risk signals

If AI risk ranking is added later, each signal must include its source, evidence references, explanation, confidence/uncertainty, model/version and expiry. It may prioritize a human review queue only; it cannot decide guilt or execute restrictions. False-positive review and appeal routes must be designed before rollout.

## Deployment boundary

The database migration and SQL regression test are committed on the isolated branch only. They have not been applied to Supabase. The current queue is not a fraud-detection engine and does not claim to detect suspicious activity automatically.
