import { markdownAskHasMarks } from "@secondfire/chat-ui/marks-markdown";
import type { DashboardCardItem } from "@secondfire/contracts";
import { hasReversingMarks, readablePreview } from "@secondfire/core";

/** Inspect the source even if the visible line omits a marked recipient or file name. */
export function markedRequest(card: DashboardCardItem, space?: string | null) {
  return (
    markdownAskHasMarks(card.block) ||
    hasReversingMarks([card.title, card.botName, card.groupName, space])
  );
}

export function requestPreview(card: DashboardCardItem, body: string) {
  return readablePreview({ title: "", body }, markedRequest(card)).body;
}
