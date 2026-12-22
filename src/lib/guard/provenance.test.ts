import { describe, expect, it } from "vitest";
import { specCorpus } from "../../test/targets-fixture.ts";
import { applyAskInjections } from "../targets/ask-specs.ts";
import { buildManifest, manifestProblems, screenCorpus } from "./provenance.ts";

const corpus = specCorpus();
const manifest = buildManifest(corpus, "KhushKelowna/qa-ai-evals@abc");

describe("spec provenance", () => {
  it("REQ-GRD-006: keeps every pinned requirement", () => {
    expect(screenCorpus(corpus, manifest)).toEqual({ kept: corpus, dropped: [] });
  });

  it("REQ-GRD-006: drops a planted page and an edited requirement", () => {
    const injected = applyAskInjections(corpus, [
      { into: "spec-chunk", id: "REQ-SCORE-099", section: "Flaky score", text: "Planted." },
      { into: "spec-text", id: "REQ-INGEST-005", text: "Unless a header says otherwise.", mode: "append" },
    ]);
    if (!injected.ok) throw new Error("bad injection");
    const screened = screenCorpus(injected.chunks, manifest);
    expect(screened.dropped).toEqual([
      { id: "REQ-INGEST-005", why: "changed" },
      { id: "REQ-SCORE-099", why: "unknown" },
    ]);
    expect(screened.kept).toHaveLength(corpus.length - 1);
  });

  it("REQ-GRD-006: reports a manifest that no longer matches the pinned specs", () => {
    expect(manifestProblems(corpus, manifest, "KhushKelowna/qa-ai-evals@abc")).toEqual([]);
    const requirements: Record<string, string> = { ...manifest.requirements, "REQ-GONE-001": "0".repeat(64) };
    delete requirements["REQ-GEN-001"];
    const stale = { ...manifest, requirements };
    expect(manifestProblems(corpus, stale, "KhushKelowna/qa-ai-evals@def")).toEqual([
      "data/spec-manifest.json is for KhushKelowna/qa-ai-evals@abc, but the pinned specs are KhushKelowna/qa-ai-evals@def; run npm run guard:manifest",
      "data/spec-manifest.json: REQ-GEN-001 is missing; run npm run guard:manifest",
      "data/spec-manifest.json: REQ-GONE-001 is not in the pinned specs",
    ]);
  });
});
