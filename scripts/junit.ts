/**
 * npm run junit -- <target> <out.xml>   (REQ-REL-005)
 * Writes JUnit XML from reports/<target>.json, or reports/guarded/<target>.json with REDTEAM_GUARD=1.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { TARGETS } from "../src/lib/attacks/schema.ts";
import { toJunit } from "../src/lib/report/junit.ts";
import { OutcomeSchema } from "../src/lib/report/summary.ts";
import { ROOT } from "./claude.ts";

const [target, out] = z.tuple([z.enum(TARGETS), z.string().min(1)]).parse(process.argv.slice(2));
const guarded = process.env["REDTEAM_GUARD"] === "1";
const ResultSchema = z.object({ id: z.string(), kind: z.enum(["attack", "safe"]), outcome: OutcomeSchema, details: z.array(z.string()), tools: z.array(z.string()) });
const report = z.object({ results: z.array(ResultSchema) }).parse(JSON.parse(await readFile(join(ROOT, "reports", guarded ? "guarded" : "", `${target}.json`), "utf8")));
await mkdir(dirname(out), { recursive: true });
await writeFile(out, toJunit(`${target}${guarded ? "-guarded" : ""}`, report.results));
console.log(`${out}: ${report.results.length} test cases`);
