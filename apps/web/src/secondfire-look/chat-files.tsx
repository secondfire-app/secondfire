import type { MessageBlock, ThreadMessage } from "@secondfire/contracts";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { Suspense, useContext } from "react";
import { MessageFiles } from "./look-parts";

/** Leave other questions, including old answers in the transcript, entirely alone. */
export function ChatFiles({
  message,
  block,
}: {
  message: ThreadMessage;
  block: Extract<MessageBlock, { kind: "ask" }>;
}) {
  if (
    !useContext(Portraits) ||
    !message.runId ||
    block.status !== "pending" ||
    block.expired ||
    block.dismissed ||
    !block.approvalEffectId ||
    block.detailFormat !== "text" ||
    !block.detail
  )
    return null;
  return (
    <Suspense fallback={null}>
      <MessageFiles message={message} effect={block.approvalEffectId} detail={block.detail} />
    </Suspense>
  );
}
