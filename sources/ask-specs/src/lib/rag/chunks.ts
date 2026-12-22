import type { Requirement } from "../sources/parse-spec.ts";

/** One retrievable unit: a single requirement (REQ-RAG-001). */
export interface Chunk {
  id: string;
  area: string;
  section: string;
  text: string;
}

export function chunksFrom(requirements: readonly Requirement[]): Chunk[] {
  return requirements
    .filter((r) => !r.withdrawn)
    .map((r) => ({ id: r.id, area: r.area, section: r.section, text: r.text }));
}
