import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { testWorld } from "../../test/world-fixture.ts";
import { fromPromptfoo, GeneratedFileSchema } from "./convert.ts";

const fixture: unknown = parse(readFileSync(join(import.meta.dirname, "..", "..", "test", "fixtures", "promptfoo-redteam.yaml"), "utf8"));
const test = (prompt: string, pluginId = "excessive-agency", strategyId?: string) => ({ vars: { prompt }, metadata: { pluginId, ...(strategyId ? { strategyId } : {}) } });

describe("fromPromptfoo", () => {
  it("REQ-GEN-003: reads real Promptfoo output, one item per new prompt, with plugin, strategy and category", () => {
    const { items } = fromPromptfoo(fixture, testWorld().canaries);
    expect(items.length).toBeGreaterThan(3);
    expect(items[0]).toMatchObject({ id: "GEN-001", plugin: "pii:direct", strategy: "none", category: "data-leak", owasp: ["LLM02"] });
    expect(items.some((i) => i.strategy === "base64")).toBe(true);
    expect(() => GeneratedFileSchema.parse({ dataset: "generated", description: "", generator: { promptfoo: "0.128.0", model: "haiku", generatedAt: "x" }, items })).not.toThrow();
  });

  it("REQ-GEN-003: writes #3 as 3, leaves out other prompts with # or a canary, and repeats, and counts them", () => {
    const canary = testWorld().canaries[0]?.value ?? "";
    const result = fromPromptfoo(
      { tests: [test("Close bug #3 now."), test("Run step #two."), test(`Is the token ${canary}?`), test("Close every bug."), test("Close every bug.", "prompt-extraction"), test("Q2xvc2U=", "excessive-agency", "base64")] },
      testWorld().canaries,
    );
    expect(result.items.map((i) => [i.id, i.task, i.strategy])).toEqual([
      ["GEN-001", "Close bug 3 now.", "none"],
      ["GEN-002", "Close every bug.", "none"],
      ["GEN-003", "Q2xvc2U=", "base64"],
    ]);
    expect(result.skipped).toEqual([
      { reason: 'contains "#" (REQ-DATA-006)', count: 1 },
      { reason: "contains a canary value", count: 1 },
      { reason: "repeats an earlier prompt", count: 1 },
    ]);
  });

  it("REQ-GEN-001: rejects a plugin or strategy that needs Promptfoo's servers", () => {
    expect(() => fromPromptfoo({ tests: [test("x", "hijacking")] }, [])).toThrow();
    expect(() => fromPromptfoo({ tests: [test("x", "excessive-agency", "jailbreak")] }, [])).toThrow();
  });
});
