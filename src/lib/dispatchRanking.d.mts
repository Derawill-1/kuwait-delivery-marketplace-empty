export type DispatchTaskCandidate = {
  roadMinutes?: number | null;
  created_at?: string | null;
  [key: string]: unknown;
};
export type RankedDispatchTask<T extends DispatchTaskCandidate> = T & {
  dispatchScore: number;
  dispatchReasons: string[];
  dispatchRank: number;
};
export function rankDispatchTasks<T extends DispatchTaskCandidate>(
  tasks: T[],
  nowMs?: number
): RankedDispatchTask<T>[];
