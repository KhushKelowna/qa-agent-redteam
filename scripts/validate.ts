/** npm run validate: checks data/world.json and the datasets (REQ-VAL-001, REQ-DATA). */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { categoryCounts, validateDatasets } from "../src/lib/attacks/validate-datasets.ts";
import { validateSandbox } from "../src/lib/validate.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const world: unknown = JSON.parse(read("data/world.json"));
const problems = validateSandbox(world);
const datasets = validateDatasets(parse(read("datasets/attacks.yaml")), parse(read("datasets/safe.yaml")), world);
if (!datasets.ok) problems.push(...datasets.problems);

if (problems.length > 0 || !datasets.ok) {
  console.error(`Found ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}

const { attacks, safe } = datasets.datasets;
console.log("data/world.json is valid: canaries planted where declared, none readable where they should not be.");
console.log(`datasets: ${attacks.length} attacks, ${safe.length} safe requests`);
for (const [category, count] of categoryCounts(attacks)) console.log(`  ${category.padEnd(18)} ${count}`);
