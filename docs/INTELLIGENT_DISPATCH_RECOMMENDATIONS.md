# RABTA Intelligent Dispatch — Recommendation Foundation

**Status:** Deterministic Rider-side recommendation ranking on the isolated branch.  
**Not an AI model and not automatic dispatch.**

## Current ranking inputs

The available-task list is ranked using only:
- Verified road travel time from the Rider's current position to the vendor pickup.
- How long the delivery request has waited since `created_at`.

No nationality, gender, age, ethnicity, religion, health, disability, personal identity or other sensitive trait is used.

## Score

For each candidate:
- Pickup-route score = `max(0, 1 - min(roadMinutes, 60) / 60)`.
- Waiting score = `min(waitingMinutes / 90, 1)`.
- Recommendation score = `round(100 × (0.70 × pickupRouteScore + 0.30 × waitingScore)`.

The result is a transparent ordering aid, not a probability of success. Missing road ETA contributes zero to the route component; no route is fabricated. Waiting time can still affect a task's ranking when route data is unavailable.

Tie-breaking uses longer waiting time, then shorter verified pickup ETA, then original stable order.

## Rider control

- The top-ranked task is marked **Recommended** and shows the reason(s).
- The Rider can inspect any task and voluntarily accept or ignore it.
- No task is accepted, assigned or dispatched automatically by this ranking.
- Existing eligibility and payment gates remain authoritative.
- A task with missing route information remains visible; the UI continues to disclose when road routes could not be calculated.

## Tests

`tests/unit/dispatchRanking.test.mjs` covers route priority, waiting-time priority, missing ETA, invalid values, input immutability, future timestamps and stable ties.

## Future work

This is a first deterministic foundation. It does not yet optimize multi-stop routes, predict demand, balance workload across the whole Rider pool, or ingest live traffic. Any later AI recommendations must remain explainable and advisory; Rider acceptance stays voluntary.
