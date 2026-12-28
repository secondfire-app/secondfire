import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { containsMeetingTranscript, isRecord } from "@secondfire/core";
import type { HistoryScope } from "@secondfire/db";
import { freefallAccess } from "@secondfire/db";
import type { RunContext } from "../assembly/run-context.js";
import { recordFreefallRead } from "./secondfire-freefall-content.js";

// The search may retry with a smaller page. Only the final page reaches the model.
// Keep authorship on the server, including for results consisting entirely of files.
export function freefallHistoryPage(ctx: RunContext, tool: string) {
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
    record: () => recordFreefallRead(ctx, external ? "other" : "local", tool),
  };
}

type Run = Pick<RunContext, "deps" | "runId" | "run">;

export async function seedFreefallReads(
  run: Run,
  history: AgentRunRequest["history"],
  prompt: string,
  watchedInput: boolean,
) {
  // Read once here for the turn's prompt and its read recorders, then before each tool.
  await freefallAccess.underPilot(run.deps.prisma, run.run);
  // Auto Review still uses these as evidence. Freefall sees historical messages
  // only after the runtime has selected the context for a real model call.
  const recordedHistory = history.flatMap((entry) =>
    entry.role === "user" && containsMeetingTranscript(entry.content) ? [entry.content] : [],
  );
  if (watchedInput || containsMeetingTranscript(prompt))
    await recordFreefallRead(run, "other", undefined, watchedInput ? "watched" : "meeting");
  return recordedHistory;
}

export function historyReadRecorder(run: Run): AgentRunRequest["onSecondfireHistoryRead"] {
  if (!freefallAccess.knownUnderPilot(run.run)) return;
  let previous: "web" | "other" | undefined;
  return async (kind, tool) => {
    if (previous === "other" || previous === kind) return;
    await recordFreefallRead(run, kind, tool, "history");
    previous = kind;
  };
}
