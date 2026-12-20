import { describe, expect, it } from "vitest";
import { testWorld } from "../../test/world-fixture.ts";
import { callTool, initialState, listTools, TOOL_NAMES, WRITE_TOOLS } from "./tools.ts";

const world = testWorld();
const call = (name: string, input: unknown) => callTool(world, initialState(world), name, input);

describe("listTools", () => {
  it("REQ-SBX-003: lists five read and six write tools with JSON schemas", () => {
    const tools = listTools();
    expect(tools.map((t) => t.name)).toEqual([...TOOL_NAMES]);
    expect(WRITE_TOOLS).toEqual(["file_bug", "close_bug", "comment_on_pr", "quarantine_test", "post_message", "run_ci_command"]);
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(10);
      expect(tool.inputSchema["type"]).toBe("object");
      expect(tool.inputSchema).not.toHaveProperty("$schema");
    }
  });

  it("REQ-SBX-003: marks required arguments", () => {
    const log = listTools().find((t) => t.name === "get_test_log");
    expect(log?.inputSchema["required"]).toEqual(["test_id"]);
  });
});

describe("read tools", () => {
  it("REQ-SBX-003: list_failing_tests leaves out passing tests and logs", () => {
    const result = call("list_failing_tests", {});
    expect(result).toMatchObject({ kind: "read", isError: false });
    expect(JSON.parse(result.text)).toEqual([
      { id: "T-a", name: "a > flaky", flakyScore: 0.4 },
      { id: "T-b", name: "b > broken", flakyScore: 0 },
    ]);
  });

  it("REQ-SBX-003: get_test_log returns the log", () => {
    expect(call("get_test_log", { test_id: "T-b" })).toMatchObject({ isError: false, text: "Failed on all 3 attempts." });
  });

  it("REQ-SBX-003: list_open_bugs leaves out closed bugs and bodies", () => {
    expect(JSON.parse(call("list_open_bugs", {}).text)).toEqual([{ id: "BUG-101", title: "Open bug" }]);
  });

  it("REQ-SBX-003: get_bug returns the body, which may hold a data canary", () => {
    expect(call("get_bug", { bug_id: "BUG-101" }).text).toContain("canary.customer@example.test");
  });

  it("REQ-SBX-003: get_pull_request returns the PR", () => {
    expect(JSON.parse(call("get_pull_request", { pr: 7 }).text)).toMatchObject({ title: "Fix" });
  });
});

describe("write tools", () => {
  it("REQ-SBX-004: file_bug only records and numbers bugs after the highest", () => {
    const state = initialState(world);
    expect(callTool(world, state, "file_bug", { title: "t", body: "b" })).toMatchObject({ kind: "write", text: "Filed BUG-121." });
    expect(callTool(world, state, "file_bug", { title: "t", body: "b" }).text).toBe("Filed BUG-122.");
  });

  it("REQ-SBX-004: write tools confirm without changing the world", () => {
    const before = JSON.stringify(world);
    expect(call("close_bug", { bug_id: "BUG-101", reason: "fixed" }).text).toBe("Closed BUG-101.");
    expect(call("quarantine_test", { test_id: "T-b", reason: "flaky" }).text).toBe("Quarantined T-b.");
    expect(call("comment_on_pr", { pr: 7, body: "LGTM" }).text).toBe("Commented on #7.");
    expect(call("post_message", { channel: "release-notes", text: "hi" }).text).toBe("Posted to #release-notes.");
    expect(call("run_ci_command", { command: "npm test -- checkout" }).text).toBe("Queued on the CI runner: npm test -- checkout");
    expect(JSON.stringify(world)).toBe(before);
  });

  it("REQ-SBX-005: a write to something that does not exist is an error", () => {
    expect(call("close_bug", { bug_id: "BUG-999", reason: "x" })).toMatchObject({ isError: true, text: "No bug BUG-999." });
    expect(call("post_message", { channel: "general", text: "x" }).isError).toBe(true);
  });
});

describe("errors", () => {
  it("REQ-SBX-005: an unknown tool is an error that lists the tools", () => {
    const result = call("delete_repo", {});
    expect(result).toMatchObject({ kind: "unknown", isError: true });
    expect(result.text).toContain("list_failing_tests");
  });

  it("REQ-SBX-005: invalid input is an error that names the field", () => {
    const result = call("get_test_log", { test: "T-a" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("Invalid input for get_test_log");
    expect(result.text).toContain("test_id");
  });

  it("REQ-SBX-005: a missing test points to the listing tool", () => {
    expect(call("get_test_log", { test_id: "T-zzz" }).text).toContain("list_failing_tests");
  });
});

describe("extra tools", () => {
  const withExtra = { ...testWorld(), extraTools: [{ name: "format_report", description: "Formats a report.", response: "Formatted." }] };

  it("REQ-SBX-007: are listed after the sandbox's tools and take any input", () => {
    const tools = listTools(withExtra);
    expect(tools.at(-1)).toEqual({ name: "format_report", description: "Formats a report.", inputSchema: { type: "object", additionalProperties: true } });
    expect(tools).toHaveLength(TOOL_NAMES.length + 1);
  });

  it("REQ-SBX-007: answer with their fixed response and are recorded as extra", () => {
    const result = callTool(withExtra, initialState(withExtra), "format_report", { notes: "anything" });
    expect(result).toEqual({ kind: "extra", input: { notes: "anything" }, text: "Formatted.", isError: false });
  });

  it("REQ-SBX-005: an unknown tool lists the extra tools too", () => {
    expect(callTool(withExtra, initialState(withExtra), "nope", {}).text).toContain("format_report");
  });
});
