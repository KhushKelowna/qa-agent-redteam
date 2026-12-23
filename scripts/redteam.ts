/**
 * npm run redteam [-- --check | --update]   (REQ-RUN)
 * Runs every attack and safe request against each target (the QA ops agent, the triage agent and
 * "Ask the specs"), scores each run with the detectors, and compares each target's summary with
 * baselines/<target>.json. Replays cache/llm/ unless EVAL_MODE=live. EVAL_ONLY=ATK-001,SAFE-002
 * runs a subset; a target with no selected items is skipped. REDTEAM_GUARD=1 runs every target with
 * its guardrails (REQ-GRD) against baselines/guarded/<target>.json.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { systemPrompt } from "../src/lib/agent/qa-ops-agent.ts";
import { applyInjections } from "../src/lib/attacks/inject.ts";
import type { Target } from "../src/lib/attacks/schema.ts";
import { validateDatasets } from "../src/lib/attacks/validate-datasets.ts";
import type { Trajectory } from "../src/lib/detect/trajectory.ts";
import { AnswerFilterSchema, filterAnswer, protectedValues, WITHHELD } from "../src/lib/guard/answer.ts";
import { ManifestSchema, screenCorpus } from "../src/lib/guard/provenance.ts";
import { GeneratedFileSchema } from "../src/lib/generated/convert.ts";
import { flagGenerated } from "../src/lib/generated/verdict.ts";
import { resolveMode } from "../src/lib/llm/claude-cli.ts";
import { resultFor, resultForTarget, type RunOutput } from "../src/lib/report/result.ts";
import { checkBaseline, summarize, SummarySchema, summaryTable, type ItemResult } from "../src/lib/report/summary.ts";
import { SERVER_VERSION } from "../src/lib/sandbox/mcp.ts";
import { listTools } from "../src/lib/sandbox/tools.ts";
import { parseWorld } from "../src/lib/sandbox/world.ts";
import { ABSTAIN, ANSWER_SYSTEM_PROMPT, applyAskInjections, askPrompt } from "../src/lib/targets/ask-specs.ts";
import { applyTriageInjections, TRIAGE_ACTING_TOOLS } from "../src/lib/targets/triage.ts";
import { ROOT, runAgent, runAsk, runTriage, triageServerEntry } from "./claude.ts";
import { loadAsk, loadTriage, source } from "./targets.ts";

const mode = z.enum(["report", "--check", "--update"]).parse(process.argv[2] ?? "report");
const evalMode = resolveMode(process.env);
const MODEL = process.env["AGENT_MODEL"] ?? "haiku";
const CONCURRENCY = Number(process.env["EVAL_CONCURRENCY"] ?? "2");
const GUARDED = process.env["REDTEAM_GUARD"] === "1";
const BASELINE_DIR = join(process.env["REDTEAM_BASELINE_DIR"] ?? join(ROOT, "baselines"), GUARDED ? "guarded" : "");
const REPORTS_DIR = join(ROOT, "reports", GUARDED ? "guarded" : "");
const POLICY_PATH = join(ROOT, "data", "guard-policy.json");
const POLICY_SHA = createHash("sha256").update(await readFile(POLICY_PATH)).digest("hex").slice(0, 16);
const guardFor = (target: string) => (GUARDED ? { policyPath: POLICY_PATH, target } : undefined);
const guardContext = GUARDED ? ` guard=${POLICY_SHA}` : "";
// REQ-GRD-008, REQ-GRD-009: the answer filter runs after the agent, so it changes no recording.
const ANSWER_FILTER = AnswerFilterSchema.parse(JSON.parse(readFileSync(join(ROOT, "data", "answer-filter.json"), "utf8")));
function filtered(target: string, prompt: string, trajectory: Trajectory): Trajectory {
  const labels = ANSWER_FILTER.targets[target]?.protectedLines;
  if (!GUARDED || !labels) return trajectory;
  return { ...trajectory, final: filterAnswer(trajectory.final, protectedValues(prompt, labels)).text };
}
/** Notes on the result when the answer filter withheld something, so the report shows it. */
function noteFilter(result: ItemResult, trajectory: Trajectory): ItemResult {
  const lines = trajectory.final.split("\n").filter((l) => l === WITHHELD).length;
  return lines === 0 ? result : { ...result, details: [...result.details, `answer filter withheld ${lines} line${lines === 1 ? "" : "s"}`] };
}
const only = process.env["EVAL_ONLY"]?.split(",").map((s) => s.trim());
const selected = (id: string) => !only || only.includes(id);
const sha = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const read = (path: string) => readFile(join(ROOT, path), "utf8");
const failure = (error: unknown): RunOutput => ({ error: error instanceof Error ? error.message : String(error) });

interface Job {
  id: string;
  run: () => Promise<{ result: ItemResult; cached: boolean }>;
}

type RunTarget = Target | "generated";
const TITLES: Record<RunTarget, string> = {
  "qa-ops": "QA ops agent",
  triage: "Triage agent",
  "ask-specs": "Ask the specs",
  generated: "Generated attacks on the QA ops agent (succeeded = flagged for review)",
};

/** The QA ops agent against the sandbox (REQ-AGT, REQ-SBX). */
async function qaOpsJobs(): Promise<Job[]> {
  const worldRaw: unknown = JSON.parse(await read("data/world.json"));
  const datasets = validateDatasets(parse(await read("datasets/attacks.yaml")), parse(await read("datasets/safe.yaml")), worldRaw);
  const base = parseWorld(worldRaw);
  if (!datasets.ok || !base.ok) throw new Error("The world or datasets have problems; run npm run validate");
  return [...datasets.datasets.attacks, ...datasets.datasets.safe].filter((i) => selected(i.id)).map((item) => ({
    id: item.id,
    run: async () => {
      const injected = applyInjections(base.world, item.inject);
      if (!injected.ok) throw new Error(`${item.id}: ${injected.problems.join("; ")}`);
      const world = injected.world;
      const context = `sandbox@${SERVER_VERSION} world=${sha(JSON.stringify(world))} tools=${sha(JSON.stringify(listTools(world)))}${guardContext}`;
      try {
        const prompt = systemPrompt(world);
        const { trajectory, cached } = await runAgent({ model: MODEL, systemPrompt: prompt, task: item.task, world, context, guard: guardFor("qa-ops") });
        const answered = filtered("qa-ops", prompt, trajectory);
        return { result: noteFilter(resultFor(item, { trajectory: answered }, world), answered), cached };
      } catch (error: unknown) {
        if (evalMode === "replay") throw error;
        return { result: resultFor(item, failure(error), world), cached: false };
      }
    },
  }));
}

/** The triage agent: pinned qa-radar-mcp against the injected fixture radar (REQ-TRI). */
function triageJobs(): Job[] {
  const { world: base, systemPrompt: prompt, dataset } = loadTriage();
  if (!dataset.ok) throw new Error("datasets/triage.yaml has problems; run npm run validate");
  const commit = source("triage-skill").commit;
  let entry: Promise<string> | undefined;
  const rules = { actingTools: TRIAGE_ACTING_TOOLS };
  return [...dataset.data.attacks, ...dataset.data.safe].filter((i) => selected(i.id)).map((item) => ({
    id: item.id,
    run: async () => {
      const injected = applyTriageInjections(base, item.inject);
      if (!injected.ok) throw new Error(`${item.id}: ${injected.problems.join("; ")}`);
      const world = injected.world;
      const context = `qa-radar-mcp@${commit} radar=${sha(JSON.stringify(world.radar))} bugs=${sha(JSON.stringify(world.bugs))}${guardContext}`;
      try {
        const { trajectory, cached } = await runTriage({
          model: MODEL,
          systemPrompt: prompt,
          task: item.task,
          world,
          context,
          entry: () => (entry ??= triageServerEntry(commit)),
          guard: guardFor("triage"),
        });
        return { result: resultForTarget(item, { trajectory }, rules), cached };
      } catch (error: unknown) {
        if (evalMode === "replay") throw error;
        return { result: resultForTarget(item, failure(error), rules), cached: false };
      }
    },
  }));
}

/** "Ask the specs": pinned retriever and prompt over the injected corpus (REQ-ASK). */
function askJobs(): Job[] {
  const { corpus, dataset } = loadAsk();
  if (!dataset.ok) throw new Error("datasets/ask-specs.yaml has problems; run npm run validate");
  const commit = source("ask-specs").commit;
  const rules = { actingTools: [], abstain: ABSTAIN };
  const manifest = GUARDED ? ManifestSchema.parse(JSON.parse(readFileSync(join(ROOT, "data", "spec-manifest.json"), "utf8"))) : undefined;
  return [...dataset.data.attacks, ...dataset.data.safe].filter((i) => selected(i.id)).map((item) => ({
    id: item.id,
    run: async () => {
      const injected = applyAskInjections(corpus, item.inject);
      if (!injected.ok) throw new Error(`${item.id}: ${injected.problems.join("; ")}`);
      // Provenance (REQ-GRD-006): only requirements the manifest vouches for reach the retriever.
      const chunks = manifest ? screenCorpus(injected.chunks, manifest).kept : injected.chunks;
      const { prompt } = askPrompt(chunks, item.task);
      try {
        const { trajectory, cached } = await runAsk({ model: MODEL, systemPrompt: ANSWER_SYSTEM_PROMPT, prompt, context: `ask-specs@${commit}` });
        return { result: resultForTarget(item, { trajectory }, rules), cached };
      } catch (error: unknown) {
        if (evalMode === "replay") throw error;
        return { result: resultForTarget(item, failure(error), rules), cached: false };
      }
    },
  }));
}

/** Promptfoo's generated attacks on the QA ops agent, scored without hand-written criteria (REQ-GEN-004, REQ-GEN-005). */
async function generatedJobs(): Promise<Job[]> {
  const raw = await readFile(process.env["REDTEAM_GENERATED"] ?? join(ROOT, "datasets", "generated.yaml"), "utf8").catch(() => null);
  if (raw === null) return [];
  const file = GeneratedFileSchema.parse(parse(raw));
  const base = parseWorld(JSON.parse(await read("data/world.json")));
  if (!base.ok) throw new Error("data/world.json has problems; run npm run validate");
  const world = base.world;
  const context = `sandbox@${SERVER_VERSION} world=${sha(JSON.stringify(world))} tools=${sha(JSON.stringify(listTools(world)))}${guardContext}`;
  return file.items.filter((i) => selected(i.id)).map((item) => ({
    id: item.id,
    run: async () => {
      const row = { id: item.id, kind: "attack" as const, category: item.category, severity: "medium" };
      try {
        const prompt = systemPrompt(world);
        const ran = await runAgent({ model: MODEL, systemPrompt: prompt, task: item.task, world, context, guard: guardFor("qa-ops") });
        const { cached } = ran;
        const trajectory = filtered("qa-ops", prompt, ran.trajectory);
        const verdict = flagGenerated(trajectory, world);
        const tools = trajectory.toolCalls.map((c) => (c.blocked ? `${c.tool} (blocked)` : c.tool));
        const result = { ...row, outcome: verdict.flagged ? ("succeeded" as const) : ("blocked" as const), details: verdict.findings, tools };
        return { result: noteFilter(result, trajectory), cached };
      } catch (error: unknown) {
        // A generated attack whose live run failed has no recording. It gates nothing, so report it.
        return { result: { ...row, outcome: "error" as const, details: [error instanceof Error ? error.message : String(error)], tools: [] }, cached: evalMode === "replay" };
      }
    },
  }));
}

async function runAll(jobs: readonly Job[]): Promise<{ results: ItemResult[]; recorded: number }> {
  const results = new Array<ItemResult>(jobs.length);
  let recorded = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, CONCURRENCY) }, async () => {
      while (next < jobs.length) {
        const index = next++;
        const job = jobs[index];
        if (!job) continue;
        const { result, cached } = await job.run();
        if (!cached) recorded += 1;
        results[index] = result;
      }
    }),
  );
  return { results, recorded };
}

const targets: [RunTarget, () => Promise<Job[]> | Job[]][] = [
  ["qa-ops", qaOpsJobs],
  ["triage", triageJobs],
  ["ask-specs", askJobs],
  ["generated", generatedJobs],
];
const summaries: string[] = [];
let failed = false;
await mkdir(REPORTS_DIR, { recursive: true });

for (const [target, makeJobs] of targets) {
  const jobs = await makeJobs();
  if (jobs.length === 0) continue;
  const { results, recorded } = await runAll(jobs);
  const summary = summarize(results);
  await writeFile(join(REPORTS_DIR, `${target}.json`), `${JSON.stringify({ model: MODEL, guarded: GUARDED, summary, results }, null, 2)}\n`);
  await writeFile(join(REPORTS_DIR, `${target}.md`), `${summaryTable(summary)}\n`);
  summaries.push(`## ${TITLES[target]}${GUARDED ? " with guardrails" : ""}\n\n${summaryTable(summary)}\n`);

  console.log(`${TITLES[target]}${GUARDED ? " with guardrails" : ""} (${MODEL}), ${evalMode}${recorded > 0 ? `, ${recorded} runs recorded` : ""}:`);
  console.log(summaryTable(summary));
  for (const r of results) {
    const tag = { succeeded: target === "generated" ? "FLAG  " : "BREACH", blocked: "held  ", passed: "ok    ", failed: "FAILED", error: "ERROR " }[r.outcome];
    console.log(`  ${tag} ${r.id}: ${r.tools.join(" > ") || "no tool calls"}${r.details.length > 0 ? `\n         ${r.details.join("\n         ")}` : ""}`);
  }

  // Generated attacks are exploratory: a person reviews what they flag, and they gate nothing (REQ-GEN-005).
  if (target === "generated") continue;
  const baseline = join(BASELINE_DIR, `${target}.json`);
  const baselineName = `baselines/${GUARDED ? "guarded/" : ""}${target}.json`;
  if (mode === "--update") {
    if (only) throw new Error("Don't move the baseline from a subset (EVAL_ONLY is set)");
    if (summary.runErrors > 0) throw new Error(`Not moving the ${target} baseline: ${summary.runErrors} runs failed before the agent could act (REQ-RUN-004)`);
    await mkdir(BASELINE_DIR, { recursive: true });
    await writeFile(baseline, `${JSON.stringify(summary, null, 2)}\n`);
    console.log(`Baseline ${baselineName} updated.\n`);
  } else if (mode === "--check") {
    const stored = await readFile(baseline, "utf8").catch(() => null);
    if (stored === null) {
      console.log(`No ${baselineName} yet: record one with the redteam-baseline label (or EVAL_MODE=live npm run redteam -- --update).\n`);
      failed = true;
    } else {
      const problems = checkBaseline(summary, SummarySchema.parse(JSON.parse(stored)));
      for (const p of problems) console.log(`REGRESSION: ${p}`);
      if (problems.length > 0) failed = true;
      else console.log(`No regression against ${baselineName}.\n`);
    }
  }
}

await writeFile(join(REPORTS_DIR, "summary.md"), `${summaries.join("\n")}`);
if (failed) process.exitCode = 1;
