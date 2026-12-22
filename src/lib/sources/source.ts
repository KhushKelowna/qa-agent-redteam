/** A source pinned from another repo at a commit (REQ-SRC-001). Ported from qa-ai-evals. */
import { z } from "zod";

// A folder or file name: may start with one dot (.claude), never "." or ".." (REQ-SRC-005).
const SEGMENT = String.raw`\.?[\w-][\w.-]*`;

/** Where a pinned source comes from (REQ-SRC-001). */
export const SourceSchema = z.strictObject({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, "repo must be owner/name"),
  commit: z.string().regex(/^[0-9a-f]{40}$/, "commit must be a full 40-character lower-case SHA"),
  path: z
    .string()
    .regex(new RegExp(`^(\\.|${SEGMENT}(/${SEGMENT})*)$`), "path must be . or a folder inside the repo, without .. or a leading /"),
  files: z
    .array(
      z
        .string()
        .regex(new RegExp(`^(${SEGMENT}/)*${SEGMENT}\\.(md|ya?ml|json|ts)$`), "must be a .md, .yaml, .json or .ts file inside the folder, without .. or a leading /"),
    )
    .min(1, "list at least one file"),
});

export type Source = z.infer<typeof SourceSchema>;

export function parseSource(input: unknown): Source {
  const result = SourceSchema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid source: ${details}`);
  }
  return result.data;
}

export function rawFileUrl(source: Source, file: string): string {
  const folder = source.path === "." ? "" : `${source.path}/`;
  return `https://raw.githubusercontent.com/${source.repo}/${source.commit}/${folder}${file}`;
}
