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
  return runAsTenant(actor, async () => {
    const [row] = await prisma.$queryRaw<
      Array<{
        id: string;
        provider: string;
        modelId: string;
        label: string;
        supportsImages: boolean;
      }>
    >`
      SELECT * FROM koala_designated_practice_model(${practiceId})`;
    return row ?? null;
  });
}

export function koalaPracticeChatModelResolver(deps: {
  prisma: PrismaClient;
  secretStore: SecretStore;
  runtime: AgentRuntime;
}): KoalaPracticeChatModelResolver {
  return async (writer) => {
    const row = await companyPracticeModel(deps.prisma, writer, writer.practiceId);
    if (!row) return null;
    const isCurrent = async (expected?: { secretId: string; ciphertext: string }) => {
      const granted = await runAsSystem(
        "check the original reader and paying company for this one practice before its model call",
        () =>
          runAsTenant({ spaceId: writer.spaceId, userId: writer.userId }, async () => {
            const [current] = await deps.prisma.$queryRaw<
              { allowed: boolean }[]
            >`SELECT EXISTS (SELECT 1 FROM koala_designated_practice_model(${writer.practiceId})
        WHERE id=${row.id} AND provider=${row.provider} AND "modelId"=${row.modelId}) AS allowed`;
            return current?.allowed === true;
          }),
      );
      if (!granted || !expected) return granted;
      const [current] = await loadMaterial();
      return current?.secretId === expected.secretId && current.ciphertext === expected.ciphertext;
    };
    const loadMaterial = () =>
      runAsSystem(
        "read the paying connection for the practice already authorized for this reader",
        () =>
          deps.prisma.$queryRaw<{ secretId: string; ciphertext: string }[]>`
        SELECT * FROM koala_practice_model_material(${writer.spaceId},${writer.practiceId},${row.id})`,
      );
    const [material] = await loadMaterial();
    if (!material) return null;
    const model = await resolvePracticeCompanyModel(
      deps,
      writer,
      { ...row, ...material },
      isCurrent,
    );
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
