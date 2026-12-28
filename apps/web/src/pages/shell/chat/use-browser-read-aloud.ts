import type { ThreadSnapshot } from "@secondfire/contracts";
import { speechLocaleTag, toUtterances } from "@secondfire/core";
import { needsLocalVoice } from "@secondfire/secondfire-brand/voice";
import { useCallback, useEffect, useRef, useState } from "react";
import { getActiveUiLocale } from "../../../lib/locale/i18n";

function chooseVoice(voices: SpeechSynthesisVoice[], lang: string, localOnly: boolean) {
  const language = lang.toLowerCase();
  const matching = voices.filter(
    (voice) =>
      (!localOnly || voice.localService === true) &&
      voice.lang.toLowerCase().split("-")[0] === language.split("-")[0],
  );
  return (
    matching.find((voice) => voice.lang.toLowerCase() === language) ??
    matching.find((voice) => voice.default) ??
    matching[0]
  );
}

type Reading = { utterance?: SpeechSynthesisUtterance };

export function useBrowserReadAloud({
  enabled,
  blocked,
  snapshot,
  loadVoiceThread,
  onVoiceUnavailable,
}: {
  enabled: boolean;
  blocked: boolean;
  snapshot: ThreadSnapshot | null;
  loadVoiceThread?: () => Promise<ThreadSnapshot>;
  onVoiceUnavailable: () => void;
}) {
  const synthesis =
    enabled && typeof SpeechSynthesisUtterance === "function" ? window.speechSynthesis : undefined;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [messageId, setMessageId] = useState<string | null>(null);
  const reading = useRef<Reading | null>(null);
  const threadId = snapshot?.threadId;
  const localOnly = snapshot?.voiceLocalOnly !== false;
  const lang = speechLocaleTag(getActiveUiLocale());

  const stop = useCallback(() => {
    const active = reading.current;
    if (!active) return;
    reading.current = null;
    if (active.utterance) window.speechSynthesis.cancel();
    setMessageId(null);
  }, []);

  useEffect(() => {
    if (!synthesis) return;
    const updateVoices = () => setVoices(synthesis.getVoices());
    updateVoices();
    synthesis.addEventListener("voiceschanged", updateVoices);
    return () => synthesis.removeEventListener("voiceschanged", updateVoices);
  }, [synthesis]);

  useEffect(() => stop, [stop, synthesis, threadId, blocked, localOnly]);

  const available = Boolean(synthesis && chooseVoice(voices, lang, localOnly));
  async function speak(text: string, id: string) {
    if (!synthesis || blocked || !available) return;
    stop();
    const active: Reading = {};
    reading.current = active;
    setMessageId(id);
    const freshLocalOnly =
      localOnly ||
      !threadId ||
      !loadVoiceThread ||
      (await needsLocalVoice(loadVoiceThread, threadId));
    if (reading.current !== active) return;
    const voice = chooseVoice(synthesis.getVoices(), lang, freshLocalOnly);
    if (!voice) {
      stop();
      onVoiceUnavailable();
      return;
    }
    const chunks = toUtterances(text).values();
    const done = () => {
      if (reading.current !== active) return;
      reading.current = null;
      setMessageId(null);
    };
    const next = () => {
      if (reading.current !== active) return;
      const { value, done: ended } = chunks.next();
      if (ended) {
        done();
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(value);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        utterance.onend = next;
        utterance.onerror = done;
        active.utterance = utterance;
        synthesis.speak(utterance);
      } catch {
        stop();
      }
    };
    next();
  }

  return { enabled, available, messageId, speak, stop };
}
