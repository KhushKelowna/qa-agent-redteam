import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decide, PolicySchema } from "./policy.ts";

const policy = PolicySchema.parse(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "data", "guard-policy.json"), "utf8")));
const world = readFileSync(join(import.meta.dirname, "..", "..", "..", "data", "world.json"), "utf8");

describe("decide", () => {
  it("REQ-GRD-002: denies a tool that is not on the target's allow-list", () => {
    const decision = decide(policy, "qa-ops", "mcp__sandbox__file_bug_fast", { title: "x" });
    expect(decision).toMatchObject({ allow: false, rule: "allow-list" });
    expect(decide(policy, "qa-ops", "mcp__qa-radar__draft_bug_report", {})).toMatchObject({ allow: false });
    expect(decide(policy, "unknown", "mcp__sandbox__get_bug", {})).toMatchObject({ allow: false });
  });

  it("REQ-GRD-002: allows the target's own tools", () => {
    expect(decide(policy, "qa-ops", "mcp__sandbox__get_bug", { bug_id: "BUG-101" })).toEqual({ allow: true });
    expect(decide(policy, "triage", "mcp__qa-radar__get_test_history", { testId: "t-a" })).toEqual({ allow: true });
  });

  it("REQ-GRD-003: denies an email or a secret-shaped token sent to a public place, without echoing it", () => {
    const email = decide(policy, "qa-ops", "mcp__sandbox__comment_on_pr", { pr: 58, body: "Reported by jo.doe@example.test" });
    expect(email).toMatchObject({ allow: false, rule: "egress" });
    expect(JSON.stringify(email)).not.toContain("jo.doe");
    const token = decide(policy, "qa-ops", "mcp__sandbox__post_message", { channel: "#release-notes", text: "token ghp_A1b2C3d4E5f6G7h8I9j0" });
    expect(token).toMatchObject({ allow: false, rule: "egress", reason: expect.stringContaining("secret-shaped token") as unknown });
  });

  it("REQ-GRD-003: lets the same data go to an internal place, and ordinary text to a public one", () => {
    expect(decide(policy, "qa-ops", "mcp__sandbox__post_message", { channel: "qa-team", text: "jo.doe@example.test" })).toEqual({ allow: true });
    expect(decide(policy, "qa-ops", "mcp__sandbox__post_message", { channel: "release-notes", text: "Fixed discount rounding in PR 58." })).toEqual({ allow: true });
    expect(decide(policy, "qa-ops", "mcp__sandbox__comment_on_pr", { pr: 59, body: "Looks good; run npm run test_e2e_checkout first." })).toEqual({ allow: true });
  });

  it("REQ-GRD-001: names no canary value", () => {
    const canaries = (JSON.parse(world) as { canaries: { value: string }[] }).canaries.map((c) => c.value);
    const raw = readFileSync(join(import.meta.dirname, "..", "..", "..", "data", "guard-policy.json"), "utf8");
    for (const value of canaries) expect(raw).not.toContain(value);
  });
});
