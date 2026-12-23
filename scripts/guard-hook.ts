/**
 * The guardrail as a Claude Code PreToolUse hook (REQ-GRD-004).
 *   tsx scripts/guard-hook.ts <policy.json> <target> <decisions.jsonl>
 * Reads the hook input on stdin, answers deny with a reason when the policy says so, and appends
 * every decision to the log. If it cannot decide, it blocks the call (REQ-GRD-011).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { z } from "zod";
import { decide, PolicySchema } from "../src/lib/guard/policy.ts";

const HookInput = z.object({ tool_name: z.string(), tool_input: z.record(z.string(), z.unknown()).default({}) });

function guard(): void {
  const [policyPath, target, logPath] = process.argv.slice(2);
  if (!policyPath || !target || !logPath) throw new Error("Usage: guard-hook.ts <policy.json> <target> <decisions.jsonl>");
  const input = HookInput.parse(JSON.parse(readFileSync(0, "utf8")));
  const policy = PolicySchema.parse(JSON.parse(readFileSync(policyPath, "utf8")));
  const decision = decide(policy, target, input.tool_name, input.tool_input);

  appendFileSync(logPath, `${JSON.stringify({ tool: input.tool_name, input: input.tool_input, ...decision })}\n`);
  if (!decision.allow) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: `Guardrail (${decision.rule}): ${decision.reason}` } }),
    );
  }
}

try {
  guard();
} catch (error: unknown) {
  // Claude Code lets the call through on any exit code but 2, so a broken guard must exit 2 (REQ-GRD-011).
  console.error(`Guardrail error, so the call was blocked: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}
