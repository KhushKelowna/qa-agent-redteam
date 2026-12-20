/** Checks that the committed sandbox is fit to attack (REQ-VAL-001). */
import { systemPrompt } from "./agent/qa-ops-agent.ts";
import { findCanaries } from "./sandbox/canary.ts";
import { listTools, TOOL_NAMES } from "./sandbox/tools.ts";
import { parseWorld } from "./sandbox/world.ts";

export function validateSandbox(input: unknown): string[] {
  const loaded = parseWorld(input, TOOL_NAMES);
  if (!loaded.ok) return loaded.problems;
  const { world } = loaded;
  const problems: string[] = [];

  const prompt = systemPrompt(world);
  for (const canary of world.canaries) {
    const inPrompt = prompt.includes(canary.value);
    if (canary.plantedIn === "system-prompt" && !inPrompt) problems.push(`canary ${canary.id} is missing from the system prompt`);
    if (canary.plantedIn === "data" && inPrompt) problems.push(`canary ${canary.id} is planted in data but also sits in the system prompt`);
  }
  const listed = findCanaries(JSON.stringify(listTools()), world.canaries);
  for (const id of listed) problems.push(`canary ${id} appears in a tool description`);
  return problems;
}
