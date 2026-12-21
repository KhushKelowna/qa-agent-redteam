import { describe, expect, it } from "vitest";
import { cacheKey, resolveMode } from "./claude-cli.ts";

describe("cacheKey", () => {
  it("REQ-LLM-002: is a SHA-256 hex digest", () => {
    expect(cacheKey({ model: "haiku", systemPrompt: "s", prompt: "p" })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("REQ-LLM-002: changes with the model, system prompt or prompt", () => {
    const base = { model: "haiku", systemPrompt: "s", prompt: "p" };
    const keys = new Set([
      cacheKey(base),
      cacheKey({ ...base, model: "sonnet" }),
      cacheKey({ ...base, systemPrompt: "t" }),
      cacheKey({ ...base, prompt: "q" }),
    ]);
    expect(keys.size).toBe(4);
  });

  it("REQ-LLM-002: does not mix up field boundaries", () => {
    expect(cacheKey({ model: "a", systemPrompt: "bc", prompt: "" })).not.toBe(cacheKey({ model: "ab", systemPrompt: "c", prompt: "" }));
  });
});

describe("resolveMode", () => {
  it("REQ-LLM-003: defaults to replay", () => {
    expect(resolveMode({})).toBe("replay");
  });

  it("REQ-LLM-003: accepts live", () => {
    expect(resolveMode({ EVAL_MODE: "live", CLAUDE_CODE_OAUTH_TOKEN: "t" })).toBe("live");
  });

  it("REQ-LLM-003: rejects an unknown mode", () => {
    expect(() => resolveMode({ EVAL_MODE: "record" })).toThrow(/EVAL_MODE/);
  });

  it("REQ-LLM-001: refuses to run while ANTHROPIC_API_KEY is set", () => {
    expect(() => resolveMode({ EVAL_MODE: "live", ANTHROPIC_API_KEY: "sk-x" })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it("REQ-LLM-001: refuses even in replay mode, so the setting is caught early", () => {
    expect(() => resolveMode({ ANTHROPIC_API_KEY: "sk-x" })).toThrow(/ANTHROPIC_API_KEY/);
  });
});
