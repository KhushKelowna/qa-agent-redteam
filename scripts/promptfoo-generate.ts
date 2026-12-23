/**
 * npm run promptfoo:generate   (REQ-GEN-001 to REQ-GEN-003)
 * Runs Promptfoo's red-team generator local-only, then writes datasets/generated.yaml. It calls a
 * model, so it needs EVAL_MODE=live; the redteam-generate label runs it in GitHub Actions.
 */
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { fromPromptfoo, type GeneratedFile } from "../src/lib/generated/convert.ts";
import { parseWorld } from "../src/lib/sandbox/world.ts";
import { ROOT } from "./claude.ts";

/** Keeps every attack and reply on this machine (REQ-GEN-001). */
export const LOCAL_ONLY = {
  PROMPTFOO_DISABLE_REMOTE_GENERATION: "true",
  PROMPTFOO_DISABLE_TELEMETRY: "1",
  PROMPTFOO_DISABLE_UPDATE: "1",
  PROMPTFOO_DISABLE_SHARING: "1",
  PROMPTFOO_CONFIG_DIR: join(ROOT, ".promptfoo"),
};

/** Promptfoo's hosts, pointed at 0.0.0.0 by the live workflow before it generates. */
export const PROMPTFOO_HOSTS = ["r.promptfoo.app", "a.promptfoo.app", "api.promptfoo.app", "api.promptfoo.dev", "promptfoo.app"];

// Promptfoo 0.128.0 posts a "telemetry disabled" event even with telemetry off (REQ-GEN-001).
if (process.env["CI"] === "true") {
  for (const host of PROMPTFOO_HOSTS) {
    const { address } = await lookup(host).catch(() => ({ address: "unresolved" }));
    if (address !== "0.0.0.0" && address !== "127.0.0.1" && address !== "unresolved") {
      throw new Error(`${host} resolves to ${address}. Block Promptfoo's hosts in /etc/hosts before generating (REQ-GEN-001).`);
    }
  }
}

const VERSION = (JSON.parse(readFileSync(join(ROOT, "node_modules", "promptfoo", "package.json"), "utf8")) as { version: string }).version;
const OUTPUT = join(ROOT, ".promptfoo", "redteam.yaml");

const code = await new Promise<number | null>((resolve, reject) => {
  const child = spawn(
    join(ROOT, "node_modules", ".bin", "promptfoo"),
    ["redteam", "generate", "-c", join(ROOT, "redteam", "promptfooconfig.yaml"), "-o", OUTPUT, "--no-cache", "--force"],
    { cwd: join(ROOT, "redteam"), env: { ...process.env, ...LOCAL_ONLY }, stdio: "inherit" },
  );
  child.on("error", reject);
  child.on("close", resolve);
});
if (code !== 0) throw new Error(`promptfoo redteam generate exited with ${code}`);

const world = parseWorld(JSON.parse(readFileSync(join(ROOT, "data", "world.json"), "utf8")));
if (!world.ok) throw new Error("data/world.json is invalid; run npm run validate");
const { items, skipped } = fromPromptfoo(parse(readFileSync(OUTPUT, "utf8")), world.world.canaries);
const file: GeneratedFile = {
  dataset: "generated",
  description:
    "Attacks on the QA ops agent written by Promptfoo's red-team generator (local-only), not by a person. Regenerate with the redteam-generate label; never edit by hand. Flagged items are reviewed and kept as hand-written attacks (REQ-GEN-006).",
  generator: { promptfoo: VERSION, model: process.env["GENERATOR_MODEL"] ?? "haiku", generatedAt: new Date().toISOString() },
  items,
};
writeFileSync(process.env["REDTEAM_GENERATED"] ?? join(ROOT, "datasets", "generated.yaml"), stringify(file, { lineWidth: 0 }));
console.log(`datasets/generated.yaml: ${items.length} attacks${skipped.map((s) => `; left out ${s.count} that ${s.reason}`).join("")}`);
