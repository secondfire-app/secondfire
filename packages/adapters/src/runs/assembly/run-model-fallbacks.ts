// SECONDFIRE: model-grants
import type { AgentRunRequest } from "@secondfire/adapter-kit"; // SECONDFIRE: memory
import type { ModelRoleChoice } from "@secondfire/contracts";
import { modelRoleConnectionId, retiredOpenAIModel } from "@secondfire/contracts"; // SECONDFIRE: model-catalog
import { hasReadCache, loadUsableBotMcpServers, usableMcpServerIn } from "@secondfire/db";
// SECONDFIRE: model-grants
import { pilotBackupModel, pilotEnabled } from "@secondfire/secondfire/runtime";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import type { RunHold } from "../lifecycle/run-attempt.js";
import { toldBackups } from "../tools/freefall/pilot-receivers.js"; // SECONDFIRE: freefall-engine
import type { StartedTurnModel } from "./run-assembly-capabilities.js"; // SECONDFIRE: memory
import type { RunRecords } from "./run-assembly-records.js";

/** Same reach as the MCP connector: usable servers assigned to the bot or shared with every bot. */
async function verbatimMcpServersForRun(
  prisma: ExecutorDeps["prisma"],
  scope: { botId: string; spaceId: string; userId: string },
  policy: RunRecords["policy"],
) {
  if (!prisma.mcpServer?.findMany) return undefined;
  const servers =
    hasReadCache() &&
    typeof prisma.$connect === "function" &&
    typeof loadUsableBotMcpServers === "function"
      ? (await loadUsableBotMcpServers(prisma, scope, policy)).servers
          .filter((server) => server.verbatimResults)
          .map((server) => ({ id: server.id, slug: server.slug }))
      : await prisma.mcpServer.findMany({
          where: {
            verbatimResults: true,
            AND: [
              await usableMcpServerIn(prisma, scope, policy),
              { OR: [{ allBots: true }, { assignments: { some: { botId: scope.botId } } }] },
            ],
          },
          select: { id: true, slug: true },
        });
  if (!servers?.length) return undefined;
  return { ids: servers.map((server) => server.id), slugs: servers.map((server) => server.slug) };
}

export async function loadModelFallbacks(
  hold: RunHold,
  parts: {
    records: RunRecords;
    model: StartedTurnModel;
    capabilities: { mainRunModel: AgentRunRequest["model"] }; // SECONDFIRE: memory
  },
) {
  const { deps, run } = hold;
  const { bot } = parts.records;
  const { backups, runModelId, runModelProvider } = parts.model;
  const { mainRunModel } = parts.capabilities;
  const [verbatimMcpServers, candidates] = await Promise.all([
    verbatimMcpServersForRun(
      deps.prisma,
      {
        botId: bot.id,
        spaceId: run.spaceId,
        userId: run.userId,
      },
      parts.records.policy,
    ),
    backups.load().then((all) => toldBackups(hold, all)), // SECONDFIRE: freefall-engine
  ]);
  // The running model is not its own backup, unless another account serves it.
  // SECONDFIRE: model-grants
  const companyBackup =
    pilotEnabled() && runModelProvider === "local" && !mainRunModel.connectionId
      ? pilotBackupModel(runModelId)
      : undefined;
  const companyChoices: ModelRoleChoice[] = companyBackup
    ? [{ provider: "local", modelId: companyBackup }]
    : [];
  const fallbackModels = [...companyChoices, ...candidates].filter(
    (candidate) =>
      !retiredOpenAIModel(candidate.provider, candidate.modelId) && // SECONDFIRE: model-catalog
      !backups.unavailable.has(candidate) &&
      (candidate.provider !== runModelProvider ||
        candidate.modelId !== runModelId ||
        (modelRoleConnectionId(candidate) !== undefined &&
          modelRoleConnectionId(candidate) !== mainRunModel.connectionId)),
  );
  const fallbackKey = (provider: string, modelId: string, credentialId?: string | null) =>
    JSON.stringify([provider, modelId, credentialId ?? null]);
  const fallbackModelKeys = new Set(
    fallbackModels.map((candidate) =>
      fallbackKey(candidate.provider, candidate.modelId, modelRoleConnectionId(candidate)),
    ),
  );
  const fallbackModelIds = new Set(
    fallbackModels.map((candidate) => fallbackKey(candidate.provider, candidate.modelId)),
  );
  // Provider kind and model id only: custom endpoints are identified by kind, never host.
  const activeModel = { "model.provider": runModelProvider, "model.id": runModelId };
  return {
    verbatimMcpServers,
    fallbackModels,
    fallbackKey,
    fallbackModelKeys,
    fallbackModelIds,
    activeModel,
  };
}
