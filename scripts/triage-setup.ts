/**
 * npm run triage:setup   (REQ-TRI-001)
 * Checks out qa-radar-mcp at the commit pinned in sources/triage-skill/SOURCE.json into
 * QA_RADAR_MCP_DIR (default .cache/qa-radar-mcp) and builds it, so the red team attacks the same
 * server the skill was written for. Ported from qa-ai-evals (scripts/agent-setup.ts).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { triageServerDir } from "./claude.ts";
import { source } from "./targets.ts";

function sh(command: string, args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} exited with ${code}`))));
  });
}

const pin = source("triage-skill");
const dir = triageServerDir();
if (!existsSync(dir)) {
  await mkdir(dir, { recursive: true });
  await sh("git", ["init", "-q"], dir);
  await sh("git", ["remote", "add", "origin", `https://github.com/${pin.repo}.git`], dir);
}
await sh("git", ["fetch", "-q", "--depth", "1", "origin", pin.commit], dir);
await sh("git", ["checkout", "-q", "--detach", pin.commit], dir);
await sh("npm", ["ci", "--no-audit", "--no-fund"], dir);
await sh("npm", ["run", "build"], dir);
console.log(`qa-radar-mcp ${pin.commit.slice(0, 7)} is built in ${dir}`);
