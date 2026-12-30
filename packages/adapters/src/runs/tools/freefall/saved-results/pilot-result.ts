import type { Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { isRecord } from "@secondfire/core";
import { USE_TOOL } from "../../../../tools/bridge-tool-names.js";

const PILOT_WORK = "pilot_work";
type Segment = NonNullable<AgentRunRequest["history"][number]["segments"]>[number];

/** A result kept by a version that still saved what Freefall's model said. Those words never come out again. */
export function savedPilotResult<T>(tool: string, result: T): T {
  if (tool !== PILOT_WORK || !isRecord(result)) return result;
  const kept = { ...result };
  delete kept.said;
  return kept;
}

/** The words as JSON, also where a cut took their end. Inside a text of the result the quotes are escaped. */
const SAID = /,?"said":"(?:[^"\\]|\\[\s\S]|"(?!,"\w+":|\}?$))*"?/g;
/** Their last part alone, where a cut took the beginning: it comes right before the page or the files, or at the end. */
const LAST_PART =
  /(\n… \[\d+ characters not kept\] …\n)(?:(?:(?!"\w+":)[\s\S])*?(?="(?:,"(?:page|files|missing)":|\}$))|(?:[^"\\]|\\[\s\S])*$)/;
/** The same of a result kept as text, which may have been shortened. */
const savedPilotText = (text: string) => text.replace(SAID, "").replace(LAST_PART, "$1");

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
