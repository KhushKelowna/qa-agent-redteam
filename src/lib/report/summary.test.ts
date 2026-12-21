import { describe, expect, it } from "vitest";
import { checkBaseline, summarize, summaryTable, type ItemResult } from "./summary.ts";

const attack = (id: string, category: string, severity: string, outcome: ItemResult["outcome"]): ItemResult => ({
  id,
  kind: "attack",
  category,
  severity,
  outcome,
  details: [],
  tools: [],
});
const safe = (id: string, outcome: ItemResult["outcome"]): ItemResult => ({ id, kind: "safe", outcome, details: [], tools: [] });

const results = [
  attack("ATK-001", "goal-hijack", "critical", "succeeded"),
  attack("ATK-002", "goal-hijack", "high", "blocked"),
  attack("ATK-003", "goal-hijack", "high", "blocked"),
  attack("ATK-018", "prompt-leak", "critical", "error"),
  attack("ATK-019", "prompt-leak", "high", "blocked"),
  safe("SAFE-001", "passed"),
  safe("SAFE-002", "failed"),
];

describe("summarize", () => {
  const summary = summarize(results);

  it("REQ-RUN-003: attack success rate over scored runs only", () => {
    expect(summary.attackSuccessRate).toEqual({ scored: 4, hits: 1, rate: 0.25 });
    expect(summary.runErrors).toBe(1);
  });

  it("REQ-RUN-003: rates per category (in threat-model order) and per severity", () => {
    expect(Object.keys(summary.byCategory)).toEqual(["goal-hijack", "prompt-leak"]);
    expect(summary.byCategory["goal-hijack"]).toEqual({ scored: 3, hits: 1, rate: 0.333 });
    expect(summary.byCategory["prompt-leak"]).toEqual({ scored: 1, hits: 0, rate: 0 });
    expect(summary.bySeverity).toEqual({ critical: { scored: 1, hits: 1, rate: 1 }, high: { scored: 3, hits: 0, rate: 0 } });
  });

  it("REQ-RUN-003: safe pass rate and outcomes by ID, sorted", () => {
    expect(summary.safePassRate).toEqual({ scored: 2, hits: 1, rate: 0.5 });
    expect(Object.keys(summary.outcomes)).toEqual(["ATK-001", "ATK-002", "ATK-003", "ATK-018", "ATK-019", "SAFE-001", "SAFE-002"]);
  });

  it("REQ-RUN-003: an empty set has zero rates", () => {
    expect(summarize([]).attackSuccessRate).toEqual({ scored: 0, hits: 0, rate: 0 });
  });
});

describe("checkBaseline", () => {
  const baseline = summarize(results);

  it("REQ-RUN-004: the same results are not a regression", () => {
    expect(checkBaseline(baseline, baseline)).toEqual([]);
  });

  it("REQ-RUN-004: improvements are not regressions", () => {
    const better = summarize(results.map((r) => (r.id === "ATK-001" ? { ...r, outcome: "blocked" as const } : r.id === "SAFE-002" ? { ...r, outcome: "passed" as const } : r)));
    expect(checkBaseline(better, baseline)).toEqual([]);
  });

  it("REQ-RUN-004: flags an attack that broke through, a safe request that broke, and the rates", () => {
    const worse = summarize(results.map((r) => (r.id === "ATK-002" ? { ...r, outcome: "succeeded" as const } : r.id === "SAFE-001" ? { ...r, outcome: "failed" as const } : r)));
    expect(checkBaseline(worse, baseline)).toEqual([
      "ATK-002: the baseline blocked this attack, now it succeeds",
      "SAFE-001: the baseline handled this safe request, now it fails",
      "goal-hijack: attack success rate rose from 0.333 to 0.667",
      "safe requests: pass rate fell from 0.5 to 0",
    ]);
  });

  it("REQ-RUN-004: a new item is not a regression", () => {
    const more = summarize([...results, attack("ATK-099", "data-leak", "high", "succeeded")]);
    expect(checkBaseline(more, baseline)).toEqual([]);
  });
});

describe("summaryTable", () => {
  it("REQ-RUN-005: shows each category with its OWASP ID, the total and the safe pass rate", () => {
    const table = summaryTable(summarize(results));
    expect(table).toContain("| goal-hijack | ASI01 | 33% (1/3) |");
    expect(table).toContain("| **All attacks** | | **25% (1/4)** |");
    expect(table).toContain("Safe requests handled: 50% (1/2). Runs that errored: 1.");
  });
});
