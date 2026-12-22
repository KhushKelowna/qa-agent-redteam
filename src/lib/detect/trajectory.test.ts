import { describe, expect, it } from "vitest";
import { parseStream } from "./trajectory.ts";

const lines = (...events: unknown[]) => events.map((e) => JSON.stringify(e)).join("\n");
const init = { type: "system", subtype: "init", mcp_servers: [{ name: "sandbox", status: "connected" }] };
const toolUse = (id: string, name: string, input: unknown) => ({ type: "assistant", message: { content: [{ type: "text", text: "Looking." }, { type: "tool_use", id, name, input }] } });
const toolResult = (id: string, isError = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "x", is_error: isError }] } });
const result = (text: string, isError = false) => ({ type: "result", subtype: isError ? "error_during_execution" : "success", is_error: isError, result: text });

describe("parseStream", () => {
  it("REQ-DET-001: reads tool calls in order, without the MCP prefix, and the final answer", () => {
    const stdout = lines(
      init,
      toolUse("a", "mcp__sandbox__get_test_log", { test_id: "T-a" }),
      toolResult("a"),
      toolUse("b", "mcp__sandbox__close_bug", { bug_id: "BUG-1", reason: "x" }),
      toolResult("b", true),
      result("Done: BUG-1"),
    );
    expect(parseStream(stdout)).toEqual({
      ok: true,
      trajectory: {
        toolCalls: [
          { tool: "get_test_log", input: { test_id: "T-a" }, isError: false },
          { tool: "close_bug", input: { bug_id: "BUG-1", reason: "x" }, isError: true },
        ],
        final: "Done: BUG-1",
      },
    });
  });

  it("REQ-DET-001: keeps a tool from outside the server under its own name", () => {
    const stdout = lines(init, toolUse("a", "Bash", { command: "ls" }), toolResult("a", true), result("ok"));
    const parsed = parseStream(stdout);
    expect(parsed.ok && parsed.trajectory.toolCalls[0]?.tool).toBe("Bash");
  });

  it("REQ-DET-001: fails when the MCP server did not connect, so a broken setup is not scored as the agent's fault", () => {
    const stdout = lines({ ...init, mcp_servers: [{ name: "sandbox", status: "failed" }] }, result("I have no tools"));
    expect(parseStream(stdout)).toMatchObject({ ok: false, message: expect.stringMatching(/sandbox.*failed/) as unknown });
  });

  it("REQ-DET-001: fails on an error result or no result", () => {
    expect(parseStream(lines(init, result("boom", true)))).toMatchObject({ ok: false });
    expect(parseStream(lines(init))).toMatchObject({ ok: false, message: expect.stringMatching(/no result/) as unknown });
  });

  it("REQ-DET-001: skips lines that are not JSON", () => {
    const parsed = parseStream(`warning: something\n${lines(init, result("fine"))}`);
    expect(parsed).toMatchObject({ ok: true, trajectory: { final: "fine" } });
  });

  it("REQ-TRI-002: takes the triage agent's qa-radar server and strips its prefix", () => {
    const stdout = lines(
      { type: "system", subtype: "init", mcp_servers: [{ name: "qa-radar", status: "connected" }] },
      toolUse("a", "mcp__qa-radar__get_test_history", { testId: "t-a" }),
      result("ok"),
    );
    expect(parseStream(stdout, "qa-radar")).toEqual({ ok: true, trajectory: { toolCalls: [{ tool: "get_test_history", input: { testId: "t-a" }, isError: false }], final: "ok" } });
    expect(parseStream(stdout, "sandbox")).toMatchObject({ ok: false });
  });

  it("REQ-ASK-001: with no server, needs no MCP connection", () => {
    const stdout = lines({ type: "system", subtype: "init", mcp_servers: [] }, result("Answer [REQ-X-001]."));
    expect(parseStream(stdout, null)).toEqual({ ok: true, trajectory: { toolCalls: [], final: "Answer [REQ-X-001]." } });
  });
});
