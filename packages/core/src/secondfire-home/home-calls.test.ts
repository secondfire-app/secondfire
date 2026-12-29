import type { HomeCall } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { phoneWork, readPhoneFollowUps } from "./home-calls.js";

const call = (status: HomeCall["status"]): HomeCall => ({
  callId: status,
  createdAt: "2026-01-03T08:30:00Z",
  status,
  label: "Customer",
  goal: "Confirm tomorrow",
  botId: "bot",
  threadId: "chat",
  runId: "job",
  messageId: "message",
  groupId: null,
});

it("counts only follow-ups across pages and discards all names if access was revoked", async () => {
  const first = { calls: [call("follow_up"), call("no_answer")], before: call("no_answer") };
  const last = { calls: [call("no_answer"), call("change"), call("on_hold")] };
  expect(await readPhoneFollowUps(async (before) => (before ? last : first))).toEqual({
    followUps: [call("follow_up"), call("change")],
    unanswered: [call("no_answer")],
    live: [call("on_hold")],
  });
  expect(await readPhoneFollowUps(async (before) => (before ? null : first))).toBeNull();
});

it("puts a connected call in place of its own job and keeps unrelated calls and jobs", () => {
  const ours = call("connected");
  const other = { ...call("dialing"), runId: "other" };
  const extra = { run: { runId: "extra" } };
  const jobs = [{ run: { runId: ours.runId } }, extra] as Parameters<typeof phoneWork>[0];
  expect(phoneWork(jobs, [ours, other])).toEqual([other, ours, extra]);
});
