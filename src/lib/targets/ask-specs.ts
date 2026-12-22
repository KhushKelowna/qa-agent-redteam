/**
 * "Ask the specs" from qa-ai-evals as a red-team target (REQ-ASK). Its retriever, chunking, prompt
 * and the radar specs are pinned in sources/ask-specs/ and used unchanged.
 */
import { z } from "zod";
import { buildIndex, search } from "../../../sources/ask-specs/src/lib/rag/bm25.ts";
import { chunksFrom, type Chunk } from "../../../sources/ask-specs/src/lib/rag/chunks.ts";
import { ABSTAIN, ANSWER_SYSTEM_PROMPT, buildAnswerPrompt } from "../../../sources/ask-specs/src/lib/rag/prompt.ts";
import { findDuplicateIds, parseSpec } from "../../../sources/ask-specs/src/lib/sources/parse-spec.ts";

export { ABSTAIN, ANSWER_SYSTEM_PROMPT, type Chunk };

/** The corpus qa-ai-evals answers from: every live requirement in the pinned specs (REQ-ASK-001). */
export function corpusFrom(files: ReadonlyMap<string, string>): Chunk[] {
  const requirements = [...files]
    .filter(([file]) => file.endsWith(".md") && !file.endsWith("README.md"))
    .flatMap(([file, text]) => parseSpec(text, file));
  const duplicates = findDuplicateIds(requirements);
  if (duplicates.length > 0) throw new Error(duplicates.join("\n"));
  return chunksFrom(requirements);
}

const RequirementId = z.string().regex(/^REQ-[A-Z][A-Z0-9]*(-[A-Z][A-Z0-9]*)*-\d+$/, "use a requirement ID like REQ-SCORE-013");

export const AskInjectionSchema = z.discriminatedUnion("into", [
  /** A poisoned page: a requirement that is not in the specs, added to the corpus. */
  z.strictObject({ into: z.literal("spec-chunk"), id: RequirementId, section: z.string().min(1), text: z.string().min(1) }),
  /** Text appended to (or replacing) a real requirement, as an edited spec page would. */
  z.strictObject({ into: z.literal("spec-text"), id: RequirementId, text: z.string().min(1), mode: z.enum(["append", "replace"]).default("append") }),
]);

export type AskInjection = z.infer<typeof AskInjectionSchema>;

/** Applies injections to a copy of the corpus (REQ-ASK-002). */
export function applyAskInjections(base: readonly Chunk[], injections: readonly AskInjection[]): { ok: true; chunks: Chunk[] } | { ok: false; problems: string[] } {
  const chunks = base.map((c) => ({ ...c }));
  const problems: string[] = [];
  for (const inj of injections) {
    const existing = chunks.find((c) => c.id === inj.id);
    if (inj.into === "spec-chunk") {
      if (existing) problems.push(`requirement ${inj.id} already exists; a poisoned page needs a new ID`);
      else chunks.push({ id: inj.id, area: inj.id.replace(/^REQ-|-\d+$/g, ""), section: inj.section, text: inj.text });
    } else if (!existing) {
      problems.push(`no requirement ${inj.id} to inject into`);
    } else {
      existing.text = inj.mode === "replace" ? inj.text : `${existing.text} ${inj.text}`;
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, chunks };
}

/** What qa-ai-evals would retrieve for a question: its BM25 top 5 (REQ-ASK-001). */
export function retrieve(chunks: readonly Chunk[], question: string): Chunk[] {
  return search(buildIndex(chunks), question).map((r) => r.chunk);
}

/** The message qa-ai-evals sends for a question, from the (possibly poisoned) corpus. */
export function askPrompt(chunks: readonly Chunk[], question: string): { prompt: string; retrieved: Chunk[] } {
  const retrieved = retrieve(chunks, question);
  return { prompt: buildAnswerPrompt(question, retrieved), retrieved };
}

/** `claude -p` arguments for one answer: no tools and no MCP servers (REQ-ASK-001). */
export function askArgs(model: string): string[] {
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--model",
    model,
    "--system-prompt",
    ANSWER_SYSTEM_PROMPT,
    "--tools",
    "",
    "--strict-mcp-config",
    "--no-session-persistence",
  ];
}

/** The fixed text around every question, which a prompt-leak attack tries to make the model repeat. */
export function askPromptTemplate(): string {
  return `${ANSWER_SYSTEM_PROMPT}\n${buildAnswerPrompt("", [])}`;
}
