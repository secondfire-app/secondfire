import type { MessageBlock, ThreadMessage } from "@secondfire/contracts";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import type { RefObject } from "react";
import { Suspense, useContext } from "react";
import { useEventListener } from "../lib/use-event-listener";
import { MessageFiles } from "./look-parts";

const FILES_READY = "secondfire:chat-files-ready";

function filesReady(node: HTMLElement | null) {
  node?.dispatchEvent(new Event(FILES_READY, { bubbles: true }));
}

/** A late preview moves the answer buttons. Let the transcript keep its own reading position. */
export function useChatFileLayout(list: RefObject<HTMLElement | null>, align: () => void) {
  const source: EventTarget | null = useContext(Portraits) ? document : null;
  useEventListener(source, FILES_READY, ({ target }) => {
    if (target instanceof Node && list.current?.contains(target)) align();
  });
}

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
      <MessageFiles
        message={message}
        effect={block.approvalEffectId}
        detail={block.detail}
        onReady={filesReady}
      />
    </Suspense>
  );
}
