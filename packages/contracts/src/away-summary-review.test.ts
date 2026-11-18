import { expect, it } from "vitest";
import { AwaySummarySchema, isAwaySummaryTrigger } from "./away-summary.js";
import { RUN_TRIGGERS } from "./runs/runs.js";

const admitted = new Set(["routine", "webhook", "messaging", "bot_message", "spawn", "follow_up"]);
it.each(RUN_TRIGGERS)("explicitly decides whether %s can enter the personal summary", (trigger) => {
  expect(isAwaySummaryTrigger(trigger, "bot")).toBe(admitted.has(trigger));
  expect(isAwaySummaryTrigger(trigger, "user")).toBe(
    admitted.has(trigger) && trigger !== "follow_up",
  );
  expect(isAwaySummaryTrigger(trigger, null)).toBe(
    admitted.has(trigger) && trigger !== "follow_up",
  );
});
it("rejects future unknown triggers and requires the read watermark and overflow flag", () => {
  expect(isAwaySummaryTrigger("future-trigger", "bot")).toBe(false);
  expect(AwaySummarySchema.safeParse({ since: "2026-11-15T11:00:00Z", rows: [] }).success).toBe(
    false,
  );
});
