import type { AgentRuntime, SecretStore } from "@rakazo/adapter-kit";
import type { KoalaPracticeModel } from "@rakazo/adapters";
import { koalaRuntimePracticeModel, resolvePracticeCompanyModel } from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";
import { getKoalaPracticeChat, runAsSystem } from "@rakazo/db";

export class PracticeCompanyModelRevokedError extends Error {}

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
      const current = await companyPracticeModel(deps.prisma, writer, writer.practiceId);
      return (
        current?.id === row.id &&
        current.provider === row.provider &&
        current.modelId === row.modelId
      );
    };
    const model = await resolvePracticeCompanyModel(deps, writer, row, isCurrent);
    const runtimeModel = koalaRuntimePracticeModel(deps.runtime, model, writer);
    return {
      ...runtimeModel,
      async complete(prompt, options) {
        if (!(await isCurrent())) throw new PracticeCompanyModelRevokedError();
        return runtimeModel.complete(prompt, options);
      },
    };
  };
}
