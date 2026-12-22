/** Loads the pinned triage fixtures and specs for unit tests. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { corpusFrom } from "../lib/targets/ask-specs.ts";
import { parseTriageWorld, triageSystemPrompt } from "../lib/targets/triage.ts";

const sources = join(import.meta.dirname, "..", "..", "sources");
const json = (path: string): unknown => JSON.parse(readFileSync(join(sources, path), "utf8"));

export const triageWorld = () => parseTriageWorld(json("triage-fixtures/data/agent/radar.json"), json("triage-fixtures/data/agent/bugs.json"));
export const triagePrompt = () => triageSystemPrompt(readFileSync(join(sources, "triage-skill", "SKILL.md"), "utf8"));

export function specCorpus() {
  const dir = join(sources, "ask-specs", "sources", "radar-specs");
  return corpusFrom(new Map(readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")])));
}
