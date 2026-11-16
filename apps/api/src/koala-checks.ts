import type { AgentRuntime, MemoryStore, SecretStore } from "@rakazo/adapter-kit";
import type { createRunExecutor } from "@rakazo/adapters";
import { createKoalaChecks, koalaCheckModelResolver } from "@rakazo/adapters";
import type { PrismaClient } from "@rakazo/db";

/** Koala fork: the checks service with the model a chat with the agent would use. */
export function createAppKoalaChecks(deps: {
  prisma: PrismaClient;
  secrets: Pick<SecretStore, "load">;
  runtime: AgentRuntime;
  memory: MemoryStore;
  executor: Pick<ReturnType<typeof createRunExecutor>, "resolveModel" | "resolveConnectedModel">;
}) {
  return createKoalaChecks({
    prisma: deps.prisma,
    memory: deps.memory,
    runtime: deps.runtime,
    recoverOnStart: true,
    resolveModel: koalaCheckModelResolver({
      prisma: deps.prisma,
      secretStore: deps.secrets,
      resolveModel: deps.executor.resolveModel,
      resolveConnectedModel: deps.executor.resolveConnectedModel,
    }),
  });
}
