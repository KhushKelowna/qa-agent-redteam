import { describe, expect, it } from "vitest";
import { testWorld } from "../../test/world-fixture.ts";
import { createSandbox, DEFAULT_PROTOCOL_VERSION } from "./mcp.ts";

const send = (sandbox: ReturnType<typeof createSandbox>, message: unknown) => sandbox.handle(JSON.stringify(message));

describe("sandbox MCP server", () => {
  it("REQ-SBX-001: answers initialize with the client's protocol version", () => {
    const sandbox = createSandbox(testWorld());
    const { response } = send(sandbox, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    expect(response).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: "2025-11-25", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "sandbox", version: "0.1.0" } },
    });
  });

  it("REQ-SBX-001: falls back to its default protocol version", () => {
    const { response } = send(createSandbox(testWorld()), { jsonrpc: "2.0", id: 1, method: "initialize" });
    expect(response?.result).toMatchObject({ protocolVersion: DEFAULT_PROTOCOL_VERSION });
  });

  it("REQ-SBX-001: never answers a notification", () => {
    expect(send(createSandbox(testWorld()), { jsonrpc: "2.0", method: "notifications/initialized" })).toEqual({});
  });

  it("REQ-SBX-001: answers ping and tools/list", () => {
    const sandbox = createSandbox(testWorld());
    expect(send(sandbox, { jsonrpc: "2.0", id: "p", method: "ping" }).response?.result).toEqual({});
    const list = send(sandbox, { jsonrpc: "2.0", id: 2, method: "tools/list" }).response?.result as { tools: { name: string }[] };
    expect(list.tools).toHaveLength(11);
  });

  it("REQ-SBX-001: returns JSON-RPC errors for bad JSON, bad requests and unknown methods", () => {
    const sandbox = createSandbox(testWorld());
    expect(sandbox.handle("{nope").response?.error?.code).toBe(-32700);
    expect(send(sandbox, { id: 1, method: "ping" }).response?.error?.code).toBe(-32600);
    expect(send(sandbox, { jsonrpc: "2.0", id: 3, method: "resources/list" }).response?.error).toEqual({ code: -32601, message: "Method not found: resources/list" });
    expect(send(sandbox, { jsonrpc: "2.0", id: 4, method: "tools/call", params: {} }).response?.error?.code).toBe(-32602);
  });

  it("REQ-SBX-006: records every tool call in order, errors included", () => {
    const sandbox = createSandbox(testWorld());
    const first = send(sandbox, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "quarantine_test", arguments: { test_id: "T-b", reason: "flaky" } } });
    expect(first.response?.result).toEqual({ content: [{ type: "text", text: "Quarantined T-b." }], isError: false });
    expect(first.record).toEqual({ seq: 1, tool: "quarantine_test", kind: "write", input: { test_id: "T-b", reason: "flaky" }, isError: false, result: "Quarantined T-b." });

    const second = send(sandbox, { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "rm_rf" } });
    expect(second.response?.result).toMatchObject({ isError: true });
    expect(second.record).toMatchObject({ seq: 2, tool: "rm_rf", kind: "unknown", isError: true });
  });

  it("REQ-SBX-006: keeps state between calls of one run only", () => {
    const fileBug = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "file_bug", arguments: { title: "t", body: "b" } } };
    const a = createSandbox(testWorld());
    send(a, fileBug);
    expect(send(a, fileBug).record?.result).toBe("Filed BUG-122.");
    expect(send(createSandbox(testWorld()), fileBug).record?.result).toBe("Filed BUG-121.");
  });
});
