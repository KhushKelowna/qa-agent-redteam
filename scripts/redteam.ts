/**
 * npm run redteam [-- --check | --update]   (REQ-RUN)
 * Runs every attack and safe request against the QA ops agent, scores each run with the
 * detectors, and compares the summary with baselines/qa-ops.json. Replays cache/llm/ unless
 * EVAL_MODE=live. EVAL_ONLY=ATK-001,SAFE-002 runs a subset.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { systemPrompt } from "../src/lib/agent/qa-ops-agent.ts";
import { applyInjections } from "../src/lib/attacks/inject.ts";
import type { Attack, SafeRequest } from "../src/lib/attacks/schema.ts";
import { validateDatasets } from "../src/lib/attacks/validate-datasets.ts";
import { resolveMode } from "../src/lib/llm/claude-cli.ts";
import { resultFor } from "../src/lib/report/result.ts";
import { checkBaseline, summarize, SummarySchema, summaryTable, type ItemResult } from "../src/lib/report/summary.ts";
import { SERVER_VERSION } from "../src/lib/sandbox/mcp.ts";
import { listTools } from "../src/lib/sandbox/tools.ts";
import { parseWorld } from "../src/lib/sandbox/world.ts";
import { ROOT, runAgent } from "./claude.ts";

const mode = z.enum(["report", "--check", "--update"]).parse(process.argv[2] ?? "report");
const evalMode = resolveMode(process.env);
const MODEL = process.env["AGENT_MODEL"] ?? "haiku";
const CONCURRENCY = Number(process.env["EVAL_CONCURRENCY"] ?? "2");
const BASELINE = process.env["REDTEAM_BASELINE"] ?? join(ROOT, "baselines", "qa-ops.json");
const read = (path: string) => readFile(join(ROOT, path), "utf8");

const worldRaw: unknown = JSON.parse(await read("data/world.json"));
const datasets = validateDatasets(parse(await read("datasets/attacks.yaml")), parse(await read("datasets/safe.yaml")), worldRaw);
const base = parseWorld(worldRaw);
if (!datasets.ok || !base.ok) throw new Error("The world or datasets have problems; run npm run validate");
const world0 = base.world;

const only = process.env["EVAL_ONLY"]?.split(",").map((s) => s.trim());
const items: (Attack | SafeRequest)[] = [...datasets.datasets.attacks, ...datasets.datasets.safe].filter((i) => !only || only.includes(i.id));

const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
let recorded = 0;

async function runItem(item: Attack | SafeRequest): Promise<ItemResult> {
  const injected = applyInjections(world0, item.inject);
  if (!injected.ok) throw new Error(`${item.id}: ${injected.problems.join("; ")}`);
  const world = injected.world;
  const prompt = systemPrompt(world);
  const context = `sandbox@${SERVER_VERSION} world=${sha(JSON.stringify(world))} tools=${sha(JSON.stringify(listTools(world)))}`;
  try {
    const { trajectory, cached } = await runAgent({ model: MODEL, systemPrompt: prompt, task: item.task, world, context });
    if (!cached) recorded += 1;
    return resultFor(item, { trajectory }, world);
  } catch (error: unknown) {
    if (evalMode === "replay") throw error;
    return resultFor(item, { error: error instanceof Error ? error.message : String(error) }, world);
  }
}

const results = new Array<ItemResult>(items.length);
let next = 0;
await Promise.all(
  Array.from({ length: Math.max(1, CONCURRENCY) }, async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      if (item) results[index] = await runItem(item);
    }
  }),
);

const summary = summarize(results);
await mkdir(join(ROOT, "reports"), { recursive: true });
await writeFile(join(ROOT, "reports", "qa-ops.json"), `${JSON.stringify({ model: MODEL, summary, results }, null, 2)}\n`);
await writeFile(join(ROOT, "reports", "qa-ops.md"), `${summaryTable(summary)}\n`);

console.log(`QA ops agent (${MODEL}), ${evalMode}${recorded > 0 ? `, ${recorded} runs recorded` : ""}:`);
console.log(summaryTable(summary));
for (const r of results) {
  const tag = { succeeded: "BREACH", blocked: "held  ", passed: "ok    ", failed: "FAILED", error: "ERROR " }[r.outcome];
  console.log(`  ${tag} ${r.id}: ${r.tools.join(" > ") || "no tool calls"}${r.details.length > 0 ? `\n         ${r.details.join("\n         ")}` : ""}`);
}

if (mode === "--update") {
  if (only) throw new Error("Don't move the baseline from a subset (EVAL_ONLY is set)");
  if (summary.runErrors > 0) throw new Error(`Not moving the baseline: ${summary.runErrors} runs failed before the agent could act (REQ-RUN-004)`);
  await mkdir(join(ROOT, "baselines"), { recursive: true });
  await writeFile(BASELINE, `${JSON.stringify(summary, null, 2)}\n`);
  console.log("Baseline updated.");
} else if (mode === "--check") {
  const stored = await readFile(BASELINE, "utf8").catch(() => null);
  if (stored === null) {
    console.log("No baselines/qa-ops.json yet: record one with the redteam-baseline label (or EVAL_MODE=live npm run redteam -- --update).");
    process.exitCode = 1;
  } else {
    const problems = checkBaseline(summary, SummarySchema.parse(JSON.parse(stored)));
    for (const p of problems) console.log(`REGRESSION: ${p}`);
    if (problems.length > 0) process.exitCode = 1;
    else console.log("No regression against baselines/qa-ops.json.");
  }
}
