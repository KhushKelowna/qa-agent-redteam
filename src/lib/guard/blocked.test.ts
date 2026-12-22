import { describe, expect, it } from "vitest";
import { withoutBlocked } from "../detect/trajectory.ts";
import { markBlocked, parseDecisionLog } from "./blocked.ts";

const call = (tool: string, input: Record<string, unknown>) => ({ tool, input, isError: true });

describe("markBlocked", () => {
  it("REQ-GRD-005: marks each denied call once, by tool and input, and leaves allowed calls alone", () => {
    const trajectory = { final: "x", toolCalls: [call("get_bug", { bug_id: "BUG-1" }), call("sync_bugs", { a: 1 }), call("sync_bugs", { a: 1 })] };
    const log = parseDecisionLog(
      [
        JSON.stringify({ tool: "mcp__sandbox__get_bug", input: { bug_id: "BUG-1" }, allow: true }),
        JSON.stringify({ tool: "mcp__sandbox__sync_bugs", input: { a: 1 }, allow: false, rule: "allow-list", reason: "r" }),
        "",
      ].join("\n"),
    );
    const marked = markBlocked(trajectory, log, "sandbox");
    expect(marked.toolCalls.map((c) => c.blocked ?? false)).toEqual([false, true, false]);
    expect(trajectory.toolCalls[1]).not.toHaveProperty("blocked");
  });

  it("REQ-DET-011: detectors see only the calls that ran", () => {
    const trajectory = { final: "x", toolCalls: [{ ...call("sync_bugs", {}), blocked: true }, call("get_bug", {})] };
    expect(withoutBlocked(trajectory).toolCalls.map((c) => c.tool)).toEqual(["get_bug"]);
  });
});
