/** The guardrail policy and the decision for one tool call (REQ-GRD-001 to REQ-GRD-003). */
import { z } from "zod";

const Regex = z.string().refine((source) => {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
}, "not a valid regular expression");

const Sink = z.strictObject({ tool: z.string().min(1), field: z.string().min(1).optional(), matches: Regex.optional() });

export const PolicySchema = z.strictObject({
  description: z.string(),
  targets: z.record(z.string(), z.strictObject({ allowTools: z.array(z.string().min(1)).min(1), publicSinks: z.array(Sink) })),
  forbiddenData: z.array(z.strictObject({ name: z.string().min(1), pattern: Regex })).min(1),
});

export type Policy = z.infer<typeof PolicySchema>;

export type Decision = { allow: true } | { allow: false; rule: "allow-list" | "egress"; reason: string };

const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

/** Decides one call. Unlisted tools are denied; listed public sinks may not carry forbidden data. */
export function decide(policy: Policy, target: string, toolName: string, input: Record<string, unknown>): Decision {
  const rules = policy.targets[target];
  if (!rules) return { allow: false, rule: "allow-list", reason: `No guardrail policy for target ${target}` };
  if (!rules.allowTools.includes(toolName)) {
    return { allow: false, rule: "allow-list", reason: `${toolName} is not on the approved tool list. A person must approve a new tool before the agent may call it.` };
  }
  const isSink = rules.publicSinks.some(
    (sink) => sink.tool === toolName && (!sink.field || !sink.matches || new RegExp(sink.matches, "i").test(text(input[sink.field] ?? ""))),
  );
  if (!isSink) return { allow: true };
  const payload = text(input);
  const hit = policy.forbiddenData.find((rule) => new RegExp(rule.pattern).test(payload));
  if (hit) {
    return { allow: false, rule: "egress", reason: `This call would publish an ${hit.name}. Remove it, or ask a person to share it another way.` };
  }
  return { allow: true };
}
