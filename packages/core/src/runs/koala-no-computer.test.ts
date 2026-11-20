import { describe, expect, it } from "vitest";
import {
  isKoalaNoComputerRunError,
  KOALA_NO_COMPUTER_RUN_ERROR,
  KOALA_NO_COMPUTER_TOOL_ERROR,
} from "./koala-no-computer.js";
import { normalizeRunError } from "./run-error.js";

// The no-computer provider's messages, as saved in runs.error (see none-sandbox.ts).
const NO_PROVIDER =
  "Computers unavailable. Set SANDBOX_PROVIDER=docker with SANDBOX_SUPERVISOR_TOKEN, or use e2b, novita, daytona, or boat with its API key.";
const MISSING_KEY = "Computers unavailable: E2B_API_KEY is required for SANDBOX_PROVIDER=e2b.";

describe("a run that failed for want of a computer (Koala)", () => {
  it.each([
    ["no provider", NO_PROVIDER],
    ["a provider without its key", MISSING_KEY],
    ["the tool's own error", KOALA_NO_COMPUTER_TOOL_ERROR],
  ])("says the agent has no computer, not that the model failed, for %s", (_name, error) => {
    const normalized = normalizeRunError(error);

    expect(normalized.summary).toBe(KOALA_NO_COMPUTER_RUN_ERROR);
    expect(normalized.summary).not.toBe("The model provider returned an error.");
    expect(normalized.summary).not.toContain("SANDBOX_PROVIDER");
    expect(normalized.details).toBe(error);
    expect(normalized.recovery).toBeUndefined();
    expect(normalized.kind).toBeUndefined();
  });

  it("keeps the setting for the administrator in the details", () => {
    expect(normalizeRunError(NO_PROVIDER).details).toContain("SANDBOX_PROVIDER=docker");
    expect(normalizeRunError(MISSING_KEY).details).toContain("E2B_API_KEY");
  });

  it("translates the summary with the caller's translator", () => {
    const normalized = normalizeRunError(NO_PROVIDER, (message) =>
      message === KOALA_NO_COMPUTER_RUN_ERROR ? "tradotto" : message,
    );
    expect(normalized.summary).toBe("tradotto");
  });

  it("leaves model provider errors that mention computers alone", () => {
    expect(isKoalaNoComputerRunError("429: Computers unavailable for SANDBOX_PROVIDER=x")).toBe(
      false,
    );
    expect(isKoalaNoComputerRunError("Computers are unavailable right now. Try again later.")).toBe(
      false,
    );
    expect(isKoalaNoComputerRunError(undefined)).toBe(false);
    expect(normalizeRunError("Something unexpected happened").summary).toBe(
      "The model provider returned an error.",
    );
  });
});
