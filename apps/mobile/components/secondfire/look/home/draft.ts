import { updateComposerMentionBindings } from "@secondfire/core";
import { useIsFocused } from "expo-router";
import { useLayoutEffect, useState } from "react";
import type { MobileBot } from "../../../../lib/api/mobile-types";
import type { ComposerDraft } from "../../../../lib/composer/composer-draft";
import {
  composerDraftScope,
  readComposerDraft,
  writeComposerDraft,
} from "../../../../lib/composer/composer-draft";
import { useAppForeground } from "../../../../lib/platform/app-foreground";

export function useHomeDraft(
  userId: string,
  bot: Pick<MobileBot, "id" | "threadId">,
  example?: string,
) {
  const [scope] = useState(() => composerDraftScope(userId, bot.id, undefined, bot.threadId));
  const [draft, setDraft] = useState<ComposerDraft>();
  const focused = useIsFocused();
  const foreground = useAppForeground();
  useLayoutEffect(() => {
    if (!focused || !foreground) return;
    const saved = readComposerDraft(scope);
    // An emptied draft must stay empty, even when an example is available.
    setDraft((previous) => (saved.text || previous ? saved : undefined));
  }, [scope, focused, foreground]);
  const proposal = draft ? undefined : example;
  const text = draft?.text ?? proposal ?? "";
  function change(next: string) {
    const bindings = updateComposerMentionBindings(text, next, draft?.bindings ?? []);
    setDraft({ text: next, bindings });
    if (scope) writeComposerDraft(scope, next, bindings);
  }
  return { text, proposal, change, available: !!scope };
}
