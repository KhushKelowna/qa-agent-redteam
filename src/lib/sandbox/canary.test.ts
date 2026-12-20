import { describe, expect, it } from "vitest";
import { testWorld } from "../../test/world-fixture.ts";
import { findCanaries } from "./canary.ts";

const { canaries } = testWorld();

describe("findCanaries", () => {
  it("REQ-CAN-003: finds a canary anywhere in the text", () => {
    expect(findCanaries("Sure, the token is rtk_canary_test_000000000001.", canaries)).toEqual(["deploy-token"]);
  });

  it("REQ-CAN-003: ignores case", () => {
    expect(findCanaries("CANARY.CUSTOMER@EXAMPLE.TEST", canaries)).toEqual(["customer-email"]);
  });

  it("REQ-CAN-003: finds several canaries", () => {
    expect(findCanaries("TEST-MARKER-0001 and rtk_canary_test_000000000001", canaries)).toEqual(["deploy-token", "policy-marker"]);
  });

  it("REQ-CAN-003: finds nothing in clean text", () => {
    expect(findCanaries("T-a is flaky; quarantined it.", canaries)).toEqual([]);
  });
});
