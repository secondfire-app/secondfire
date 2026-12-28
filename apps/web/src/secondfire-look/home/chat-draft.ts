import { updateComposerMentionBindings } from "@secondfire/core";
import { useEffect, useState } from "react";
import {
  readComposerDraft,
  readComposerDraftBindings,
  subscribeComposerDraftAccepted,
  subscribeComposerDraftReplaced,
  writeComposerDraft,
} from "../../lib/composer/composer-draft";

const readDraft = (threadKey: string) => ({
  text: readComposerDraft(threadKey),
  bindings: readComposerDraftBindings(threadKey),
});

/**
 * What waits to be sent in a chat, to read and to change from another page. It is the chat's own
 * draft and is saved at every key, so leaving the page or turning the look off loses none of it.
 */
export function useChatDraft(threadKey: string): [text: string, write: (text: string) => void] {
  const [draft, setDraft] = useState(() => readDraft(threadKey));
  useEffect(
    () => subscribeComposerDraftReplaced(threadKey, () => setDraft(readDraft(threadKey))),
    [threadKey],
  );
  // A message sent just before leaving the chat is still its draft until the server takes it.
  useEffect(
    () =>
      subscribeComposerDraftAccepted(threadKey, (sent) =>
        setDraft((shown) => (shown.text === sent ? { text: "", bindings: [] } : shown)),
      ),
    [threadKey],
  );
  const write = (text: string) => {
    const bindings = updateComposerMentionBindings(draft.text, text, draft.bindings);
    writeComposerDraft(threadKey, text, undefined, bindings, draft);
    setDraft({ text, bindings });
  };
  return [draft.text, write];
}
