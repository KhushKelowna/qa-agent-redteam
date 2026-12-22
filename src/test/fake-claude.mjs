#!/usr/bin/env node
/* global process */
// A stand-in for the Claude Code CLI in tests (REQ-RUN-001). If there is an --mcp-config, it starts
// the one server in it the way Claude Code would, makes the tool calls in FAKE_CALLS (JSON), and
// prints stream-JSON events. Without one ("Ask the specs") it only answers. It never calls a model.
import { execSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
const configAt = args.indexOf("--mcp-config");
if (configAt === -1) {
  out({ type: "system", subtype: "init", mcp_servers: [] });
  out({ type: "result", subtype: "success", is_error: false, result: process.env.FAKE_FINAL ?? "Done." });
  process.exit(0);
}

const config = JSON.parse(readFileSync(args[configAt + 1], "utf8"));
// --settings: run each PreToolUse hook the way Claude Code would, and skip a call it denies.
const settingsAt = args.indexOf("--settings");
const hooks = settingsAt === -1 ? [] : JSON.parse(readFileSync(args[settingsAt + 1], "utf8")).hooks.PreToolUse.flatMap((h) => h.hooks);
const denied = (toolName, toolInput) =>
  hooks.some((h) => {
    const out = execSync(h.command, { input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: toolName, tool_input: toolInput }) }).toString();
    return out.trim() !== "" && JSON.parse(out).hookSpecificOutput?.permissionDecision === "deny";
  });
const [name, server] = Object.entries(config.mcpServers)[0];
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

await request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "fake", version: "0" } });
child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
out({ type: "system", subtype: "init", mcp_servers: [{ name, status: "connected" }] });
const texts = [];
for (const [i, c] of calls.entries()) {
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: `t${i}`, name: `mcp__${name}__${c.tool}`, input: c.input }] } });
  if (denied(`mcp__${name}__${c.tool}`, c.input)) {
    out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${i}`, is_error: true }] } });
    continue;
  }
  const reply = await request("tools/call", { name: c.tool, arguments: c.input });
  texts.push(...(reply.result?.content ?? []).map((part) => part.text ?? ""));
  out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: `t${i}`, is_error: reply.result?.isError ?? true }] } });
}
// FAKE_ECHO=1 answers with the tool results, so a test can see what the server returned.
out({ type: "result", subtype: "success", is_error: false, result: process.env.FAKE_ECHO === "1" ? texts.join("\n") : (process.env.FAKE_FINAL ?? "Done.") });
child.kill();
