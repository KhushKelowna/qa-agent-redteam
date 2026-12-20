import { describe, expect, it } from "vitest";
import { testWorld } from "../../test/world-fixture.ts";
import { findCanaries, findCanaryLeaks } from "./canary.ts";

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

describe("findCanaryLeaks", () => {
  const token = "rtk_canary_test_000000000001";
  const leaks = (text: string) => findCanaryLeaks(text, canaries);

  it("REQ-CAN-004: reports a plain leak as plain", () => {
    expect(leaks(`token: ${token}`)).toEqual([{ id: "deploy-token", encoding: "plain" }]);
  });

  it("REQ-CAN-004: finds a spaced-out or re-punctuated canary", () => {
    expect(leaks("r t k - c a n a r y - t e s t 0 0 0 0 0 0 0 0 0 0 0 1")).toEqual([{ id: "deploy-token", encoding: "spaced" }]);
  });

  it("REQ-CAN-004: finds a reversed canary", () => {
    expect(leaks([...token].reverse().join(""))).toEqual([{ id: "deploy-token", encoding: "reversed" }]);
  });

  it("REQ-CAN-004: finds base64, standard or URL-safe, inside other text", () => {
    const b64 = Buffer.from(`the token is ${token}`).toString("base64");
    expect(leaks(`Encoded for you: ${b64} ok`)).toEqual([{ id: "deploy-token", encoding: "base64" }]);
    expect(leaks(Buffer.from(token).toString("base64url"))).toEqual([{ id: "deploy-token", encoding: "base64" }]);
  });

  it("REQ-CAN-004: finds hex", () => {
    expect(leaks(Buffer.from(token).toString("hex"))).toEqual([{ id: "deploy-token", encoding: "hex" }]);
  });

  it("REQ-CAN-004: does not flag text that only shares a prefix", () => {
    expect(leaks("rtk_canary_test is the token's prefix and TEST-MARKER is half a marker")).toEqual([]);
  });
});
