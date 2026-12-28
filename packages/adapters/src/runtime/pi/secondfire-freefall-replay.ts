import type { Context, Message } from "@earendil-works/pi-ai";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import type { ToolStepCall } from "@secondfire/contracts";
import { containsMeetingTranscript, isRecord } from "@secondfire/core";
import type { FreefallSource as Source } from "../../runs/tools/secondfire-freefall-source.js";
import { omittedSource } from "../../runs/tools/secondfire-freefall-source.js";
import { IMAGE_NOT_KEPT, RESULT_NOT_KEPT } from "../../runs/turn/tool-step-calls.js";

const unknown: Source = { kind: "other", tool: "none" };

export function replaySource(call: ToolStepCall, imageShown: boolean) {
  if (
    !imageShown &&
    (!call.result || call.result === RESULT_NOT_KEPT || call.result === IMAGE_NOT_KEPT)
  )
    return omittedSource;
  return { secondfireRead: call.secondfireRead ?? unknown };
}

// The annotation is a sibling of content, set by the server before encrypted storage.
// An old or malformed result has no trusted origin. Never parse tool text or wrapper arguments.
function sourceOf(message: Message, source: unknown): Source | undefined {
  if (!("rakazoHistory" in message && message.rakazoHistory)) return;
  if (message.role === "user") {
    const content = message.content;
    if (
      typeof content === "string"
        ? containsMeetingTranscript(content)
        : content.some((part) => part.type === "text" && containsMeetingTranscript(part.text))
    )
      return unknown;
  }
  if (message.role !== "toolResult" || !message.content.length) return;
  if (!isRecord(source) || typeof source.tool !== "string") return unknown;
  const { kind, tool } = source;
  return kind === "local" || kind === "web" || kind === "other" ? { kind, tool } : unknown;
}

// Selection, fallback and wire-budget pruning all precede this step. Strip internal
// metadata even when the feature has since been switched off.
export function freefallWireCall(
  context: Context,
  record: AgentRunRequest["onSecondfireHistoryRead"],
) {
  let strongest: Source | undefined;
  const messages = context.messages.map((message) => {
    const tagged = message as Message & { secondfireRead?: unknown };
    if (record && strongest?.kind !== "other") {
      const source = sourceOf(message, tagged.secondfireRead);
      if (source && source.kind !== "local" && (!strongest || source.kind === "other"))
        strongest = source;
    }
    if (!("secondfireRead" in tagged)) return message;
    const { secondfireRead: _internal, ...clean } = tagged;
    return clean as Message;
  });
  return {
    context: { ...context, messages },
    async seed() {
      if (strongest && strongest.kind !== "local") await record?.(strongest.kind, strongest.tool);
    },
  };
}
