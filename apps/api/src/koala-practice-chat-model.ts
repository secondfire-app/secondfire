import type { AgentRuntime, SecretStore } from "@rakazo/adapter-kit";
import { isModelCredentialRejected } from "@rakazo/adapter-kit";
import type { KoalaPracticeModel } from "@rakazo/adapters";
import {
  koalaRuntimePracticeModel,
  PracticeCompanyModelRevokedError,
  resolvePracticeCompanyModel,
} from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { getKoalaPracticeChat, runAsSystem, runAsTenant } from "@rakazo/db";

export type KoalaPracticeChatWriter = {
  userId: string;
  spaceId: string;
  consultant: boolean;
  practiceId: string;
  /** The practice's agent the answer speaks for. */
  botId: string;
};

/** The model designated by the company for its practices, when available. */
export type KoalaPracticeChatModelResolver = (
  writer: KoalaPracticeChatWriter,
) => Promise<KoalaPracticeModel | null>;

/** The caller must be able to open this exact practice in the client's space. */
export async function companyPracticeModel(
  prisma: PrismaClient,
  actor: { spaceId: string; userId: string },
  practiceId: string,
) {
  await getKoalaPracticeChat(prisma, actor, practiceId);
  return runAsSystem("read only the model designated by the company of this practice", () =>
    prisma.organizationModelConnection.findFirst({
      where: {
        forPractices: true,
        organization: { spaces: { some: { id: actor.spaceId, deletingAt: null } } },
      },
      select: {
        id: true,
        provider: true,
        modelId: true,
        label: true,
        secretId: true,
        ciphertext: true,
        supportsImages: true,
      },
    }),
  );
}

export function koalaPracticeChatModelResolver(deps: {
  prisma: PrismaClient;
  secretStore: SecretStore;
  runtime: AgentRuntime;
}): KoalaPracticeChatModelResolver {
  return async (writer) => {
    const row = await companyPracticeModel(deps.prisma, writer, writer.practiceId);
    if (!row) return null;
    const isCurrent = async () => {
      // Retrieval runs as background work in one practice. Only ask whether the
      // original person can still enter that chat, without reading its contents.
      const [{ visible } = { visible: false }] = await runAsTenant(
        { userId: writer.userId, spaceId: writer.spaceId },
        () => deps.prisma.$queryRaw<{ visible: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM koala_practice_chat_visible() p(id)
            WHERE p.id = ${writer.practiceId}) AS visible`,
      );
      return (
        visible &&
        Boolean(
          await runAsSystem("recheck the designated model before its use", () =>
            deps.prisma.organizationModelConnection.findFirst({
              where: {
                id: row.id,
                provider: row.provider,
                modelId: row.modelId,
                forPractices: true,
                organization: { spaces: { some: { id: writer.spaceId, deletingAt: null } } },
              },
              select: { id: true },
            }),
          ),
        )
      );
    };
    const model = await resolvePracticeCompanyModel(deps, writer, row, isCurrent);
    const runtimeModel = koalaRuntimePracticeModel(deps.runtime, model, writer);
    let completed = false;
    return {
      ...runtimeModel,
      async complete(prompt, options) {
        if (!(await isCurrent())) throw new PracticeCompanyModelRevokedError(completed);
        try {
          const result = await runtimeModel.complete(prompt, options);
          completed = true;
          return result;
        } catch (error) {
          if (error instanceof PracticeCompanyModelRevokedError || isModelCredentialRejected(error))
            throw new PracticeCompanyModelRevokedError(completed);
          throw error;
        }
      },
    };
  };
}
