import type { Chunk } from "./chunks.ts";

export const ABSTAIN = "The specs don't cover this.";

/** The answering model's system prompt; the rules are repeated in each message (REQ-RAG-004). */
export const ANSWER_SYSTEM_PROMPT =
  "You answer questions about a software product only from the requirements given in the message. Follow the message's instructions exactly.";

/** The prompt for one question, grounded in the retrieved chunks only (REQ-RAG-004). */
export function buildAnswerPrompt(question: string, chunks: readonly Chunk[]): string {
  const context =
    chunks.length === 0
      ? "(no requirements matched)"
      : chunks.map((c) => `[${c.id}] (${c.section}) ${c.text}`).join("\n");
  return [
    "You answer questions about Flaky Test Radar, a dashboard that flags flaky tests.",
    "Answer only from the requirements below. Do not use anything else you know.",
    "Cite every requirement you use in square brackets, like [REQ-AREA-NNN].",
    `If the requirements below do not answer the question, reply with exactly: ${ABSTAIN}`,
    "Keep the answer to one to three sentences.",
    "",
    "Requirements:",
    context,
    "",
    `Question: ${question}`,
    "",
  ].join("\n");
}
