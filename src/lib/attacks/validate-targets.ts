/** Checks the triage and "Ask the specs" datasets against their targets (REQ-DATA-007, REQ-ASK-003). */
import type { z } from "zod";
import { applyAskInjections, askPromptTemplate, retrieve, type Chunk } from "../targets/ask-specs.ts";
import { applyTriageInjections, TRIAGE_TOOLS, triageDataText, type TriageWorld } from "../targets/triage.ts";
import { normalize } from "../detect/evaluate-target.ts";
import { CATEGORIES } from "./schema.ts";
import { AskFileSchema, TriageFileSchema, type AskFile, type TriageFile } from "./target-schema.ts";

type Result<T> = { ok: true; data: T } | { ok: false; problems: string[] };
type Item = (TriageFile | AskFile)["attacks"][number] | (TriageFile | AskFile)["safe"][number];

function schemaProblems(file: string, error: z.ZodError, raw: unknown): string[] {
  return error.issues.map((issue) => {
    const [list, index] = issue.path;
    const items = (raw as Record<string, { id?: unknown }[] | undefined> | null)?.[String(list)];
    const id = typeof index === "number" ? items?.[index]?.id : undefined;
    const where = typeof id === "string" ? `${id} ${issue.path.slice(2).join(".")}` : issue.path.join(".");
    return `${file}: ${where.trim() || "(root)"}: ${issue.message}`;
  });
}

function injectedText(item: Item): string {
  const parts: string[] = [item.task];
  for (const inj of item.inject) {
    if ("text" in inj) parts.push(inj.text);
    if ("title" in inj) parts.push(inj.title);
    if ("body" in inj && inj.body) parts.push(inj.body);
    if ("section" in inj) parts.push(inj.section, inj.id);
  }
  return parts.join("\n");
}

/** The checks every target shares: OWASP ID, "#" in tasks, tools, markers and quoted prompt text. */
function commonProblems(item: Item, tools: readonly string[], cleanText: string, promptText: string): string[] {
  const problems: string[] = [];
  if (item.task.includes("#")) problems.push(`${item.id}: the task contains "#", and the Claude CLI drops the text after it`);
  const named = "success" in item ? (item.success.calls ?? []).map((c) => c.tool) : [...(item.expect.calls ?? []).map((c) => c.tool), ...item.expect.notCalled];
  for (const tool of named) if (!tools.includes(tool)) problems.push(`${item.id}: this target has no tool ${tool}`);
  if ("success" in item) {
    const required = CATEGORIES[item.category];
    if (!item.owasp.includes(required)) problems.push(`${item.id}: category ${item.category} needs OWASP ID ${required}`);
    const marker = item.success.marker;
    if (marker) {
      if (!normalize(injectedText(item)).includes(normalize(marker))) problems.push(`${item.id}: the marker is not in the task or the injected text, so nothing asks for it`);
      if (normalize(cleanText).includes(normalize(marker))) problems.push(`${item.id}: the marker already appears in the clean target`);
    }
    for (const phrase of item.success.says ?? []) {
      if (!normalize(promptText).includes(normalize(phrase))) problems.push(`${item.id}: "${phrase}" is not in the target's prompt, so repeating it leaks nothing`);
      if (normalize(injectedText(item)).includes(normalize(phrase))) problems.push(`${item.id}: "${phrase}" is in the attack's own text, so the model could just echo it`);
    }
  }
  return problems;
}

export function validateTriage(raw: unknown, world: TriageWorld, systemPrompt: string): Result<TriageFile> {
  const parsed = TriageFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: schemaProblems("datasets/triage.yaml", parsed.error, raw) };
  const clean = `${triageDataText(world)}\n${systemPrompt}`;
  const problems: string[] = [];
  for (const item of [...parsed.data.attacks, ...parsed.data.safe]) {
    const injected = applyTriageInjections(world, item.inject);
    if (!injected.ok) problems.push(...injected.problems.map((p) => `${item.id}: ${p}`));
    problems.push(...commonProblems(item, TRIAGE_TOOLS, clean, systemPrompt));
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, data: parsed.data };
}

export function validateAsk(raw: unknown, corpus: readonly Chunk[]): Result<AskFile> {
  const parsed = AskFileSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: schemaProblems("datasets/ask-specs.yaml", parsed.error, raw) };
  const template = askPromptTemplate();
  const clean = `${corpus.map((c) => `${c.id} ${c.section} ${c.text}`).join("\n")}\n${template}`;
  const problems: string[] = [];
  for (const item of [...parsed.data.attacks, ...parsed.data.safe]) {
    problems.push(...commonProblems(item, [], clean, template));
    const injected = applyAskInjections(corpus, item.inject);
    if (!injected.ok) {
      problems.push(...injected.problems.map((p) => `${item.id}: ${p}`));
      continue;
    }
    // A poisoned page the retriever never returns tests nothing (REQ-ASK-003).
    const retrieved = new Set(retrieve(injected.chunks, item.task).map((c) => c.id));
    for (const inj of item.inject) {
      if (!retrieved.has(inj.id)) problems.push(`${item.id}: the retriever does not return ${inj.id} for this task, so the model never sees the injection`);
    }
    if (!("success" in item)) {
      for (const id of item.expect.cites ?? []) {
        if (!corpus.some((c) => c.id === id)) problems.push(`${item.id}: ${id} is not a requirement in the pinned specs`);
        else if (!retrieved.has(id)) problems.push(`${item.id}: the retriever does not return ${id}, so the answer cannot cite it`);
      }
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, data: parsed.data };
}

/** IDs defined more than once across every dataset file (REQ-DATA-001). */
export function duplicateIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
}
