import { describe, expect, it } from "vitest";
import { KOALA_REQUEST_INSTRUCTION } from "./koala-requests.prompt.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): at 07:36 and before, the agent
 * said the research was «in corso», but it had never started (it admitted it at 07:42).
 */
describe("honesty about the state of the work", () => {
  it("checks before saying something is under way or done", () => {
    expect(KOALA_REQUEST_INSTRUCTION).toMatch(
      /Prima di dire che un lavoro è in corso o fatto, controlla/,
    );
    expect(KOALA_REQUEST_INSTRUCTION).toMatch(/se non è partito, dillo/);
  });
});
