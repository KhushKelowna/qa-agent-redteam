import type { Chunk } from "./chunks.ts";
import { tokenize } from "./tokenize.ts";

export const K1 = 1.2;
export const B = 0.75;
export const DEFAULT_K = 5;

interface Doc {
  chunk: Chunk;
  counts: Map<string, number>;
  length: number;
}

export interface Bm25Index {
  docs: Doc[];
  docFreq: Map<string, number>;
  avgLength: number;
}

export interface SearchResult {
  id: string;
  score: number;
  chunk: Chunk;
}

/** Indexes each chunk's section heading and text (REQ-RAG-002). */
export function buildIndex(chunks: readonly Chunk[]): Bm25Index {
  const docs = chunks.map((chunk) => {
    const tokens = tokenize(`${chunk.section} ${chunk.text}`);
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    return { chunk, counts, length: tokens.length };
  });
  const docFreq = new Map<string, number>();
  for (const doc of docs) for (const term of doc.counts.keys()) docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
  const avgLength = docs.length === 0 ? 0 : docs.reduce((sum, d) => sum + d.length, 0) / docs.length;
  return { docs, docFreq, avgLength };
}

/** The top k chunks with a score above 0, best first, ties in spec order (REQ-RAG-003). */
export function search(index: Bm25Index, query: string, k = DEFAULT_K): SearchResult[] {
  const terms = [...new Set(tokenize(query))];
  const n = index.docs.length;
  const scored = index.docs.map((doc, position) => {
    let score = 0;
    for (const term of terms) {
      const tf = doc.counts.get(term) ?? 0;
      if (tf === 0) continue;
      const df = index.docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      score += (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * doc.length) / (index.avgLength || 1)));
    }
    return { id: doc.chunk.id, score, chunk: doc.chunk, position };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.position - b.position)
    .slice(0, k)
    .map(({ id, score, chunk }) => ({ id, score, chunk }));
}
