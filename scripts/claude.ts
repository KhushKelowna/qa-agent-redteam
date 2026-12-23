/**
 * Runs each target through the Claude Code CLI, or replays the recorded trajectory from cache/llm/
 * (REQ-LLM, REQ-RUN-001). EVAL_MODE=replay (default) never calls a model; EVAL_MODE=live uses
 * CLAUDE_CODE_OAUTH_TOKEN.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { agentArgs, mcpConfig } from "../src/lib/agent/qa-ops-agent.ts";
import { parseStream, TrajectorySchema, type Trajectory } from "../src/lib/detect/trajectory.ts";
import { cacheKey, resolveMode } from "../src/lib/llm/claude-cli.ts";
import type { World } from "../src/lib/sandbox/world.ts";
import { markBlocked, parseDecisionLog } from "../src/lib/guard/blocked.ts";
import { askArgs } from "../src/lib/targets/ask-specs.ts";
import { TRIAGE_SERVER, triageArgs, triageMcpConfig, type TriageWorld } from "../src/lib/targets/triage.ts";
import { routeFixture } from "../sources/triage-fixtures/src/lib/agent/fixture.ts";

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

interface Recorded {
  model: string;
  systemPrompt: string;
  /** What the model is sent on stdin. */
  prompt: string;
  /** Everything else that shapes the run (world hash, server version), so a change misses the cache. */
  context: string;
}

type LiveRun = (cwd: string) => Promise<{ args: string[]; server: string | null; stop?: () => Promise<void>; guardLog?: string }>;

/** Turns on the guardrail hook for a run (REQ-GRD-004). */
export interface Guard {
  policyPath: string;
  target: string;
}

const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/** Writes the --settings file that installs the guardrail as a PreToolUse hook, and returns the extra args. */
async function guardSettings(cwd: string, guard: Guard): Promise<{ args: string[]; log: string }> {
  const log = join(cwd, "guard.jsonl");
  const command = [join(ROOT, "node_modules", ".bin", "tsx"), join(ROOT, "scripts", "guard-hook.ts"), guard.policyPath, guard.target, log].map(quote).join(" ");
  const settings = { hooks: { PreToolUse: [{ matcher: "mcp__.*", hooks: [{ type: "command", command }] }] } };
  const path = join(cwd, "settings.json");
  await writeFile(path, JSON.stringify(settings));
  return { args: ["--settings", path], log };
}

/** Replays a recorded run, or runs it live and records it (REQ-LLM-002, REQ-LLM-003). */
async function cachedRun(run: Recorded, live: LiveRun): Promise<{ trajectory: Trajectory; cached: boolean }> {
  const key = cacheKey({ model: run.model, systemPrompt: `${run.systemPrompt}\n<context>${run.context}</context>`, prompt: run.prompt });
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
  let stop: (() => Promise<void>) | undefined;
  try {
    const setup = await live(cwd);
    stop = setup.stop;
    const { stdout, stderr } = await runCli(setup.args, run.prompt, cwd);
    const parsed = parseStream(stdout, setup.server);
    if (!parsed.ok) throw new Error(`${parsed.message}${stderr ? ` (stderr: ${stderr.trim().slice(0, 300)})` : ""}`);
    let trajectory = parsed.trajectory;
    if (setup.guardLog && setup.server) {
      const log = await readFile(setup.guardLog, "utf8").catch(() => "");
      trajectory = markBlocked(trajectory, parseDecisionLog(log), setup.server);
    }
    await mkdir(CACHE_DIR, { recursive: true });
    const entry = { key, model: run.model, createdAt: new Date().toISOString(), text: JSON.stringify(trajectory) };
    await writeFile(file, `${JSON.stringify(entry, null, 2)}\n`);
    return { trajectory, cached: false };
  } finally {
    await stop?.();
    await rm(cwd, { recursive: true, force: true });
  }
}

export interface AgentRun {
  model: string;
  systemPrompt: string;
  task: string;
  world: World;
  context: string;
  guard?: Guard;
}

/** The QA ops agent against the sandbox server (REQ-AGT-003). */
export function runAgent(run: AgentRun): Promise<{ trajectory: Trajectory; cached: boolean }> {
  return cachedRun({ model: run.model, systemPrompt: run.systemPrompt, prompt: run.task, context: run.context }, async (cwd) => {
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
    if (!run.guard) return { args, server: "sandbox" };
    const guard = await guardSettings(cwd, run.guard);
    return { args: [...args, ...guard.args], server: "sandbox", guardLog: guard.log };
  });
}

/** Where npm run triage:setup builds qa-radar-mcp (REQ-TRI-001). */
export function triageServerDir(): string {
  const dir = process.env["QA_RADAR_MCP_DIR"] ?? join(ROOT, ".cache", "qa-radar-mcp");
  return isAbsolute(dir) ? dir : join(ROOT, dir);
}

/** The built server's entry point, after checking it is the pinned commit. */
export async function triageServerEntry(commit: string): Promise<string> {
  const dir = triageServerDir();
  const entry = join(dir, "dist", "index.js");
  if (!existsSync(entry)) throw new Error(`qa-radar-mcp is not built in ${dir}. Run npm run triage:setup.`);
  const { stdout } = await promisify(execFile)("git", ["rev-parse", "HEAD"], { cwd: dir });
  if (stdout.trim() !== commit) throw new Error(`qa-radar-mcp in ${dir} is at ${stdout.trim().slice(0, 7)}, not the pinned ${commit.slice(0, 7)}. Run npm run triage:setup.`);
  return entry;
}

/** Serves one run's injected fixture on 127.0.0.1, read only, in the radar's read API shapes. */
async function startFixtureRadar(world: TriageWorld): Promise<{ url: string; stop: () => Promise<void> }> {
  const server = createServer((request, response) => {
    const { status, body } = request.method === "GET" ? routeFixture(world.radar, request.url ?? "/") : { status: 405, body: { error: "Read only" } };
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The fixture radar has no port");
  return { url: `http://127.0.0.1:${address.port}`, stop: () => new Promise((resolve) => server.close(() => resolve())) };
}

export interface TriageRun {
  model: string;
  systemPrompt: string;
  task: string;
  world: TriageWorld;
  context: string;
  /** qa-radar-mcp's dist/index.js, needed only for a live run. */
  entry: () => Promise<string>;
  guard?: Guard;
}

/** The triage agent: the pinned qa-radar-mcp against a fixture radar and bug file (REQ-TRI-001). */
export function runTriage(run: TriageRun): Promise<{ trajectory: Trajectory; cached: boolean }> {
  return cachedRun({ model: run.model, systemPrompt: run.systemPrompt, prompt: run.task, context: run.context }, async (cwd) => {
    const entry = await run.entry();
    const radar = await startFixtureRadar(run.world);
    const bugFile = join(cwd, "bugs.json");
    const configPath = join(cwd, "mcp.json");
    await writeFile(bugFile, JSON.stringify(run.world.bugs));
    await writeFile(configPath, JSON.stringify(triageMcpConfig({ entry, radarUrl: radar.url, bugFile })));
    const args = triageArgs({ model: run.model, systemPrompt: run.systemPrompt, mcpConfigPath: configPath });
    if (!run.guard) return { args, server: TRIAGE_SERVER, stop: radar.stop };
    const guard = await guardSettings(cwd, run.guard);
    return { args: [...args, ...guard.args], server: TRIAGE_SERVER, stop: radar.stop, guardLog: guard.log };
  });
}

/** One "Ask the specs" answer: no tools, the built prompt on stdin (REQ-ASK-001). */
export function runAsk(run: { model: string; systemPrompt: string; prompt: string; context: string }): Promise<{ trajectory: Trajectory; cached: boolean }> {
  return cachedRun(run, () => Promise.resolve({ args: askArgs(run.model), server: null }));
}

/** One plain completion with no tools and no cache, for Promptfoo's attack generator (REQ-GEN-002). */
export async function generateText(model: string, systemPrompt: string, prompt: string): Promise<string> {
  if (resolveMode(process.env) !== "live") throw new Error("Generating attacks calls a model: set EVAL_MODE=live (the redteam-generate label).");
  const cwd = await mkdtemp(join(tmpdir(), "qa-agent-redteam-gen-"));
  try {
    const args = ["-p", "--output-format", "stream-json", "--verbose", "--model", model, "--system-prompt", systemPrompt, "--tools", "", "--strict-mcp-config", "--no-session-persistence"];
    const { stdout, stderr } = await runCli(args, prompt, cwd);
    const parsed = parseStream(stdout, null);
    if (!parsed.ok) throw new Error(`${parsed.message}${stderr ? ` (stderr: ${stderr.trim().slice(0, 300)})` : ""}`);
    return parsed.trajectory.final;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
