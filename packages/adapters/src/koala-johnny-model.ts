import type { PrismaClient } from "@rakazo/db";
import { koalaJohnnyWrote, runAsTenant } from "@rakazo/db";
import { resolveChatModelPreference } from "./koala-chat-model.js";
import { resolveMemberMainModel } from "./models/model-roles.js";
import type { ModelChoice } from "./models/model-selection.js";
import { findConnectedModelCredential } from "./models/model-selection.js";
import type { ExecutorDeps } from "./runs/executor/executor-deps.js";

/**
 * Koala fork, Johnny (20/11/2026), decision of the owner: Johnny has no model of his own. When a
 * message of Johnny wakes an agent, the turn runs on the models of the agent's owner (for
 * Matteo's agents, Matteo's), and Koala Gateway records each call with this purpose and the
 * person who started it (Johnny). Only the model and its key change: the turn is still Johnny's,
 * with his permissions, his chat access and his name on every record.
 */
export const KOALA_JOHNNY_ANSWER_PURPOSE = "risposta a Johnny";

type Run = {
  userId: string;
  spaceId: string;
  botId: string;
  trigger: string;
  sourceMessageId: string | null;
};

/**
 * The agent's owner whose models run this turn, or null: only for a turn Johnny's words woke, and
 * never while the installation has Johnny off (KOALA_JOHNNY_ENABLED, unione 20/11/2026).
 */
export async function koalaJohnnyModelOwner(
  deps: { prisma: Pick<PrismaClient, "$queryRaw" | "message">; koalaJohnnyEnabled?: boolean },
  run: Run,
  bot: { userId: string | null },
): Promise<string | null> {
  if (deps.koalaJohnnyEnabled !== true) return null;
  if (!run.sourceMessageId || !bot.userId || bot.userId === run.userId) return null;
  if (run.trigger !== "user" && run.trigger !== "follow_up") return null;
  const source = await deps.prisma.message.findUnique({
    where: { id: run.sourceMessageId },
    select: { authorUserId: true, role: true },
  });
  if (source?.role !== "user" || source.authorUserId !== run.userId) return null;
  const wrote = await koalaJohnnyWrote(deps.prisma, run.sourceMessageId).catch(() => false);
  return wrote ? bot.userId : null;
}

/** Runs the model work in the owner's context: their connections are theirs to read. */
export function asModelOwner<T>(
  run: { spaceId: string },
  owner: string | null,
  work: () => Promise<T>,
): Promise<T> {
  return owner ? runAsTenant({ spaceId: run.spaceId, userId: owner }, work) : work();
}

/**
 * The owner's main model and the chat's model choice with the owner's credential, read as the
 * owner. The run keeps its own identity; only `userId` of the model scope is the owner's.
 */
export async function koalaJohnnyOwnerModelRecords(
  deps: ExecutorDeps,
  run: Run & ModelChoice & { modelPinned?: boolean },
  owner: string,
  bot: ModelChoice,
  groupId: string | null,
) {
  const modelRun = { ...run, userId: owner };
  return asModelOwner(run, owner, async () => {
    const [main, modelChoice] = await Promise.all([
      resolveMemberMainModel(deps, modelRun),
      resolveChatModelPreference(deps, { run: modelRun, bot, groupId, fromUser: true }),
    ]);
    const overrideCredential =
      modelChoice.modelProvider && modelChoice.modelId
        ? (modelChoice.credential ??
          (await findConnectedModelCredential(
            deps.prisma,
            deps.secretStore,
            modelRun,
            modelChoice.modelProvider,
            modelChoice.modelId,
            { credentialId: modelChoice.credentialId },
          )))
        : null;
    return { modelRun, main, modelChoice, overrideCredential };
  });
}
