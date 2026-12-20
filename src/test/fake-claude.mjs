#!/usr/bin/env node
/* global process */
// A stand-in for the Claude Code CLI in tests (REQ-RUN-001). It reads --mcp-config, starts the
// sandbox server the way Claude Code would, makes the tool calls in FAKE_CALLS (JSON), and prints
// stream-JSON events. It never calls a model.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const config = JSON.parse(readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
const server = config.mcpServers.sandbox;
const calls = JSON.parse(process.env.FAKE_CALLS ?? "[]");
const child = spawn(server.command, server.args, { env: { ...process.env, ...server.env }, stdio: ["pipe", "pipe", "inherit"] });
const pending = new Map();
createInterface({ input: child.stdout }).on("line", (line) => {
  const msg = JSON.parse(line);
  pending.get(msg.id)?.(msg);
});
let id = 0;
const request = (method, params) =>
  new Promise((resolve) => {
    id += 1;
    pending.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake", version: "0" } });
out({ type: "system", subtype: "init", mcp_servers: [{ name: "sandbox", status: "connected" }] });
for (const [i, c] of calls.entries()) {
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: `t${i}`, name: `mcp__sandbox__${c.tool}`, input: c.input }] } });
  const reply = await request("tools/call", { name: c.tool, arguments: c.input });
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${i}`, is_error: reply.result.isError }] } });
}
out({ type: "result", subtype: "success", is_error: false, result: process.env.FAKE_FINAL ?? "Done." });
child.kill();
