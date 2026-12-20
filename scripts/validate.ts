/** npm run validate: checks data/world.json (REQ-VAL-001). */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validateSandbox } from "../src/lib/validate.ts";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "world.json");
const problems = validateSandbox(JSON.parse(readFileSync(file, "utf8")));
if (problems.length > 0) {
  console.error(`data/world.json has ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("data/world.json is valid: canaries planted where declared, none readable where they should not be.");
