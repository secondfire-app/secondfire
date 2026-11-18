import type { SecretStore } from "@rakazo/adapter-kit";
import { resolveChatModelPreference, runModelChoice } from "@rakazo/adapters";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import type { ImageAdmissionRun } from "./threads/thread-image-admission.js";

type ModelChoice = {
  modelProvider: string | null;
  modelId: string | null;
  thinkingLevel: string | null;
};
/** Admission shares execution selection, reading only local rows and credentials; no network or writes. */
export async function koalaImageModelChoice(
  prisma: PrismaClient,
  actor: Actor,
  botId: string,
  bot: ModelChoice,
  run: ImageAdmissionRun | undefined,
  groupId: string | null,
  secrets: Pick<SecretStore, "load">,
): ReturnType<typeof resolveChatModelPreference> {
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
    return await resolveChatModelPreference({ prisma, secretStore: secrets }, input);
  } catch (error) {
    getLogger().warn("Chat image model preference unavailable", {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return original;
  }
}
