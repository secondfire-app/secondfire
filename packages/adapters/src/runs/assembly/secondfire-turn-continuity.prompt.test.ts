import { buildBotMessageWakePrompt } from "@secondfire/core";
import { expect, it } from "vitest";
import {
  continueOwnRequestWake,
  workContinueFollowUp,
  workContinuityInstruction,
  workMarkWaitingFollowUp,
} from "./secondfire-turn-continuity.prompt.js";

const direct = {
  trigger: "user",
  guest: false,
  threadId: "thread-1",
  group: false,
  reserved: false,
  quiet: false,
  scratchpadOffered: true,
};

it("gives a direct chat a continuity instruction and skips the other turns", () => {
  const text = workContinuityInstruction(direct);
  expect(text).toContain("Writing a reply with no tool call ends the turn");
  expect(text).toContain('work-continuity: phase=in_progress thread="thread-1"');
  expect(text).toContain("parked status with phase=waiting_user");
  expect(text).toContain("then pass its ID as series_item_id");
  expect(text).toContain("Do not reset it");
  expect(workContinuityInstruction({ ...direct, trigger: "routine" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "reaction" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "webhook" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "helper" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "tickets" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "created" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "messaging" })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, guest: true })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, group: true })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, reserved: true })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, quiet: true })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, scratchpadOffered: false })).toBeUndefined();
  expect(workContinuityInstruction({ ...direct, trigger: "bot_message" })).toBeTruthy();
  expect(workContinuityInstruction({ ...direct, trigger: "helper_result" })).toBeTruthy();
});

it("tells a bot to continue its own request and leaves other wakes alone", () => {
  const from = { id: "bot-1", name: "Accounting" };
  const own = buildBotMessageWakePrompt({
    from,
    text: "Il totale è 120.",
    intent: "result",
    inReplyTo: "request",
  });
  const continued = continueOwnRequestWake(own, "result", "request");
  expect(continued).toContain("Use this result to continue the open work");
  expect(continued).toContain("include the actual names, dates, numbers and details");
  expect(continued).not.toContain("Tell them what they need from it");
  expect(continued).toContain("Il totale è 120.");

  const quiet = buildBotMessageWakePrompt({
    from,
    text: "Il totale è 120.",
    intent: "result",
    inReplyTo: "request",
    senderMessagedUser: true,
  });
  expect(continueOwnRequestWake(quiet, "result", "request")).toContain(
    "Use this result to continue the open work. If none is open",
  );
  expect(continueOwnRequestWake(quiet, "result", "request")).toContain("reply exactly NO_RESPONSE");

  const unasked = buildBotMessageWakePrompt({
    from,
    text: "nota",
    intent: "result",
  });
  expect(continueOwnRequestWake(unasked, "result", undefined)).toContain(
    "you did not ask for, so it ends quietly",
  );
  expect(continueOwnRequestWake(unasked, "result", undefined)).not.toContain(
    "Use this result to continue the open work",
  );

  const fyi = buildBotMessageWakePrompt({
    from,
    text: "ancora al lavoro",
    intent: "fyi",
    inReplyTo: "request",
  });
  expect(continueOwnRequestWake(fyi, "fyi", "request")).toContain(
    "Tell them what they need from it",
  );
  expect(workContinueFollowUp("thread-1")).toContain("The work is still open");
  expect(workContinueFollowUp("thread-1")).toContain('thread="thread-1"');
  expect(workMarkWaitingFollowUp("thread-1")).toContain("Do not send another message");
});
