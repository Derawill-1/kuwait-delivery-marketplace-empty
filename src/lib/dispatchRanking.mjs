function finiteNonNegative(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function rankDispatchTasks(tasks, nowMs = Date.now()) {
  return tasks
    .map((task, index) => {
      const etaMinutes = finiteNonNegative(task.roadMinutes);
      const createdAt = typeof task.created_at === "string" ? Date.parse(task.created_at) : NaN;
      const waitingMinutes = Number.isFinite(createdAt)
        ? Math.max(0, (nowMs - createdAt) / 60000)
        : null;
      const routeScore = etaMinutes === null ? 0 : Math.max(0, 1 - Math.min(etaMinutes, 60) / 60);
      const waitingScore = waitingMinutes === null ? 0 : Math.min(waitingMinutes / 90, 1);
      const score = Math.round((routeScore * 0.7 + waitingScore * 0.3) * 100);
      const reasons = [];
      if (etaMinutes === null) {
        reasons.push("No verified road ETA; ranked lower");
      } else if (etaMinutes <= 10) {
        reasons.push("Short pickup ETA");
      } else {
        reasons.push(`Pickup ETA about ${Math.round(etaMinutes)} min`);
      }
      if (waitingMinutes !== null && waitingMinutes >= 30) reasons.push("Waiting longer");
      return {
        ...task,
        dispatchScore: score,
        dispatchReasons: reasons,
        _dispatchEta: etaMinutes,
        _dispatchWaiting: waitingMinutes,
        _dispatchOriginalIndex: index,
      };
    })
    .sort((a, b) =>
      b.dispatchScore - a.dispatchScore ||
      (b._dispatchWaiting ?? -1) - (a._dispatchWaiting ?? -1) ||
      (a._dispatchEta ?? Number.POSITIVE_INFINITY) - (b._dispatchEta ?? Number.POSITIVE_INFINITY) ||
      a._dispatchOriginalIndex - b._dispatchOriginalIndex
    )
    .map(({ _dispatchEta, _dispatchWaiting, _dispatchOriginalIndex, ...task }, index) => ({
      ...task,
      dispatchRank: index + 1,
    }));
}
