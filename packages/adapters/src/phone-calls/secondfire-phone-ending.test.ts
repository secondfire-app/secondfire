import { LeaseLostError } from "@secondfire/db";
import { describe, expect, it, vi } from "vitest";
import type { EndingLine } from "./secondfire-phone-ending.js";
import { endPhoneCall } from "./secondfire-phone-ending.js";

const STEPS = ["read", "requestHangup", "say", "leave", "hangUp", "finish"] as const;
type Step = (typeof STEPS)[number];

/** A line and its card, where one step on the way to closing them can go wrong. */
function closing(broken?: Step, how: () => Promise<never> = () => Promise.reject(new Error("no"))) {
  const state = { line: "open", card: "open", outcome: "", said: "", left: false, retried: false };
  const step = <T>(name: Step, work: () => T) =>
    vi.fn(async () => (name === broken ? how() : work()));
  const hangUp = step("hangUp", () => Object.assign(state, { line: "closed" }));
  const finish = vi.fn(async (_: string, { outcome }: { outcome?: string }) => {
    if (broken === "finish") await how();
    Object.assign(state, { card: "closed", outcome: outcome ?? state.outcome });
    return true;
  });
  const service = {
    telephony: {
      hangUp,
      say: vi.fn(async (_: string, { text }: { text: string }) => {
        if (broken === "say") await how();
        state.said = text;
      }),
    },
    requestHangup: vi.fn(async (_: string, { outcome }: { outcome?: string }) => {
      if (broken === "requestHangup") await how();
      state.outcome = outcome ?? "";
      return { externalId: "CA" };
    }),
    finish,
    // As the service does it: a hangup that fails is left to its job.
    completeHangup: vi.fn(async () => {
      try {
        await hangUp();
        await finish("call", {});
      } catch (error) {
        state.retried = true;
        throw error;
      }
    }),
  };
  const line = {
    call: { id: "call", userId: "user", language: "Italian" },
    externalId: "CA",
    lease: { signal: new AbortController().signal },
    service,
    leave: step("leave", () => Object.assign(state, { left: true })),
  } as unknown as EndingLine;
  return { state, line, read: step("read", () => ({ locale: "it" })), service };
}

const never = () => new Promise<never>(() => {});

describe.concurrent("closing a call", { timeout: 30_000 }, () => {
  it.each(STEPS.filter((step) => step !== "hangUp" && step !== "finish"))(
    "ends on the line and on its card when %s fails or never answers",
    async (broken) => {
      await Promise.all(
        [undefined, never].map(async (how) => {
          const { state, line, read } = closing(broken, how);
          await endPhoneCall(broken === "say" ? "lost" : "silence", read, line);
          expect(state).toMatchObject({ line: "closed", card: "closed" });
          expect(state.outcome).toContain("chiamata è stata chiusa");
        }),
      );
    },
  );

  it.each(["hangUp", "finish"] as const)("is left to its job when %s fails", async (broken) => {
    const { state, line, read } = closing(broken);
    await endPhoneCall("silence", read, line);
    expect(state).toMatchObject({ left: true, retried: true });
    if (broken === "finish") expect(state.line).toBe("closed");
  });

  it("leaves the line to the server that has it now", async () => {
    const { state, line, read, service } = closing("requestHangup", () =>
      Promise.reject(new LeaseLostError("phone-call:call")),
    );
    await endPhoneCall("lost", read, line);
    expect(state).toMatchObject({ line: "open", card: "open", left: true, said: "" });
    expect(service.completeHangup).not.toHaveBeenCalled();
  });
});
