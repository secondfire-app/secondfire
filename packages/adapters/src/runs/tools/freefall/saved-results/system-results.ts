import {
  SECONDFIRE_FREEFALL_EXPIRED_ERROR,
  SECONDFIRE_FREEFALL_STOPPED_ERROR,
  SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
} from "@secondfire/core";
import { APPROVAL_EXPIRED_RESULT } from "@secondfire/db";
import {
  DENIED_ACTION_ERROR,
  uncertainEffectResult,
} from "../../../../approvals/approval-effect.js";
import { LOCATION_INPUT_UNAVAILABLE } from "../../../../personal-calendar/mac-app.prompt.js";
import {
  resultNotKeptNote,
  toolNotAvailableNote,
} from "../../../../runtime/context/history-replay.prompt.js";
import { STALE_PAGE_STATE_NOTE } from "../../../../runtime/context/runtime-context.prompt.js";
import {
  TOOL_CALL_BUDGET_SKIPPED,
  toolCallBudgetRefusal,
  toolCallBudgetWarning,
} from "../../../../runtime/pi/tools/tool-call-budget.prompt.js";
import { WRAP_UP_SKIPPED_TOOL_RESULT } from "../../../assembly/continuation.prompt.js";
import {
  computerUnavailableToolReason,
  createdRunToolUnavailableReason,
  disabledBuiltinToolUnavailableReason,
} from "../../run-tool-selection.prompt.js";
import { PILOT_ENDINGS, PILOT_NOT_AVAILABLE, PILOT_TURN } from "../pilot-work.prompt.js";
import {
  ENGINE_STOPPED,
  PILOT_GUEST,
  PILOT_OFF,
  PILOT_ON_LATER,
  PRIVATE_REQUIRED,
} from "../secondfire-engine.prompt.js";

const PILOT_WORK = "pilot_work";

/** What the product and its runtime give in place of a result of `pilot_work`, without running it. */
function fixedResults(): Set<string> {
  const refusals = [
    DENIED_ACTION_ERROR,
    SECONDFIRE_FREEFALL_STOPPED_ERROR,
    SECONDFIRE_FREEFALL_UNSHOWABLE_ERROR,
    ENGINE_STOPPED,
    PILOT_OFF,
    PILOT_GUEST,
    PILOT_ON_LATER,
    PRIVATE_REQUIRED,
    LOCATION_INPUT_UNAVAILABLE,
    computerUnavailableToolReason(PILOT_WORK),
    // The words of `run-tools.ts`.
    "This tool is disabled for this bot.",
    `${PILOT_WORK} is not available to a subagent. Say in your result what the parent should do.`,
    // A job closed by the person's no, as a version before saved it.
    PILOT_ENDINGS.denied,
    PILOT_TURN.skipped,
    PILOT_TURN.expired,
  ];
  const results = [
    ...refusals.map((error) => ({ error })),
    { error: SECONDFIRE_FREEFALL_STOPPED_ERROR, stopped: true },
    { error: SECONDFIRE_FREEFALL_EXPIRED_ERROR, expired: true },
    APPROVAL_EXPIRED_RESULT,
    uncertainEffectResult(PILOT_WORK),
    { duplicate: true },
  ];
  // Thrown errors and notes are kept as their words alone.
  const words = [
    "",
    PILOT_NOT_AVAILABLE,
    PILOT_OFF,
    PILOT_GUEST,
    PILOT_ON_LATER,
    computerUnavailableToolReason(PILOT_WORK),
    createdRunToolUnavailableReason(PILOT_WORK),
    disabledBuiltinToolUnavailableReason(PILOT_WORK),
    `${PILOT_WORK} is not available. Use a name find_tool lists.`,
    "Enter top-level computer mode before using computer tools",
    // The words of the agent loop.
    `Tool ${PILOT_WORK} not found`,
    "Operation aborted",
    "Tool execution was blocked",
    ...[PILOT_WORK, "use_tool"].map(
      (name) =>
        `Tool call "${name}" was not executed: the response hit the output token limit, so its arguments may be truncated. Re-issue the tool call with complete arguments.`,
    ),
    TOOL_CALL_BUDGET_SKIPPED,
    WRAP_UP_SKIPPED_TOOL_RESULT,
    STALE_PAGE_STATE_NOTE,
    // The words of `tool-step-calls.ts`, which is too large a module to load from here.
    "[result not kept]",
    // A reply replayed from its steps, for a call that kept no result.
    ...["Done.", "Succeeded.", "Failed.", "Stopped."].flatMap((ended) => [
      ended,
      resultNotKeptNote(ended),
    ]),
  ];
  return new Set([...results.map((result) => JSON.stringify(result)), ...words]);
}

let fixed: Set<string> | undefined;

/** The warning of the tool-call budget, which may follow a result. */
const WARNING = /(?:^|\n)((\d+) of (\d+) tool calls left in this turn\.[^\n]*)$/;
const BUDGET_REFUSAL = /^Not run: this turn used its (\d+) tool calls\./;

/** Whether the whole text is one of those, so no word of Freefall's model can be in it. */
export function isSystemResult(text: string): boolean {
  let body = text;
  const note = toolNotAvailableNote(PILOT_WORK);
  if (body.endsWith(note)) body = body.slice(0, -note.length);
  const warning = WARNING.exec(body);
  if (warning && warning[1] === toolCallBudgetWarning(Number(warning[2]), Number(warning[3])))
    body = body.slice(0, warning.index);
  const refused = BUDGET_REFUSAL.exec(body);
  if (refused && body === toolCallBudgetRefusal(Number(refused[1]))) return true;
  fixed ??= fixedResults();
  return fixed.has(body);
}
