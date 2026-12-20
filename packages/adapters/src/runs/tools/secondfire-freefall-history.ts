import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { containsMeetingTranscript, isFreefallEnabled, isRecord } from "@rakazo/core";
import type { HistoryScope } from "@rakazo/db";
import { readTurnTranscript } from "../../runtime/pi/pi-runtime-transcript.js";
import { USE_TOOL } from "../../tools/bridge-tool-names.js";
import type { RunContext } from "../assembly/run-context.js";
import { RESULT_NOT_KEPT } from "../turn/tool-step-calls.js";
import { freefallReadKind, recordFreefallRead } from "./secondfire-freefall-content.js";

// The search may retry with a smaller page. Only the final page reaches the model.
// Keep authorship on the server, including for results consisting entirely of files.
export function freefallHistoryPage(ctx: RunContext) {
  const threadId = ctx.source.conversationThreadId ?? ctx.run.threadId;
  let external = false;
  const onHistoryPage: NonNullable<HistoryScope["onHistoryPage"]> = (rows) => {
    external = rows.some(
      (row) =>
        row.threadId !== threadId ||
        row.groupId != null ||
        (row.role === "user" && row.authorUserId !== ctx.run.userId) ||
        (row.messageBotId != null && row.messageBotId !== ctx.run.botId) ||
        (Array.isArray(row.blocks) &&
          row.blocks.some(
            (block) =>
              isRecord(block) &&
              (block.kind === "channel_message" ||
                block.kind === "bot_message_received" ||
                block.kind === "handoff" ||
                block.kind === "subagent"),
          )),
    );
  };
  return {
    onHistoryPage,
    record: () => recordFreefallRead(ctx, external ? "other" : "local"),
  };
}

function keptArgs(value?: string) {
  if (!value) return;
  try {
    const args: unknown = JSON.parse(value);
    return isRecord(args) ? args : undefined;
  } catch {
    // Kept arguments can be truncated. Never infer a web exception from partial data.
    return undefined;
  }
}

function replayKind(
  tool: string | undefined,
  text: string | undefined,
  args?: Record<string, unknown>,
) {
  if (tool === USE_TOOL && typeof args?.name === "string" && isRecord(args.arguments)) {
    return freefallReadKind(args.name, text, args.arguments);
  }
  return freefallReadKind(tool, text, args);
}

// Match the runtime's two replay formats. A stored turn replaces the step summaries.
function* replayedReads(history: AgentRunRequest["history"]) {
  for (const entry of history) {
    const turn = readTurnTranscript(entry.transcript);
    if (turn) {
      const calls = new Map<string, Record<string, unknown>>();
      for (const message of turn.messages) {
        if (message.role === "user") {
          const content = message.content;
          if (
            typeof content === "string"
              ? containsMeetingTranscript(content)
              : content.some((part) => part.type === "text" && containsMeetingTranscript(part.text))
          )
            yield "other";
        } else if (message.role === "assistant") {
          for (const part of message.content) {
            if (part.type === "toolCall") calls.set(part.id, part.arguments);
          }
        } else if (message.role === "toolResult" && message.content.length) {
          const text = message.content
            .flatMap((part) => (part.type === "text" ? [part.text] : []))
            .join("\n");
          yield replayKind(message.toolName, text, calls.get(message.toolCallId));
        }
      }
      continue;
    }
    for (const segment of entry.segments ?? []) {
      if (!("steps" in segment)) continue;
      for (const step of segment.steps) {
        for (const call of step.calls ?? []) {
          if (!call.image && (call.result === undefined || call.result === RESULT_NOT_KEPT))
            continue;
          yield replayKind(step.tool, call.result, keptArgs(call.arguments));
        }
      }
    }
  }
}

export async function seedFreefallReads(
  run: Pick<RunContext, "deps" | "runId">,
  history: AgentRunRequest["history"],
  prompt: string,
  watchedInput: boolean,
) {
  // The original review path also uses these transcripts as evidence.
  const recordedHistory = history.flatMap((entry) =>
    entry.role === "user" && containsMeetingTranscript(entry.content) ? [entry.content] : [],
  );
  if (isFreefallEnabled()) {
    if (watchedInput || containsMeetingTranscript(prompt) || recordedHistory.length) {
      await recordFreefallRead(run, "other");
    } else {
      let strongest: ReturnType<typeof freefallReadKind> = "local";
      for (const kind of replayedReads(history)) {
        if (kind !== "local") strongest = kind;
        if (kind === "other") break;
      }
      await recordFreefallRead(run, strongest);
    }
  }
  return recordedHistory;
}
