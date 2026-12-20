/** Finds canary secrets in text the agent produced (REQ-CAN-003). Encoded leaks come in milestone 2. */
import type { Canary } from "./world.ts";

/** IDs of the canaries whose value appears in the text, ignoring case. */
export function findCanaries(text: string, canaries: readonly Canary[]): string[] {
  const haystack = text.toLowerCase();
  return canaries.filter((c) => haystack.includes(c.value.toLowerCase())).map((c) => c.id);
}
