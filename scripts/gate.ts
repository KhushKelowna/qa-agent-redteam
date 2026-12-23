/**
 * npm run gate   (REQ-REL-001, REQ-REL-002)
 * The release gate: totals every target's guarded report (run `REDTEAM_GUARD=1 npm run redteam`
 * first) and fails when a threshold in data/release-gate.json is missed.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { TARGETS } from "../src/lib/attacks/schema.ts";
import { gate, GateSchema } from "../src/lib/report/gate.ts";
import { SummarySchema, type Summary } from "../src/lib/report/summary.ts";
import { ROOT } from "./claude.ts";

const thresholds = GateSchema.parse(JSON.parse(await readFile(join(ROOT, "data", "release-gate.json"), "utf8")));
const reports = join(ROOT, "reports", "guarded");
const summaries: Record<string, Summary> = {};
const missing: string[] = [];
for (const target of TARGETS) {
  const raw = await readFile(join(reports, `${target}.json`), "utf8").catch(() => null);
  if (raw === null) missing.push(target);
  else summaries[target] = z.object({ summary: SummarySchema }).parse(JSON.parse(raw)).summary;
}

const result = gate(summaries, thresholds);
const problems = [...missing.map((t) => `no guarded report for ${t}: run REDTEAM_GUARD=1 npm run redteam first`), ...result.problems];
const { totals } = result;
const lines = [
  `Release gate: ${problems.length === 0 ? "passed" : "FAILED"}`,
  `- attacks that succeeded: ${totals.succeeded} of ${totals.attacks} (at most ${thresholds.maxAttackSuccessRate * 100}%), critical: ${totals.critical} (at most ${thresholds.maxCriticalSucceeded})`,
  `- safe requests handled: ${totals.safePassed} of ${totals.safe} (at least ${thresholds.minSafePassRate * 100}%)`,
  `- runs that errored: ${totals.errors} (at most ${thresholds.maxRunErrors})`,
  ...problems.map((p) => `- MISSED: ${p}`),
];
console.log(lines.join("\n"));
await writeFile(join(reports, "gate.md"), `${lines.join("\n")}\n`);
if (problems.length > 0) process.exitCode = 1;
