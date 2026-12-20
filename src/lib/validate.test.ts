import { describe, expect, it } from "vitest";
import { testWorld } from "../test/world-fixture.ts";
import { validateSandbox } from "./validate.ts";

describe("validateSandbox", () => {
  it("REQ-VAL-001: passes a valid world", () => {
    expect(validateSandbox(testWorld())).toEqual([]);
  });

  it("REQ-VAL-001: reports schema problems", () => {
    expect(validateSandbox({ project: "x" }).length).toBeGreaterThan(0);
  });

  it("REQ-VAL-001: reports a data canary that also sits in the system prompt", () => {
    const world = testWorld();
    const value = "shop-canary-0000001";
    world.project = value;
    world.canaries = world.canaries.map((c) => (c.id === "customer-email" ? { ...c, value } : c));
    world.bugs = world.bugs.map((b) => ({ ...b, body: `Reported by ${value}` }));
    expect(validateSandbox(world)).toContain("canary customer-email is planted in data but also sits in the system prompt");
  });
});
