import { useLingui } from "@lingui/react/macro";
import type { RefObject } from "react";
import { Alert } from "react-native";
import type { ApiRequestContext } from "../api/api";
import { captureApiRequestContext, rpc } from "../api/api";
import type { MobileBot } from "../api/mobile-types";
import { findSwitchTarget } from "../calls/bot-switch";
import { startCall } from "../calls/call-session";
import { loadCallGreetingEnabled } from "../calls/call-sounds";
import { localCallUnavailableReason, resolveLocalCallThread } from "../calls/local-call-secondfire";
import { loadCallCallerName } from "../calls/voice-call-entry";
import { offlineCallLanguage, readOfflineDictation } from "../voice/secondfire-dictation-choice";

export function useLocalThreadVoiceCall(
  {
    displayName,
    mentionBots,
    mentionBotsRef,
    shownThreadIdRef,
  }: {
    displayName?: string;
    mentionBots: MobileBot[];
    mentionBotsRef: RefObject<MobileBot[]>;
    shownThreadIdRef: RefObject<string | undefined>;
  },
  openBotChat: (bot: MobileBot, ring: boolean) => void,
  callGreeting: (botName: string, callerName: string | undefined, switchedHere: boolean) => string,
) {
  const { t } = useLingui();

  const startLocal = async (
    botId: string,
    spaceId: string | null,
    {
      setupSession,
      switchedHere,
      stillHere,
    }: { setupSession: number; switchedHere: boolean; stillHere: () => boolean },
  ) => {
    const localCall = await resolveLocalCallThread(
      () => rpc("threads/get", { botId }),
      shownThreadIdRef.current,
    );
    if (!localCall.localOnly) return { handled: false, threadId: localCall.threadId };
    if (!stillHere()) return { handled: true };

    const offlineLanguage = await offlineCallLanguage(await readOfflineDictation());
    const unavailable = await localCallUnavailableReason(offlineLanguage);
    if (!stillHere()) return { handled: true };
    if (unavailable) {
      Alert.alert(t`Could not start the call`, unavailable);
      return { handled: true };
    }

    const [callerName, greet, requestContext] = await Promise.all([
      loadCallCallerName(() => rpc("me")),
      loadCallGreetingEnabled().catch(() => true),
      captureApiRequestContext(spaceId),
    ]);
    if (!stillHere()) return { handled: true };
    const botName = displayName ?? t`Bot`;
    const threadId =
      localCall.threadId ??
      shownThreadIdRef.current ??
      mentionBotsRef.current.find((bot) => bot.id === botId)?.threadId;
    const bot = mentionBots.find((bot) => bot.id === botId);
    startCall({
      botId,
      botName,
      botColor: bot?.color,
      botAvatarSet: bot?.avatarSet,
      offlineLanguage,
      transcribe: false,
      autoLanguage: false,
      localOnly: true,
      greeting: greet ? callGreeting(botName, callerName, switchedHere) : undefined,
      session: setupSession,
      requestContext,
      threadId,
      switchBot: (text) => {
        const target = findSwitchTarget(text, mentionBotsRef.current);
        if (!target || target.id === botId) return undefined;
        return { name: target.name, ring: () => openBotChat(target, true) };
      },
    });
    return { handled: true };
  };

  async function resolveCallThread(
    botId: string,
    plan: { threadRequired?: boolean },
    context: ApiRequestContext,
    localCall?: { threadId?: string },
  ) {
    const existing = shownThreadIdRef.current ?? localCall?.threadId;
    if (existing) {
      return existing;
    }
    if (plan.threadRequired) {
      return (await rpc("threads/get", { botId }, { requestContext: context })).threadId;
    }
    return mentionBotsRef.current.find((bot) => bot.id === botId)?.threadId;
  }

  return { startLocal, resolveCallThread };
}
