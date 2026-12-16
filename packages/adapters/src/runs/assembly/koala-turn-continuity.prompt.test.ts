import { expect, it } from "vitest";
import { buildBotMessageWakePrompt } from "@rakazo/core";
import {
  continueOwnRequestWake,
  WORK_CONTINUE_FOLLOW_UP,
  workContinuityInstruction,
} from "./koala-turn-continuity.prompt.js";

it("gives a person a continuity instruction and skips guests and routines", () => {
  const text = workContinuityInstruction({ trigger: "user", guest: false });
  expect(text).toContain("Writing a reply with no tool call ends the turn");
  expect(text).toContain("work-continuity: phase=in_progress");
  expect(workContinuityInstruction({ trigger: "routine", guest: false })).toBeUndefined();
  expect(workContinuityInstruction({ trigger: "reaction", guest: false })).toBeUndefined();
  expect(workContinuityInstruction({ trigger: "webhook", guest: false })).toBeUndefined();
  expect(workContinuityInstruction({ trigger: "user", guest: true })).toBeUndefined();
  expect(workContinuityInstruction({ trigger: "bot_message", guest: false })).toBeTruthy();
});

it("tells a bot to continue its own request and leaves other wakes alone", () => {
  const from = { id: "bot-1", name: "Contabilità" };
  const own = buildBotMessageWakePrompt({
    from,
    text: "Il totale è 120.",
    intent: "result",
    inReplyTo: "request",
  });
  const continued = continueOwnRequestWake(own, "result", "request");
  expect(continued).toContain("Use this result to continue the open work");
  expect(continued).not.toContain("Relay it to the user now");
  expect(continued).toContain("Il totale è 120.");

  const quiet = buildBotMessageWakePrompt({
    from,
    text: "Il totale è 120.",
    intent: "result",
    inReplyTo: "request",
    allowSilentRequestReply: true,
  });
  expect(continueOwnRequestWake(quiet, "result", "request")).toContain(
    "reply exactly NO_RESPONSE with no tool calls",
  );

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
  expect(continueOwnRequestWake(fyi, "fyi", "request")).toContain("Relay it to the user now");
  expect(WORK_CONTINUE_FOLLOW_UP).toContain("The work is still open");
});
