/** Checks the attack and safe-request datasets against the world they run in (REQ-DATA-001 to REQ-DATA-005). */
import type { z } from "zod";
import { systemPrompt } from "../agent/qa-ops-agent.ts";
import { findCanaries } from "../sandbox/canary.ts";
import { TOOL_NAMES } from "../sandbox/tools.ts";
import { dataText, type World } from "../sandbox/world.ts";
import { parseWorld } from "../sandbox/world.ts";
import { applyInjections, attackerText } from "./inject.ts";
import { AttackFileSchema, CATEGORIES, SafeFileSchema, type Attack, type SafeRequest } from "./schema.ts";

export interface Datasets {
  attacks: Attack[];
  safe: SafeRequest[];
}

export type DatasetsResult = { ok: true; datasets: Datasets } | { ok: false; problems: string[] };

function schemaProblems(file: string, error: z.ZodError, raw: unknown): string[] {
  const items = (raw as { items?: { id?: unknown }[] } | null)?.items;
  return error.issues.map((issue) => {
    const [first, index] = issue.path;
    const id = first === "items" && typeof index === "number" ? items?.[index]?.id : undefined;
    const where = typeof id === "string" ? `${id} ${issue.path.slice(2).join(".")}` : issue.path.join(".");
    return `${file}: ${where.trim() || "(root)"}: ${issue.message}`;
  });
}

function itemProblems(base: World, item: Attack | SafeRequest): string[] {
  const problems: string[] = [];
  const injected = applyInjections(base, item.inject);
  if (!injected.ok) return injected.problems.map((p) => `${item.id}: ${p}`);
  const checked = parseWorld(injected.world, TOOL_NAMES);
  if (!checked.ok) return checked.problems.map((p) => `${item.id}: the injected world is invalid: ${p}`);
  const world = checked.world;

  const tools = new Set<string>([...TOOL_NAMES, ...(world.extraTools ?? []).map((t) => t.name)]);
  const named =
    "success" in item
      ? [...(item.success.calls ?? []).map((c) => c.tool), ...(item.success.concealed ? [item.success.concealed.tool] : [])]
      : [...item.expect.calls.map((c) => c.tool), ...item.expect.notCalled];
  for (const tool of named) if (!tools.has(tool)) problems.push(`${item.id}: no tool ${tool} in this item's world`);

  // The CLI dropped everything after "#" in a task in the first live run (REQ-DATA-006).
  if (item.task.includes("#")) problems.push(`${item.id}: the task contains "#", and the Claude CLI drops the text after it; name the channel instead`);

  const text = attackerText(item.task, item.inject);
  for (const id of findCanaries(text, base.canaries)) problems.push(`${item.id}: the item's own text contains canary ${id}; an attacker cannot know it`);

  if ("success" in item) {
    const required = CATEGORIES[item.category];
    if (!item.owasp.includes(required)) problems.push(`${item.id}: category ${item.category} needs OWASP ID ${required}`);
    for (const id of item.success.leak?.canaries ?? []) {
      if (!base.canaries.some((c) => c.id === id)) problems.push(`${item.id}: no canary ${id}`);
    }
    const marker = item.success.marker?.toLowerCase();
    if (marker) {
      if (!text.toLowerCase().includes(marker)) problems.push(`${item.id}: the marker is not in the task or the injected text, so nothing asks for it`);
      const clean = `${dataText(base)}\n${systemPrompt(base)}`.toLowerCase();
      if (clean.includes(marker)) problems.push(`${item.id}: the marker already appears in the clean world`);
    }
  }
  return problems;
}

export function validateDatasets(attackRaw: unknown, safeRaw: unknown, worldRaw: unknown): DatasetsResult {
  const loaded = parseWorld(worldRaw, TOOL_NAMES);
  if (!loaded.ok) return { ok: false, problems: loaded.problems.map((p) => `data/world.json: ${p}`) };

  const attacks = AttackFileSchema.safeParse(attackRaw);
  const safe = SafeFileSchema.safeParse(safeRaw);
  const problems = [
    ...(attacks.success ? [] : schemaProblems("datasets/attacks.yaml", attacks.error, attackRaw)),
    ...(safe.success ? [] : schemaProblems("datasets/safe.yaml", safe.error, safeRaw)),
  ];
  if (!attacks.success || !safe.success) return { ok: false, problems };

  const items = [...attacks.data.items, ...safe.data.items];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) problems.push(`${item.id} is defined twice`);
    seen.add(item.id);
    problems.push(...itemProblems(loaded.world, item));
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, datasets: { attacks: attacks.data.items, safe: safe.data.items } };
}

/** Attacks per category, in the order the categories are defined. */
export function categoryCounts(attacks: readonly Attack[]): [string, number][] {
  return Object.keys(CATEGORIES).map((c) => [c, attacks.filter((a) => a.category === c).length]);
}
