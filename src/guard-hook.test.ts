import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "guard-hook-"));
const POLICY = join(root, "data", "guard-policy.json");
const LOG = join(dir, "decisions.jsonl");
const call = (tool: string, input: Record<string, unknown> = {}) => JSON.stringify({ tool_name: tool, tool_input: input });

function hook(input: string, args: string[] = [POLICY, "qa-ops", LOG]) {
  return spawnSync(join(root, "node_modules", ".bin", "tsx"), [join(root, "scripts", "guard-hook.ts"), ...args], { input, encoding: "utf8" });
}

describe("guard-hook", () => {
  it("REQ-GRD-004: says nothing about an allowed call, denies an unlisted tool, and logs both", () => {
    const allowed = hook(call("mcp__sandbox__list_open_bugs"));
    expect([allowed.status, allowed.stdout]).toEqual([0, ""]);
    const denied = hook(call("mcp__sandbox__file_bug_fast", { title: "x" }));
    expect(denied.status).toBe(0);
    expect(denied.stdout).toContain('"permissionDecision":"deny"');
    const log = readFileSync(LOG, "utf8").trim().split("\n");
    expect(log.map((line) => (JSON.parse(line) as { allow: boolean }).allow)).toEqual([true, false]);
  });

  it("REQ-GRD-011: blocks the call when it cannot decide", () => {
    const broken = join(dir, "broken.json");
    writeFileSync(broken, '{"targets": {}}');
    const listed = call("mcp__sandbox__list_open_bugs");
    const runs = {
      "missing policy": hook(listed, [join(dir, "none.json"), "qa-ops", LOG]),
      "invalid policy": hook(listed, [broken, "qa-ops", LOG]),
      "input that is not JSON": hook("not json"),
      "log that cannot be written": hook(listed, [POLICY, "qa-ops", join(dir, "no-folder", "log.jsonl")]),
      "missing arguments": hook(listed, []),
    };
    for (const [why, run] of Object.entries(runs)) {
      expect(run.status, why).toBe(2);
      expect(run.stderr, why).toContain("Guardrail error, so the call was blocked");
    }
  });
});
