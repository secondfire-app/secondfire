import { describe, expect, it, vi } from "vitest";

vi.mock("@lingui/core/macro", () => ({
  t: (parts: TemplateStringsArray) => parts.join(""),
}));

import { koalaRosterFallback } from "./koala-roster-line";

describe("the second line of an agent with nothing to preview", () => {
  it("says the state in words, never its raw name", () => {
    expect(koalaRosterFallback("waiting_input")).toBe("Needs an answer");
    expect(koalaRosterFallback("waiting_takeover")).toBe("Needs you");
    expect(koalaRosterFallback("running")).toBe("Working…");
    expect(koalaRosterFallback("idle")).toBe("");
    expect(koalaRosterFallback("something_new")).toBe("");
  });
});
