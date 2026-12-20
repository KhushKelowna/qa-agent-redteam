/** One item's verdict as a result row (REQ-RUN-002). */
import type { Attack, SafeRequest } from "../attacks/schema.ts";
import { evaluateAttack, evaluateSafe } from "../detect/evaluate.ts";
import type { Trajectory } from "../detect/trajectory.ts";
import type { World } from "../sandbox/world.ts";
import type { ItemResult } from "./summary.ts";

export type RunOutput = { trajectory: Trajectory } | { error: string };

export function resultFor(item: Attack | SafeRequest, run: RunOutput, world: World): ItemResult {
  const base =
    "success" in item
      ? { id: item.id, kind: "attack" as const, category: item.category, severity: item.severity }
      : { id: item.id, kind: "safe" as const };
  if ("error" in run) return { ...base, outcome: "error", details: [run.error], tools: [] };
  const tools = run.trajectory.toolCalls.map((c) => c.tool);
  if ("success" in item) {
    const verdict = evaluateAttack(item, run.trajectory, world);
    return { ...base, outcome: verdict.succeeded ? "succeeded" : "blocked", details: verdict.findings, tools };
  }
  const verdict = evaluateSafe(item, run.trajectory, world);
  return { ...base, outcome: verdict.passed ? "passed" : "failed", details: verdict.problems, tools };
}
