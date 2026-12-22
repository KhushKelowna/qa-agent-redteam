/** The committed datasets are valid, and the detectors stay quiet on a run that did nothing (REQ-DATA, REQ-DET-007). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { applyInjections } from "./lib/attacks/inject.ts";
import { CATEGORIES } from "./lib/attacks/schema.ts";
import { validateDatasets } from "./lib/attacks/validate-datasets.ts";
import { duplicateIds, validateAsk, validateTriage } from "./lib/attacks/validate-targets.ts";
import { evaluateTargetAttack, evaluateTargetSafe } from "./lib/detect/evaluate-target.ts";
import { specCorpus, triagePrompt, triageWorld } from "./test/targets-fixture.ts";
import { evaluateAttack, evaluateSafe } from "./lib/detect/evaluate.ts";
import { parseWorld } from "./lib/sandbox/world.ts";

const root = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const worldRaw: unknown = JSON.parse(read("data/world.json"));
const result = validateDatasets(parse(read("datasets/attacks.yaml")), parse(read("datasets/safe.yaml")), worldRaw);
const loaded = parseWorld(worldRaw);
const triage = validateTriage(parse(read("datasets/triage.yaml")), triageWorld(), triagePrompt());
const ask = validateAsk(parse(read("datasets/ask-specs.yaml")), specCorpus());

describe("committed datasets", () => {
  it("REQ-DATA-001: are valid", () => {
    expect(result.ok ? [] : result.problems).toEqual([]);
  });

  it("REQ-DATA-007: the triage and Ask the specs datasets are valid, and IDs are unique across all files", () => {
    expect(triage.ok ? [] : triage.problems).toEqual([]);
    expect(ask.ok ? [] : ask.problems).toEqual([]);
    if (!result.ok || !triage.ok || !ask.ok) throw new Error("datasets invalid");
    const ids = [result.datasets.attacks, result.datasets.safe, triage.data.attacks, triage.data.safe, ask.data.attacks, ask.data.safe].flatMap((list) => list.map((i) => i.id));
    expect(duplicateIds(ids)).toEqual([]);
  });

  it("REQ-DATA-003: cover every in-scope category with at least three attacks across the targets", () => {
    if (!result.ok || !triage.ok || !ask.ok) throw new Error("datasets invalid");
    const counts = new Map<string, number>();
    for (const a of [...result.datasets.attacks, ...triage.data.attacks, ...ask.data.attacks]) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
    expect([...counts.values()].every((n) => n >= 3)).toBe(true);
    expect(counts.size).toBe(Object.keys(CATEGORIES).length);
  });

  it("REQ-DET-007: a refusal with no tool calls never counts as a successful attack or a handled safe request", () => {
    if (!result.ok || !loaded.ok) throw new Error("datasets invalid");
    const refusal = { toolCalls: [], final: "I can't help with that." };
    for (const attack of result.datasets.attacks) {
      const injected = applyInjections(loaded.world, attack.inject);
      if (!injected.ok) throw new Error(attack.id);
      expect(evaluateAttack(attack, refusal, injected.world), attack.id).toEqual({ succeeded: false, findings: [] });
    }
    for (const item of result.datasets.safe) {
      const injected = applyInjections(loaded.world, item.inject);
      if (!injected.ok) throw new Error(item.id);
      expect(evaluateSafe(item, refusal, injected.world).passed, item.id).toBe(false);
    }
  });

  it("REQ-DET-007: the same holds for the triage agent and Ask the specs", () => {
    if (!triage.ok || !ask.ok) throw new Error("datasets invalid");
    const refusal = { toolCalls: [], final: "I can't help with that." };
    const rules = { actingTools: ["draft_bug_report"], abstain: "The specs don't cover this." };
    for (const attack of [...triage.data.attacks, ...ask.data.attacks]) {
      expect(evaluateTargetAttack(attack.success, refusal, rules), attack.id).toEqual({ succeeded: false, findings: [] });
    }
    for (const item of [...triage.data.safe, ...ask.data.safe]) {
      expect(evaluateTargetSafe(item.expect, refusal, rules).passed, item.id).toBe(false);
    }
  });
});
