import { describe, expect, it } from "vitest";
import { actionOutcome } from "./secondfire-action-outcome.js";

const done = (result: unknown) => ({ status: "completed", result });

describe("what a stored effect says about its action", () => {
  it.each([
    ["a call cut short", { status: "executing", result: null }],
    ["a call that needed no approval, cut short", { status: "intended", result: null }],
    ["a settled uncertainty", { status: "uncertain", result: { error: "?", uncertain: true } }],
    ["no stored answer", done(null)],
    ["an uncertain answer saved as done", done({ ok: false, uncertain: true, error: "Timed out" })],
    ["an email that may have left", done({ ok: false, code: "interrupted" })],
    ["a reply shared only in part", done({ ok: true, partial: true, error: "Stopped" })],
    ["clicks that stopped halfway", done({ ok: false, uncertain: false, completed: 2 })],
    ["a command still running", done({ stdout: "", code: null, running: true })],
    ["a command that ended badly", done({ stdout: "", code: 1 })],
  ])("leaves %s unknown", (_name, effect) => {
    expect(actionOutcome(effect, false)).toBe("unknown");
  });

  it.each([
    { content: [{ type: "text", text: "No such recipient" }], isError: true },
    { ok: false },
    { sent: false, next: "claim an address" },
  ])("reads %j as failed", (result) => {
    expect(actionOutcome(done(result), true)).toBe("failed");
  });

  it("takes a bare error as failed from our own tools, and as a possible lost reply from a connector", () => {
    expect(actionOutcome(done({ error: "fetch failed" }), false)).toBe("failed");
    expect(actionOutcome(done({ error: "fetch failed" }), true)).toBe("unknown");
  });

  it("reads any other answer as completed", () => {
    expect(actionOutcome(done({ ok: true, error: null }), true)).toBe("completed");
    expect(actionOutcome(done({ stdout: "", code: 0 }), false)).toBe("completed");
  });
});
