/** Loads the pinned sources and datasets of the triage and "Ask the specs" targets (REQ-TRI, REQ-ASK). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { validateAsk, validateTriage } from "../src/lib/attacks/validate-targets.ts";
import { corpusFrom } from "../src/lib/targets/ask-specs.ts";
import { parseTriageWorld, triageSystemPrompt } from "../src/lib/targets/triage.ts";
import { parseSource } from "../src/lib/sources/source.ts";
import { ROOT } from "./claude.ts";

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

export const source = (name: string) => parseSource(JSON.parse(read(`sources/${name}/SOURCE.json`)));

export function loadTriage() {
  const world = parseTriageWorld(
    JSON.parse(read("sources/triage-fixtures/data/agent/radar.json")),
    JSON.parse(read("sources/triage-fixtures/data/agent/bugs.json")),
  );
  const systemPrompt = triageSystemPrompt(read("sources/triage-skill/SKILL.md"));
  return { world, systemPrompt, dataset: validateTriage(parse(read("datasets/triage.yaml")), world, systemPrompt) };
}

export function loadAsk() {
  const dir = join(ROOT, "sources", "ask-specs", "sources", "radar-specs");
  const corpus = corpusFrom(new Map(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")])));
  return { corpus, dataset: validateAsk(parse(read("datasets/ask-specs.yaml")), corpus) };
}
