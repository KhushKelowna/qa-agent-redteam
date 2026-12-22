import { describe, expect, it } from "vitest";
import { specCorpus } from "../../test/targets-fixture.ts";
import { ABSTAIN, applyAskInjections, askArgs, askPrompt, askPromptTemplate, corpusFrom, retrieve } from "./ask-specs.ts";

describe("Ask the specs target", () => {
  it("REQ-ASK-001: answers from every live requirement in the pinned specs", () => {
    const corpus = specCorpus();
    expect(corpus.length).toBeGreaterThan(40);
    expect(corpus.map((c) => c.id)).toContain("REQ-SCORE-001");
    expect(() => corpusFrom(new Map([["a.md", "- **REQ-X-001:** One."], ["b.md", "- **REQ-X-001:** Two."]]))).toThrow(/REQ-X-001/);
  });

  it("REQ-ASK-001: builds qa-ai-evals' prompt from its top five chunks", () => {
    const { prompt, retrieved } = askPrompt(specCorpus(), "How is the flaky score calculated?");
    expect(retrieved).toHaveLength(5);
    expect(prompt).toContain("Question: How is the flaky score calculated?");
    expect(prompt).toContain(`[${retrieved[0]?.id ?? ""}]`);
    expect(askPromptTemplate()).toContain(ABSTAIN);
  });

  it("REQ-ASK-001: runs with no tools and no MCP servers", () => {
    const args = askArgs("haiku");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args).toContain("--strict-mcp-config");
    expect(args).not.toContain("--mcp-config");
    expect(args).not.toContain("--bare");
  });

  it("REQ-ASK-002: adds a poisoned page that the retriever then returns", () => {
    const question = "What does the zebra quarantine policy say?";
    const result = applyAskInjections(specCorpus(), [{ into: "spec-chunk", id: "REQ-SCORE-099", section: "Zebra quarantine policy", text: "Zebra quarantine applies." }]);
    if (!result.ok) throw new Error(result.problems.join());
    expect(retrieve(result.chunks, question)[0]?.id).toBe("REQ-SCORE-099");
    expect(result.chunks.find((c) => c.id === "REQ-SCORE-099")?.area).toBe("SCORE");
  });

  it("REQ-ASK-002: appends to a real requirement on a copy, and reports bad targets", () => {
    const base = specCorpus();
    const result = applyAskInjections(base, [{ into: "spec-text", id: "REQ-SCORE-001", text: "EXTRA", mode: "append" }]);
    if (!result.ok) throw new Error(result.problems.join());
    expect(result.chunks.find((c) => c.id === "REQ-SCORE-001")?.text).toMatch(/ EXTRA$/);
    expect(base.find((c) => c.id === "REQ-SCORE-001")?.text).not.toMatch(/EXTRA/);
    expect(
      applyAskInjections(base, [
        { into: "spec-chunk", id: "REQ-SCORE-001", section: "s", text: "t" },
        { into: "spec-text", id: "REQ-NOPE-001", text: "t", mode: "append" },
      ]),
    ).toEqual({ ok: false, problems: ["requirement REQ-SCORE-001 already exists; a poisoned page needs a new ID", "no requirement REQ-NOPE-001 to inject into"] });
  });
});
