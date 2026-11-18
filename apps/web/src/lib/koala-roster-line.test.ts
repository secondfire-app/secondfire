import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray) => parts.join(""),
}));

import { koalaRosterFallback, koalaRosterWaiting } from "./koala-roster-line";

describe("the second line of an agent with nothing to preview", () => {
  it("says the state in words, never its raw name", () => {
    expect(koalaRosterFallback("waiting_input")).toBe("Needs an answer");
    expect(koalaRosterFallback("waiting_takeover")).toBe("Needs you");
    expect(koalaRosterFallback("running")).toBe("Working…");
    expect(koalaRosterFallback("idle")).toBe("");
    expect(koalaRosterFallback("something_new")).toBe("");
  });
});

// Decision G: an agent waiting for the person says so before anything it said, so the row stands
// out among the others (koala-apple.css draws it in full text, 600).
describe("an agent waiting for the person", () => {
  it("is named by its state, whatever it said last", () => {
    expect(koalaRosterWaiting("waiting_input")).toBe("Needs an answer");
    expect(koalaRosterWaiting("waiting_takeover")).toBe("Needs you");
    expect(koalaRosterWaiting("running")).toBeNull();
    expect(koalaRosterWaiting("idle")).toBeNull();
  });
});
