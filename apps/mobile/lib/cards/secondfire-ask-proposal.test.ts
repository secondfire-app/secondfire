import { i18n } from "@lingui/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { askActionLabel } from "./ask-action-label";

beforeEach(() => {
  i18n.loadAndActivate({
    locale: "it",
    messages: {
      "8x7Ln9": "Stop",
      "H-LZ9l": "Conferma",
      otZjA0: "Consenti sempre",
      OJjbmD: "Consentito sempre",
    },
  });
});

afterEach(() => {
  i18n.activate("en");
});

describe("mobile askActionLabel for Freefall computer proposals", () => {
  it("uses Conferma, Consenti sempre, and Stop when computerProposal is true", () => {
    expect(
      askActionLabel({ id: "allow", label: "Confirm" }, { approval: true, computerProposal: true }),
    ).toBe("Conferma");
    expect(
      askActionLabel(
        { id: "always", label: "Always allow" },
        { approval: true, computerProposal: true },
      ),
    ).toBe("Consenti sempre");
    expect(
      askActionLabel({ id: "deny", label: "Stop" }, { approval: true, computerProposal: true }),
    ).toBe("Stop");
  });
});
