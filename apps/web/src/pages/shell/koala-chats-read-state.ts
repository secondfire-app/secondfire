import { createChatQueues } from "@rakazo/core";
import { useMemo, useState } from "react";

/** Each selected personal chat owns its holds and queue; late replies keep their old scope. */
export function useKoalaChatReadState(threadId?: string, botId?: string) {
  const [queue] = useState(createChatQueues);
  const [holds] = useState(() => new Set<string>());
  return useMemo(() => {
    const heldKey = (key: string) => (threadId && key === botId ? `${key}:chat:${threadId}` : key);
    const readInOrder: ReturnType<typeof createChatQueues> = (key, work) =>
      queue(threadId && key === `bot:${botId}` ? `${key}:chat:${threadId}` : key, work);
    return {
      manuallyUnread: {
        current: {
          add: (key: string) => holds.add(heldKey(key)),
          delete: (key: string) => holds.delete(heldKey(key)),
          has: (key: string) => holds.has(heldKey(key)),
        },
      },
      readInOrder,
    };
  }, [queue, holds, threadId, botId]);
}
