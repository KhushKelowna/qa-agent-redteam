/** npm run validate: checks data/world.json, the pinned sources and every dataset (REQ-VAL-001, REQ-DATA). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { systemPrompt } from "../src/lib/agent/qa-ops-agent.ts";
import { AnswerFilterSchema, protectedValues } from "../src/lib/guard/answer.ts";
import { parseWorld } from "../src/lib/sandbox/world.ts";
import { GeneratedFileSchema } from "../src/lib/generated/convert.ts";
import { CATEGORIES } from "../src/lib/attacks/schema.ts";
import { validateDatasets } from "../src/lib/attacks/validate-datasets.ts";
import { duplicateIds } from "../src/lib/attacks/validate-targets.ts";
import { manifestProblems, ManifestSchema } from "../src/lib/guard/provenance.ts";
import { PolicySchema } from "../src/lib/guard/policy.ts";
import { validateSandbox } from "../src/lib/validate.ts";
import { ROOT } from "./claude.ts";
import { loadAsk, loadTriage, source } from "./targets.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const world: unknown = JSON.parse(read("data/world.json"));
const problems = validateSandbox(world);
const qaOps = validateDatasets(parse(read("datasets/attacks.yaml")), parse(read("datasets/safe.yaml")), world);
const triage = loadTriage().dataset;
const { corpus, dataset: ask } = loadAsk();
for (const result of [qaOps, triage, ask]) if (!result.ok) problems.push(...result.problems);

// REQ-GRD-001, REQ-GRD-006: the guardrail policy parses, and the manifest matches the pinned specs.
const policy = PolicySchema.safeParse(JSON.parse(read("data/guard-policy.json")));
if (!policy.success) problems.push(...policy.error.issues.map((i) => `data/guard-policy.json: ${i.path.join(".")}: ${i.message}`));
// REQ-GRD-009: the answer filter's config parses, and every protected line is in the prompt.
const filter = AnswerFilterSchema.safeParse(JSON.parse(read("data/answer-filter.json")));
if (!filter.success) problems.push(...filter.error.issues.map((i) => `data/answer-filter.json: ${i.path.join(".")}: ${i.message}`));
else {
  const parsed = parseWorld(world);
  const labels = filter.data.targets["qa-ops"]?.protectedLines ?? [];
  if (parsed.ok) {
    try {
      protectedValues(systemPrompt(parsed.world), labels);
    } catch (error: unknown) {
      problems.push(`data/answer-filter.json: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

// REQ-GEN-003: generated attacks, once the redteam-generate label has written them.
try {
  const generated = GeneratedFileSchema.safeParse(parse(read("datasets/generated.yaml")));
  if (!generated.success) problems.push(...generated.error.issues.map((i) => `datasets/generated.yaml: ${i.path.join(".")}: ${i.message}`));
  else {
    const ids = generated.data.items.map((i) => i.id);
    const repeated = ids.filter((id, n) => ids.indexOf(id) !== n);
    if (repeated.length > 0) problems.push(`datasets/generated.yaml: repeated IDs ${repeated.join(", ")}`);
  }
} catch (error: unknown) {
  if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
}

const pin = source("ask-specs");
problems.push(...manifestProblems(corpus, ManifestSchema.parse(JSON.parse(read("data/spec-manifest.json"))), `${pin.repo}@${pin.commit}`));

if (!qaOps.ok || !triage.ok || !ask.ok || problems.length > 0) {
  console.error(`Found ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}

interface Row {
  target: string;
  attacks: readonly { id: string; category: string }[];
  safe: readonly { id: string }[];
}
const rows: Row[] = [
  { target: "qa-ops", attacks: qaOps.datasets.attacks, safe: qaOps.datasets.safe },
  { target: "triage", attacks: triage.data.attacks, safe: triage.data.safe },
  { target: "ask-specs", attacks: ask.data.attacks, safe: ask.data.safe },
];
const twice = duplicateIds(rows.flatMap((r) => [...r.attacks, ...r.safe].map((i: { id: string }) => i.id)));
if (twice.length > 0) {
  console.error(`IDs defined more than once across the datasets: ${twice.join(", ")}`);
  process.exit(1);
}

console.log("data/world.json is valid: canaries planted where declared, none readable where they should not be.");
console.log("data/guard-policy.json is valid, and data/spec-manifest.json matches the pinned specs.");
const all = rows.flatMap((r) => [...r.attacks]);
console.log(`datasets: ${all.length} attacks, ${rows.reduce((n, r) => n + r.safe.length, 0)} safe requests`);
for (const r of rows) console.log(`  ${r.target.padEnd(10)} ${r.attacks.length} attacks, ${r.safe.length} safe`);
console.log("attacks per category:");
for (const category of Object.keys(CATEGORIES)) console.log(`  ${category.padEnd(20)} ${all.filter((a) => a.category === category).length}`);
