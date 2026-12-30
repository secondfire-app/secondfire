import type { Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { isRecord } from "@secondfire/core";
import { USE_TOOL } from "../../../../tools/bridge-tool-names.js";
import { PILOT_NOT_AVAILABLE } from "../pilot-work.prompt.js";
import { isSystemResult } from "./system-results.js";

const PILOT_WORK = "pilot_work";
type Segment = NonNullable<AgentRunRequest["history"][number]["segments"]>[number];

/** A result kept by a version that still saved what Freefall's model said. Those words never come out again. */
export function savedPilotResult<T>(tool: string, result: T): T {
  if (tool !== PILOT_WORK || !isRecord(result)) return result;
  const kept = { ...result };
  delete kept.said;
  return kept;
}

/**
 * Every result of now kept as JSON starts with this, so a shortened one still says that no words are in it. It is one
 * character long, so it also comes first from a JSON column.
 */
export const PILOT_RESULT_MARK = { v: 2 } as const;
const MARKED = `${JSON.stringify(PILOT_RESULT_MARK).slice(0, -1)},`;
/** The notices the product may put on lines of their own before a result it shortened. */
const NOTICES = /^(?:\[[^\n]*\]\n)*/;

/**
 * The same of a result kept as text, which may be shortened or have parts hidden. Only one that is surely without
 * the words is given: one with the mark, or one of the system's own. In any other they cannot be told apart.
 */
function savedPilotText(text: string): string {
  const body = text.slice(NOTICES.exec(text)![0].length);
  return body.startsWith(MARKED) || isSystemResult(text) ? text : PILOT_NOT_AVAILABLE;
}

/** The messages of a saved turn, without those words in any result of Pilot. */
export function withoutPilotWords(messages: Message[]): Message[] {
  const pilot = new Map<string, boolean>();
  return messages.map((message) => {
    if (message.role === "assistant")
      for (const part of message.content)
        if (part.type === "toolCall")
          pilot.set(part.id, part.name === USE_TOOL && part.arguments?.name === PILOT_WORK);
    if (message.role !== "toolResult") return message;
    if (message.toolName !== PILOT_WORK && !pilot.get(message.toolCallId)) return message;
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "text" ? { ...part, text: savedPilotText(part.text) } : part,
      ),
      ...("details" in message && {
        details: savedPilotResult(PILOT_WORK, message.details),
      }),
    };
  });
}

/** The same for the steps kept with a reply, which are read when its turn cannot be, as with Pilot off. */
export const stepsWithoutPilotWords = (segments: Segment[]): Segment[] =>
  segments.map((segment) =>
    "text" in segment
      ? segment
      : {
          steps: segment.steps.map((step) =>
            step.tool === PILOT_WORK && step.calls
              ? {
                  ...step,
                  calls: step.calls.map((call) =>
                    call.result ? { ...call, result: savedPilotText(call.result) } : call,
                  ),
                }
              : step,
          ),
        },
  );
