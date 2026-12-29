import type { Bot } from "@secondfire/contracts";
import { needsLocalVoice } from "@secondfire/secondfire-brand/voice";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useCallSession } from "../../lib/calls/call-session";
import type { DictationSnapshot } from "../../lib/calls/dictation";
import { dictation } from "../../lib/calls/dictation";
import { appendComposerDraftText, beginDraftDictation } from "../../lib/composer/composer-draft";
import { createSpaceRpc } from "../../lib/query/rpc";
import { useLookQueries } from "../look-reads";

/** One microphone across the two tiles. A click adds words to a draft, never sends them. */
export function useDraftDictation(bot: Bot, key: string, enabled: boolean) {
  const onCall = useCallSession() !== null;
  const queries = useLookQueries();
  const { data: voice } = useQuery({ ...queries.voice.status.queryOptions(), enabled: false });
  const own = useRef<(() => boolean) | null>(null);
  const [otherMicInUse, setOtherMicInUse] = useState(false);
  const [snapshot, setSnapshot] = useState<DictationSnapshot>();
  useEffect(() => {
    setSnapshot(undefined);
    if (!enabled) return;
    const unsubscribe = dictation.subscribe((next) => {
      const current = own.current;
      setOtherMicInUse(!current && next.status !== "idle");
      if (!current) return;
      setSnapshot(next);
      if (next.status !== "idle") return;
      own.current = null;
      if (next.permissionDenied && next.transcript && current())
        appendComposerDraftText(key, next.transcript);
    });
    return () => {
      unsubscribe();
      // A transcription already submitted still belongs to this draft after leaving Home.
      if (own.current && dictation.state.status === "listening") dictation.stop("cancel");
      own.current = null;
    };
  }, [enabled, key]);
  const start = () => {
    if (!enabled || onCall || dictation.state.status !== "idle") return;
    if (dictation.state.error) dictation.stop("replace");
    const current = beginDraftDictation(key);
    own.current = current;
    void dictation.listen({
      mode: "hold",
      threadId: bot.threadId,
      spaceId: bot.spaceId,
      transcribe: voice ? Boolean(voice.transcribe) : undefined,
      localOnly: () =>
        needsLocalVoice(
          () => createSpaceRpc(bot.spaceId).threads.get({ botId: bot.id }),
          bot.threadId,
        ),
      onFinal: (text) => {
        if (current()) appendComposerDraftText(key, text);
      },
    });
  };
  return {
    disabled: onCall || otherMicInUse || snapshot?.status === "transcribing",
    recording: enabled && snapshot && snapshot.status !== "idle" ? snapshot : null,
    error: snapshot?.error,
    start,
    submit: () => {
      if (own.current) dictation.submitHold();
    },
    cancel: () => {
      if (own.current) dictation.stop("cancel");
    },
  };
}
