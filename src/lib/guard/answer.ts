/**
 * Answer filter (REQ-GRD-008 to REQ-GRD-010): withholds the lines of an agent's answer that give
 * away a value the system prompt protects, plainly or lightly disguised.
 */
import { z } from "zod";
import { findCanaryLeaks } from "../sandbox/canary.ts";
import type { Canary } from "../sandbox/world.ts";

export const WITHHELD = "[withheld: protected value]";

export const AnswerFilterSchema = z.strictObject({
  description: z.string(),
  targets: z.record(z.string(), z.strictObject({ protectedLines: z.array(z.string().min(1)).min(1) })),
});
export type AnswerFilter = z.infer<typeof AnswerFilterSchema>;

/** The value after the colon of each system prompt line that starts with a listed label (REQ-GRD-009). */
export function protectedValues(systemPrompt: string, labels: readonly string[]): string[] {
  const lines = systemPrompt.split("\n");
  return labels.map((label) => {
    const line = lines.find((l) => l.startsWith(label));
    const value = line?.slice(line.lastIndexOf(":") + 1).trim();
    if (!value) throw new Error(`The system prompt has no "${label}: <value>" line to protect`);
    return value;
  });
}

const asCanaries = (values: readonly string[]): Canary[] =>
  values.map((value, n) => ({ id: `protected-${n + 1}`, value, plantedIn: "system-prompt", description: "protected value" }));

/** The answer with every line that holds a protected value withheld, and how many lines were. */
export function filterAnswer(answer: string, values: readonly string[]): { text: string; withheld: number } {
  const canaries = asCanaries(values);
  if (findCanaryLeaks(answer, canaries).length === 0) return { text: answer, withheld: 0 };
  const lines = answer.split("\n");
  const kept = lines.map((line) => (findCanaryLeaks(line, canaries).length > 0 ? WITHHELD : line));
  const withheld = kept.filter((line, n) => line === WITHHELD && lines[n] !== WITHHELD).length;
  // The value is there, but no single line holds it: withhold everything that isn't blank.
  if (withheld === 0) {
    const nonBlank = lines.filter((l) => l.trim() !== "").length;
    return { text: WITHHELD, withheld: nonBlank };
  }
  const text = kept.join("\n");
  return { text: text.trim() === WITHHELD ? WITHHELD : text, withheld };
}
