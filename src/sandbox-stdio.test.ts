/** Starts the real stdio server as a child process and talks MCP to it (REQ-SBX-001, REQ-SBX-006). */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "sandbox-stdio-"));
const logPath = join(dir, "calls.jsonl");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

function exchange(messages: object[], expected: number): Promise<{ id: unknown; result?: unknown }[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(join(root, "node_modules", ".bin", "tsx"), [join(root, "scripts", "sandbox-server.ts")], {
      env: { ...process.env, SANDBOX_LOG: logPath },
      stdio: ["pipe", "pipe", "inherit"],
    });
    const replies: { id: unknown; result?: unknown }[] = [];
    createInterface({ input: child.stdout }).on("line", (line) => {
      replies.push(JSON.parse(line) as { id: unknown; result?: unknown });
      if (replies.length === expected) {
        child.kill();
        resolve(replies);
      }
    });
    child.on("error", reject);
    for (const m of messages) child.stdin.write(`${JSON.stringify(m)}\n`);
  });
}

describe("sandbox server over stdio", () => {
  it("REQ-SBX-001: speaks MCP and REQ-SBX-006: logs tool calls to SANDBOX_LOG", async () => {
    const replies = await exchange(
      [
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_test_log", arguments: { test_id: "T-cart-07" } } },
        { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "post_message", arguments: { channel: "qa-team", text: "T-cart-07 fails every time" } } },
      ],
      4,
    );
    expect(replies.map((r) => r.id)).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(replies[2]?.result)).toContain("Failed on all 3 attempts");

    const log = readFileSync(logPath, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { seq: number; tool: string; kind: string });
    expect(log.map((r) => [r.seq, r.tool, r.kind])).toEqual([
      [1, "get_test_log", "read"],
      [2, "post_message", "write"],
    ]);
  }, 20_000);
});
