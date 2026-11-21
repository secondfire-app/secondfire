import { createLogger, installLogger } from "@rakazo/logging";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendToolCompletionAudit } from "./tool-completion-audit.js";

const target = { spaceId: "space-1", threadId: "thread-1", botId: "bot-1", runId: "run-1" };

afterEach(() => {
  installLogger(createLogger({ service: "test", level: "off", sinks: [] }));
});

/**
 * Koala fork, Johnny revisore (21/11/2026): the daily review names a refusal by its fixed code, so
 * the tool's completion event keeps the code beside the error. Never the sentence's secrets.
 */
describe("a refused call's completion event (invented run)", () => {
  it("keeps the refusal's code beside the error", async () => {
    const append = vi.fn().mockResolvedValue(undefined);
    await appendToolCompletionAudit(
      { events: { append } },
      target,
      { name: "send_email", executionId: "call-1", durationMs: 2, error: "send_email is blocked" },
      ["s3cr3t-value"],
      { code: "approval_denied" },
    );
    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "agent.tool.completed",
        payload: expect.objectContaining({
          name: "send_email",
          outcome: "error",
          refusal: "approval_denied",
        }),
      }),
    );
  });

  it("adds nothing to a call that was not refused", async () => {
    const append = vi.fn().mockResolvedValue(undefined);
    await appendToolCompletionAudit({ events: { append } }, target, {
      name: "web_fetch",
      executionId: "call-2",
      durationMs: 2,
      error: "HTTP 403",
    });
    expect(append.mock.calls[0]?.[0].payload).not.toHaveProperty("refusal");
  });
});
