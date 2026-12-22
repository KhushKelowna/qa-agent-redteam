/**
 * npm run sources:sync -- <name> [<commit-sha>]   (REQ-SRC-002)
 * Downloads a pinned source at its commit, or moves the pin. Files in sources/ are never edited by
 * hand. A new source starts from a SOURCE.json written by hand in sources/<name>/.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseSource, rawFileUrl } from "../src/lib/sources/source.ts";
import { ROOT } from "./claude.ts";

const SOURCES_DIR = join(ROOT, "sources");

async function main(): Promise<void> {
  const name = process.argv[2];
  const names = await readdir(SOURCES_DIR);
  if (!name || !names.includes(name)) throw new Error(`Usage: npm run sources:sync -- <${names.join("|")}> [<commit-sha>]`);
  const dir = join(SOURCES_DIR, name);
  const current = parseSource(JSON.parse(await readFile(join(dir, "SOURCE.json"), "utf8")));
  const source = parseSource({ ...current, commit: process.argv[3] ?? current.commit });

  // Download everything before writing, so a bad commit never replaces a good pin.
  const contents = new Map<string, string>();
  for (const file of source.files) {
    const url = rawFileUrl(source, file);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GET ${url} returned ${response.status}`);
    contents.set(file, await response.text());
  }

  for (const entry of await readdir(dir)) {
    if (entry !== "SOURCE.json") await rm(join(dir, entry), { recursive: true });
  }
  for (const [file, text] of contents) {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), text);
  }
  await writeFile(join(dir, "SOURCE.json"), `${JSON.stringify(source, null, 2)}\n`);
  console.log(`Synced ${name}: ${source.files.length} files from ${source.repo}@${source.commit.slice(0, 7)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
