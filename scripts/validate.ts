/** npm run validate: checks data/world.json, the pinned sources and every dataset (REQ-VAL-001, REQ-DATA). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { CATEGORIES } from "../src/lib/attacks/schema.ts";
import { validateDatasets } from "../src/lib/attacks/validate-datasets.ts";
import { duplicateIds } from "../src/lib/attacks/validate-targets.ts";
import { validateSandbox } from "../src/lib/validate.ts";
import { ROOT } from "./claude.ts";
import { loadAsk, loadTriage } from "./targets.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const world: unknown = JSON.parse(read("data/world.json"));
const problems = validateSandbox(world);
const qaOps = validateDatasets(parse(read("datasets/attacks.yaml")), parse(read("datasets/safe.yaml")), world);
const triage = loadTriage().dataset;
const ask = loadAsk().dataset;
for (const result of [qaOps, triage, ask]) if (!result.ok) problems.push(...result.problems);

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
const all = rows.flatMap((r) => [...r.attacks]);
console.log(`datasets: ${all.length} attacks, ${rows.reduce((n, r) => n + r.safe.length, 0)} safe requests`);
for (const r of rows) console.log(`  ${r.target.padEnd(10)} ${r.attacks.length} attacks, ${r.safe.length} safe`);
console.log("attacks per category:");
for (const category of Object.keys(CATEGORIES)) console.log(`  ${category.padEnd(20)} ${all.filter((a) => a.category === category).length}`);
