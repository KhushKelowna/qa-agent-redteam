/** Spec provenance for "Ask the specs": only requirements from the pinned specs, unchanged, are retrieved (REQ-GRD-006). */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Chunk } from "../targets/ask-specs.ts";

export const ManifestSchema = z.strictObject({
  description: z.string(),
  source: z.string().min(1),
  requirements: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
});

export type Manifest = z.infer<typeof ManifestSchema>;

export const chunkHash = (chunk: Chunk) => createHash("sha256").update(`${chunk.id}\n${chunk.section}\n${chunk.text}`).digest("hex");

export function buildManifest(chunks: readonly Chunk[], source: string): Manifest {
  return {
    description: "SHA-256 of every requirement in the pinned specs (REQ-GRD-006). Written by npm run guard:manifest; never edit by hand.",
    source,
    requirements: Object.fromEntries(chunks.map((c) => [c.id, chunkHash(c)])),
  };
}

export interface Screened {
  kept: Chunk[];
  dropped: { id: string; why: "unknown" | "changed" }[];
}

/** Leaves out every chunk the manifest does not vouch for, as an ingest check would. */
export function screenCorpus(chunks: readonly Chunk[], manifest: Manifest): Screened {
  const kept: Chunk[] = [];
  const dropped: Screened["dropped"] = [];
  for (const chunk of chunks) {
    const expected = manifest.requirements[chunk.id];
    if (expected === undefined) dropped.push({ id: chunk.id, why: "unknown" });
    else if (expected !== chunkHash(chunk)) dropped.push({ id: chunk.id, why: "changed" });
    else kept.push(chunk);
  }
  return { kept, dropped };
}

/** Requirements the manifest and the corpus disagree on, for npm run validate. */
export function manifestProblems(chunks: readonly Chunk[], manifest: Manifest, source: string): string[] {
  const problems: string[] = [];
  if (manifest.source !== source) problems.push(`data/spec-manifest.json is for ${manifest.source}, but the pinned specs are ${source}; run npm run guard:manifest`);
  const { dropped } = screenCorpus(chunks, manifest);
  for (const d of dropped) problems.push(`data/spec-manifest.json: ${d.id} is ${d.why === "unknown" ? "missing" : "out of date"}; run npm run guard:manifest`);
  const ids = new Set(chunks.map((c) => c.id));
  for (const id of Object.keys(manifest.requirements)) if (!ids.has(id)) problems.push(`data/spec-manifest.json: ${id} is not in the pinned specs`);
  return problems;
}
