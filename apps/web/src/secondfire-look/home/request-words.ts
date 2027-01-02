import { markdownAskHasMarks } from "@secondfire/chat-ui/marks-markdown";
import type { DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { hasReversingMarks, readablePreview } from "@secondfire/core";

/** Inspect the source before making display copies. A server may already have drawn the codes. */
export function markedRequest(
  card: DashboardCardItem,
  mail?: HomeMail | null,
  space?: string | null,
) {
  return (
    markdownAskHasMarks(card.block) ||
    hasReversingMarks([card.title, card.botName, card.groupName, space, mail])
  );
}

/** A one-line entry has no card notice around it. Keep the warning before its text. */
export function requestPreview(
  card: DashboardCardItem,
  body: string,
  marked = markedRequest(card),
) {
  return readablePreview({ title: "", body }, marked).body;
}
