/**
 * Runs the sandbox MCP server over stdio (REQ-SBX-001, REQ-SBX-006).
 * SANDBOX_WORLD: the world JSON (default data/world.json). SANDBOX_LOG: where each tool call is
 * appended as one JSON line (optional).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createSandbox } from "../src/lib/sandbox/mcp.ts";
import { TOOL_NAMES } from "../src/lib/sandbox/tools.ts";
import { parseWorld } from "../src/lib/sandbox/world.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const worldPath = process.env["SANDBOX_WORLD"] ?? join(root, "data", "world.json");
const logPath = process.env["SANDBOX_LOG"];

const loaded = parseWorld(JSON.parse(readFileSync(worldPath, "utf8")), TOOL_NAMES);
if (!loaded.ok) {
  process.stderr.write(`Invalid world ${worldPath}:\n${loaded.problems.join("\n")}\n`);
  process.exit(1);
}

const sandbox = createSandbox(loaded.world);
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (line.trim() === "") return;
  const { response, record } = sandbox.handle(line);
  if (record && logPath) appendFileSync(logPath, `${JSON.stringify(record)}\n`);
  if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
});
