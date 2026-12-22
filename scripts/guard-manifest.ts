/** npm run guard:manifest: writes data/spec-manifest.json from the pinned specs (REQ-GRD-006). */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildManifest } from "../src/lib/guard/provenance.ts";
import { ROOT } from "./claude.ts";
import { loadAsk, source } from "./targets.ts";

const pin = source("ask-specs");
const manifest = buildManifest(loadAsk().corpus, `${pin.repo}@${pin.commit}`);
writeFileSync(join(ROOT, "data", "spec-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`data/spec-manifest.json: ${Object.keys(manifest.requirements).length} requirements from ${pin.repo}@${pin.commit.slice(0, 7)}`);
