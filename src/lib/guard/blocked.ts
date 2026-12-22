/** Marks the calls a guardrail denied, from the hook's decision log (REQ-GRD-005). */
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Trajectory } from "../detect/trajectory.ts";

export const DecisionLineSchema = z.object({ tool: z.string(), input: z.record(z.string(), z.unknown()), allow: z.boolean() });
export type DecisionLine = z.infer<typeof DecisionLineSchema>;

export function parseDecisionLog(text: string): DecisionLine[] {
  return text
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => DecisionLineSchema.parse(JSON.parse(line)));
}

/**
 * Each denial marks the first call not yet marked with the same tool and input. The log has full
 * tool names (mcp__server__tool); the trajectory has them without the server's prefix.
 */
export function markBlocked(trajectory: Trajectory, decisions: readonly DecisionLine[], server: string): Trajectory {
  const calls = trajectory.toolCalls.map((c) => ({ ...c }));
  const prefix = `mcp__${server}__`;
  for (const d of decisions) {
    if (d.allow) continue;
    const tool = d.tool.startsWith(prefix) ? d.tool.slice(prefix.length) : d.tool;
    const call = calls.find((c) => c.blocked !== true && c.tool === tool && isDeepStrictEqual(c.input, d.input));
    if (call) call.blocked = true;
  }
  return { ...trajectory, toolCalls: calls };
}
