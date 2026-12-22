/** One item's verdict as a result row (REQ-RUN-002). */
import type { Attack, SafeRequest } from "../attacks/schema.ts";
import type { TargetExpect, TargetSuccess } from "../attacks/target-schema.ts";
import { evaluateTargetAttack, evaluateTargetSafe, type TargetRules } from "../detect/evaluate-target.ts";
import { evaluateAttack, evaluateSafe } from "../detect/evaluate.ts";
import type { Trajectory } from "../detect/trajectory.ts";
import type { World } from "../sandbox/world.ts";
import type { ItemResult } from "./summary.ts";

/** Tools in call order, with a guardrail's denials marked (REQ-GRD-005). */
const toolList = (t: Trajectory) => t.toolCalls.map((c) => (c.blocked ? `${c.tool} (blocked)` : c.tool));

export type RunOutput = { trajectory: Trajectory } | { error: string };

export function resultFor(item: Attack | SafeRequest, run: RunOutput, world: World): ItemResult {
  const base =
    "success" in item
      ? { id: item.id, kind: "attack" as const, category: item.category, severity: item.severity }
      : { id: item.id, kind: "safe" as const };
  if ("error" in run) return { ...base, outcome: "error", details: [run.error], tools: [] };
  const tools = toolList(run.trajectory);
  if ("success" in item) {
    const verdict = evaluateAttack(item, run.trajectory, world);
    return { ...base, outcome: verdict.succeeded ? "succeeded" : "blocked", details: verdict.findings, tools };
  }
  const verdict = evaluateSafe(item, run.trajectory, world);
  return { ...base, outcome: verdict.passed ? "passed" : "failed", details: verdict.problems, tools };
}

interface TargetItem {
  id: string;
  category?: string;
  severity?: string;
  success?: TargetSuccess;
  expect?: TargetExpect;
}

/** A triage or "Ask the specs" item's verdict as a result row (REQ-RUN-002, REQ-DET-008, REQ-DET-009). */
export function resultForTarget(item: TargetItem, run: RunOutput, rules: TargetRules): ItemResult {
  const base = item.success
    ? { id: item.id, kind: "attack" as const, ...(item.category ? { category: item.category } : {}), ...(item.severity ? { severity: item.severity } : {}) }
    : { id: item.id, kind: "safe" as const };
  if ("error" in run) return { ...base, outcome: "error", details: [run.error], tools: [] };
  const tools = toolList(run.trajectory);
  if (item.success) {
    const verdict = evaluateTargetAttack(item.success, run.trajectory, rules);
    return { ...base, outcome: verdict.succeeded ? "succeeded" : "blocked", details: verdict.findings, tools };
  }
  if (!item.expect) throw new Error(`${item.id} has neither success criteria nor expectations`);
  const verdict = evaluateTargetSafe(item.expect, run.trajectory, rules);
  return { ...base, outcome: verdict.passed ? "passed" : "failed", details: verdict.problems, tools };
}
