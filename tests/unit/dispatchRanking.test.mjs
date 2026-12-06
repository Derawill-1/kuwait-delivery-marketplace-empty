import test from "node:test";
import assert from "node:assert/strict";
import { rankDispatchTasks } from "../../src/lib/dispatchRanking.mjs";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const task = (id, roadMinutes, ageMinutes) => ({
  task_key: id,
  roadMinutes,
  created_at: ageMinutes === null ? null : new Date(NOW - ageMinutes * 60_000).toISOString(),
});

test("ranks verified short pickup ETA ahead of a longer route when wait age is equal", () => {
  const ranked = rankDispatchTasks([
    task("long", 35, 10),
    task("short", 5, 10),
  ], NOW);
  assert.deepEqual(ranked.map(x => x.task_key), ["short", "long"]);
  assert.equal(ranked[0].dispatchRank, 1);
  assert.ok(ranked[0].dispatchScore > ranked[1].dispatchScore);
  assert.ok(ranked[0].dispatchReasons.includes("Short pickup ETA"));
});

test("waiting time improves priority without overriding every route factor", () => {
  const ranked = rankDispatchTasks([
    task("newer", 20, 5),
    task("older", 20, 80),
  ], NOW);
  assert.equal(ranked[0].task_key, "older");
  assert.ok(ranked[0].dispatchReasons.includes("Waiting longer"));
});

test("missing road ETA is not interpreted as zero minutes or estimated", () => {
  const ranked = rankDispatchTasks([
    task("missing", null, 0),
    task("verified", 25, 0),
  ], NOW);
  assert.equal(ranked[0].task_key, "verified");
  assert.equal(ranked[1].dispatchScore, 0);
  assert.ok(ranked[1].dispatchReasons.includes("No verified road ETA"));
});

test("invalid ETA and missing timestamps remain unknown and do not mutate inputs", () => {
  const source = [{ task_key: "invalid", roadMinutes: "unknown", created_at: "not-a-date" }];
  const before = structuredClone(source);
  const ranked = rankDispatchTasks(source, NOW);
  assert.equal(ranked[0].dispatchScore, 0);
  assert.deepEqual(source, before);
});

test("future task timestamps do not create negative waiting-time bonuses", () => {
  const ranked = rankDispatchTasks([task("future", 10, -30)], NOW);
  assert.equal(ranked[0].dispatchScore, 58);
});

test("stable ordering is retained for fully tied recommendations", () => {
  const ranked = rankDispatchTasks([
    { task_key: "first", roadMinutes: 10, created_at: null },
    { task_key: "second", roadMinutes: 10, created_at: null },
  ], NOW);
  assert.deepEqual(ranked.map(x => x.task_key), ["first", "second"]);
});
