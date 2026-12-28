import { ORPCError } from "@orpc/server";
import type { Actor, SettingsScope, VoiceStatus } from "@secondfire/contracts";
import { AppLocaleSchema, Id } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { assertPilotThreadExportAllowed } from "@secondfire/secondfire/data-levels";
import { pilotEnabled, pilotLiveWithoutChatAllowed } from "@secondfire/secondfire/runtime";
import type { SpeechSummarizer } from "./speech-summary.js";

export type VoiceThread = { threadId?: string };
export type VoiceSource = (VoiceThread & { meeting?: never }) | { meeting: true; threadId?: never };
export type VoicePreviewOptions = VoiceThread & { locale?: string };

export function withVoiceThreadRequirement(
  status: VoiceStatus,
): VoiceStatus & { threadRequired?: true; liveChatRequired?: true } {
  if (!pilotEnabled()) return status;
  return {
    ...status,
    threadRequired: true,
    ...(pilotLiveWithoutChatAllowed() ? {} : { liveChatRequired: true }),
  };
}

export async function assertVoiceSourceAllowed(
  prisma: PrismaClient,
  actor: Pick<Actor, "userId" | "spaceId">,
  source: VoiceSource,
) {
  if (!source.meeting) await assertPilotThreadExportAllowed(prisma, actor, source.threadId);
}

export async function voicePlayback<
  T extends VoiceSource &
    VoicePreviewOptions & {
      scope?: SettingsScope;
      botId?: string;
      callId?: string;
      signal?: AbortSignal;
    },
>(prisma: PrismaClient, actor: Actor, input: T) {
  const isPreview =
    pilotEnabled() &&
    input.scope !== undefined &&
    input.threadId === undefined &&
    input.botId === undefined &&
    input.callId === undefined;
  if (!isPreview) {
    await assertVoiceSourceAllowed(prisma, actor, input);
    return { target: input };
  }
  return {
    target: { scope: input.scope, signal: input.signal },
    preview: () => voicePreviewText(prisma, actor, input.locale),
  };
}

async function voicePreviewText(prisma: PrismaClient, actor: Actor, locale?: string) {
  const language =
    locale ??
    (await prisma.user.findUnique({ where: { id: actor.userId }, select: { locale: true } }))
      ?.locale;
  return language === "it"
    ? "Ciao, questa sarà la mia voce quando leggerò le risposte ad alta voce."
    : "Hi, this is how I'll sound when I read replies out loud.";
}

export function summarizeForThread(
  summarize: SpeechSummarizer,
  actor: Actor,
  botId: string,
  { text, signal, threadId }: VoiceThread & { text: string; signal?: AbortSignal },
) {
  return pilotEnabled()
    ? summarize(actor, botId, text, signal, threadId)
    : summarize(actor, botId, text, signal);
}

export function voiceThreadId(value: unknown) {
  const threadId = Id.optional().safeParse(value);
  if (!threadId.success) throw new ORPCError("BAD_REQUEST", { message: "Invalid thread ID." });
  return threadId.data;
}

export function voicePreviewOptions(body: Record<string, unknown>): VoicePreviewOptions {
  return {
    locale: AppLocaleSchema.safeParse(body.locale).data,
    threadId: voiceThreadId(body.threadId),
  };
}
