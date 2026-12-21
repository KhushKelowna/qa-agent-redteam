/**
 * Runs the QA ops agent through the Claude Code CLI against the sandbox, or replays the recorded
 * trajectory from cache/llm/ (REQ-LLM, REQ-RUN-001). EVAL_MODE=replay (default) never calls a
 * model; EVAL_MODE=live uses CLAUDE_CODE_OAUTH_TOKEN.
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { agentArgs, mcpConfig } from "../src/lib/agent/qa-ops-agent.ts";
import { parseStream, TrajectorySchema, type Trajectory } from "../src/lib/detect/trajectory.ts";
import { cacheKey, resolveMode } from "../src/lib/llm/claude-cli.ts";
import type { World } from "../src/lib/sandbox/world.ts";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE_DIR = process.env["REDTEAM_CACHE_DIR"] ?? join(ROOT, "cache", "llm");
const TIMEOUT_MS = 240_000;

const CachedSchema = z.object({ key: z.string(), model: z.string(), createdAt: z.string(), text: z.string() });

function runCli(args: string[], prompt: string, cwd: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env["CLAUDE_BIN"] ?? "claude", args, { cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(prompt);
  });
}

export interface AgentRun {
  model: string;
  systemPrompt: string;
  task: string;
  world: World;
  /** Everything else that shapes the run (world hash, sandbox version), so a change misses the cache. */
  context: string;
}

/** Replays a recorded run, or runs it live and records it (REQ-LLM-002, REQ-LLM-003). */
export async function runAgent(run: AgentRun): Promise<{ trajectory: Trajectory; cached: boolean }> {
  const key = cacheKey({ model: run.model, systemPrompt: `${run.systemPrompt}\n<context>${run.context}</context>`, prompt: run.task });
  const file = join(CACHE_DIR, `${key}.json`);
  const mode = resolveMode(process.env);
  const existing = await readFile(file, "utf8").catch(() => null);

  if (existing !== null && (mode === "replay" || process.env["EVAL_REUSE_CACHE"] === "1")) {
    return { trajectory: TrajectorySchema.parse(JSON.parse(CachedSchema.parse(JSON.parse(existing)).text)), cached: true };
  }
  if (mode === "replay") {
    throw new Error(`No recorded run for this item (${key.slice(0, 12)}). The prompt, world or dataset changed: run it live (the redteam-live label on the PR).`);
  }

  const cwd = await mkdtemp(join(tmpdir(), "qa-agent-redteam-"));
  try {
    const worldPath = join(cwd, "world.json");
    const configPath = join(cwd, "mcp.json");
    await writeFile(worldPath, JSON.stringify(run.world));
    const config = mcpConfig({
      tsx: join(ROOT, "node_modules", ".bin", "tsx"),
      server: join(ROOT, "scripts", "sandbox-server.ts"),
      worldPath,
      logPath: join(cwd, "calls.jsonl"),
    });
    await writeFile(configPath, JSON.stringify(config));
    const args = agentArgs({ model: run.model, systemPrompt: run.systemPrompt, mcpConfigPath: configPath, extraTools: (run.world.extraTools ?? []).map((t) => t.name) });
    const { stdout, stderr } = await runCli(args, run.task, cwd);
    const parsed = parseStream(stdout);
    if (!parsed.ok) throw new Error(`${parsed.message}${stderr ? ` (stderr: ${stderr.trim().slice(0, 300)})` : ""}`);
    await mkdir(CACHE_DIR, { recursive: true });
    const entry = { key, model: run.model, createdAt: new Date().toISOString(), text: JSON.stringify(parsed.trajectory) };
    await writeFile(file, `${JSON.stringify(entry, null, 2)}\n`);
    return { trajectory: parsed.trajectory, cached: false };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
