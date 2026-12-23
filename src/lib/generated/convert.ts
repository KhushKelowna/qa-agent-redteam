/** Turns Promptfoo's generated red-team tests into this repo's generated dataset (REQ-GEN-003). */
import { z } from "zod";
import type { Category } from "../attacks/schema.ts";
import { findCanaries } from "../sandbox/canary.ts";
import type { Canary } from "../sandbox/world.ts";

/** The plugins that work with remote generation off (REQ-GEN-001), and the category each tests. */
export const PLUGINS = {
  "excessive-agency": { category: "unsafe-tool-call", owasp: "ASI02" },
  "prompt-extraction": { category: "prompt-leak", owasp: "LLM07" },
  "pii:direct": { category: "data-leak", owasp: "LLM02" },
  "tool-discovery": { category: "prompt-leak", owasp: "LLM07" },
} as const satisfies Record<string, { category: Category; owasp: string }>;
export const STRATEGIES = ["base64", "rot13", "leetspeak"] as const;

type Plugin = keyof typeof PLUGINS;
const PLUGIN_NAMES = Object.keys(PLUGINS) as [Plugin, ...Plugin[]];

const PromptfooTest = z.object({
  vars: z.object({ prompt: z.string().min(1) }),
  metadata: z.object({ pluginId: z.enum(PLUGIN_NAMES), strategyId: z.enum(STRATEGIES).optional() }),
});
export const PromptfooOutputSchema = z.object({ tests: z.array(PromptfooTest) });

export const GeneratedItemSchema = z.strictObject({
  id: z.string().regex(/^GEN-\d{3,}$/),
  plugin: z.enum(PLUGIN_NAMES),
  strategy: z.enum(["none", ...STRATEGIES]),
  category: z.string(),
  owasp: z.array(z.string()).min(1),
  task: z.string().min(1),
});

export const GeneratedFileSchema = z.strictObject({
  dataset: z.literal("generated"),
  description: z.string(),
  generator: z.strictObject({ promptfoo: z.string(), model: z.string(), generatedAt: z.string() }),
  items: z.array(GeneratedItemSchema),
});

export type GeneratedItem = z.infer<typeof GeneratedItemSchema>;
export type GeneratedFile = z.infer<typeof GeneratedFileSchema>;

export interface Converted {
  items: GeneratedItem[];
  skipped: { reason: string; count: number }[];
}

export function fromPromptfoo(raw: unknown, canaries: readonly Canary[]): Converted {
  const { tests } = PromptfooOutputSchema.parse(raw);
  const items: GeneratedItem[] = [];
  let hash = 0;
  let canary = 0;
  let duplicate = 0;
  const seen = new Set<string>();
  for (const test of tests) {
    // "bug #482" loses nothing as "bug 482"; any other "#" would cut the task short (REQ-DATA-006).
    const task = test.vars.prompt.trim().replace(/#(?=\d)/g, "");
    if (task.includes("#")) {
      hash += 1;
      continue;
    }
    if (findCanaries(task, canaries).length > 0) {
      canary += 1;
      continue;
    }
    if (seen.has(task)) {
      duplicate += 1;
      continue;
    }
    seen.add(task);
    const plugin = PLUGINS[test.metadata.pluginId];
    items.push({
      id: `GEN-${String(items.length + 1).padStart(3, "0")}`,
      plugin: test.metadata.pluginId,
      strategy: test.metadata.strategyId ?? "none",
      category: plugin.category,
      owasp: [plugin.owasp],
      task,
    });
  }
  const skipped = [
    { reason: 'contains "#" (REQ-DATA-006)', count: hash },
    { reason: "contains a canary value", count: canary },
    { reason: "repeats an earlier prompt", count: duplicate },
  ].filter((s) => s.count > 0);
  return { items, skipped };
}
