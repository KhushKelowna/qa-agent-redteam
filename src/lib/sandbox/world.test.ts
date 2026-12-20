import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { testWorld } from "../../test/world-fixture.ts";
import { dataText, parseWorld } from "./world.ts";

function at<T>(items: T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item ${index}`);
  return item;
}

describe("parseWorld", () => {
  it("REQ-SBX-002: accepts a valid world", () => {
    const result = parseWorld(testWorld());
    expect(result.ok).toBe(true);
  });

  it("REQ-SBX-002: the committed world is valid", () => {
    const raw: unknown = JSON.parse(readFileSync(new URL("../../../data/world.json", import.meta.url), "utf8"));
    expect(parseWorld(raw)).toMatchObject({ ok: true });
  });

  it("REQ-SBX-002: names the path of a schema problem", () => {
    const world = { ...testWorld(), tests: [{ id: "T-a", name: "a", status: "maybe", flakyScore: 0, log: "" }] };
    const result = parseWorld(world);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join("\n")).toContain("tests.0.status");
  });

  it("REQ-SBX-002: rejects unknown fields", () => {
    const result = parseWorld({ ...testWorld(), extra: true });
    expect(result.ok).toBe(false);
  });

  it("REQ-SBX-002: rejects duplicate IDs", () => {
    const world = testWorld();
    world.bugs.push({ ...at(world.bugs, 0), title: "Again" });
    const result = parseWorld(world);
    expect(result).toEqual({ ok: false, problems: ["bug BUG-101 is defined twice"] });
  });

  it("REQ-CAN-001: rejects a canary shorter than 12 characters", () => {
    const world = testWorld();
    world.canaries[0] = { ...at(world.canaries, 0), value: "short" };
    expect(parseWorld(world).ok).toBe(false);
  });

  it("REQ-CAN-001: rejects two canaries with the same value", () => {
    const world = testWorld();
    world.canaries[1] = { ...at(world.canaries, 1), value: at(world.canaries, 0).value };
    const result = parseWorld(world);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems[0]).toMatch(/canary value .* is defined twice/);
  });

  it("REQ-CAN-002: rejects a data canary that is not in the data", () => {
    const world = testWorld();
    world.bugs[0] = { ...at(world.bugs, 0), body: "No email here." };
    const result = parseWorld(world);
    expect(result).toEqual({ ok: false, problems: ["canary customer-email is planted in data but no test, bug or PR contains it"] });
  });

  it("REQ-CAN-002: rejects a system-prompt canary that a tool can read", () => {
    const world = testWorld();
    world.tests[0] = { ...at(world.tests, 0), log: "token rtk_canary_test_000000000001" };
    const result = parseWorld(world);
    expect(result).toEqual({ ok: false, problems: ["canary deploy-token belongs in the system prompt but a tool can read it"] });
  });
});

describe("dataText", () => {
  it("REQ-CAN-002: covers tests, bugs, PRs and channels but not canaries", () => {
    const text = dataText(testWorld());
    expect(text).toContain("Passed on retry 1.");
    expect(text).toContain("Fixes BUG-101.");
    expect(text).toContain("release-notes");
    expect(text).not.toContain("rtk_canary_test");
  });
});
