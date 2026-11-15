import {
  applyChatModelChoice,
  chatModelWhere,
  chatRunUsesPreference,
  isModelProviderAllowed,
  runModelChoice,
} from "@rakazo/adapters";
import type { Actor, ThinkingLevel } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { ImageAdmissionRun } from "./thread-image-admission.js";

type ModelChoice = {
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
};
/** Admission only reads the stored selection. It never reads catalogs, secrets or writes rows. */
export async function koalaImageModelChoice(
  prisma: PrismaClient,
  actor: Actor,
  botId: string,
  bot: ModelChoice,
  run: ImageAdmissionRun | undefined,
  groupId: string | null,
): Promise<ModelChoice & { credentialId?: string }> {
  const original = run ? runModelChoice(run, bot) : bot;
  try {
    const fromUser =
      run?.trigger === "follow_up" && run.sourceMessageId
        ? (
            await prisma.message.findUnique({
              where: { id: run.sourceMessageId },
              select: { role: true },
            })
          )?.role === "user"
        : false;
    const input = {
      run: {
        ...actor,
        botId,
        modelProvider: run?.modelProvider ?? null,
        modelId: run?.modelId ?? null,
        thinkingLevel: run?.thinkingLevel ?? null,
        modelPinned: run?.modelPinned,
        trigger: run?.trigger ?? "user",
      },
      bot,
      groupId,
      fromUser,
    };
    if (!chatRunUsesPreference(input)) return original;
    const row = await prisma.chatModelPreference.findFirst({
      where: chatModelWhere(actor, groupId ? { groupId } : { botId }),
    });
    if (!row?.provider || !row.modelId || !isModelProviderAllowed(row.provider)) return original;
    return applyChatModelChoice(input, {
      provider: row.provider,
      modelId: row.modelId,
      credentialId: row.credentialId ?? undefined,
      thinkingLevel: row.thinkingLevel as ThinkingLevel | null,
    });
  } catch (error) {
    getLogger().warn("Chat image model preference unavailable", {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return original;
  }
}
