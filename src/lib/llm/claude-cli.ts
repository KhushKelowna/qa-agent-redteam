/** Cache keys and run mode for live model calls (REQ-LLM-001, REQ-LLM-002, REQ-LLM-003). Ported from qa-ai-evals. */
import { createHash } from "node:crypto";

/** SHA-256 of the model, system prompt and prompt, length-prefixed so fields can't run together (REQ-LLM-002). */
export function cacheKey(input: { model: string; systemPrompt: string; prompt: string }): string {
  const hash = createHash("sha256");
  for (const part of [input.model, input.systemPrompt, input.prompt]) hash.update(`${part.length}:${part}\n`);
  return hash.digest("hex");
}

export type EvalMode = "replay" | "live";

/** Reads EVAL_MODE and refuses to run with an API key in the environment (REQ-LLM-001, REQ-LLM-003). */
export function resolveMode(env: Readonly<Record<string, string | undefined>>): EvalMode {
  if (env["ANTHROPIC_API_KEY"]) {
    throw new Error("ANTHROPIC_API_KEY is set. This repo runs on CLAUDE_CODE_OAUTH_TOKEN only; unset the key.");
  }
  const mode = env["EVAL_MODE"] ?? "replay";
  if (mode !== "replay" && mode !== "live") throw new Error(`EVAL_MODE must be replay or live, not "${mode}"`);
  return mode;
}
