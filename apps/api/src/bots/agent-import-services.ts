import {
  companyModelForChoice,
  defaultCatalogModelId,
  mcpStdioRefusal,
  providerCatalogCache,
} from "@rakazo/adapters";
import { canonicalPiProviderId, ModelConnectInputSchema } from "@rakazo/contracts";
import type { createRepos } from "@rakazo/db";
import {
  managedOrganizationId,
  OrganizationAdminRequiredError,
  organizationModelConnectionIn,
  Prisma,
  runAsSystem,
  runAsSystemInTransaction,
  withTransactionRetry,
} from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { isAdmin } from "../auth/admins.js";
import type { createMcpServers } from "../integrations/mcp-servers.js";
import { mcpCredentialRecords, mcpStdioPolicy } from "../integrations/mcp-servers.js";
import { prepareOrganizationModel, writeOrganizationModel } from "../models/company-models.js";
import type { createModelConnector } from "../models/model-credentials.js";
import type { RouterDeps } from "../router.js";
import type { createRoutineAnnouncer } from "../routines/routines.js";
import { assertRoutineSchedule, routineNextRunAt, routineRowData } from "../routines/routines.js";
import type { AgentImportServices } from "./agent-import.js";

export function createAgentImportServices({
  deps,
  repos,
  verifyModelConnection,
  prepareMcpServer,
  insertMcpServer,
  announceRoutine,
}: {
  deps: RouterDeps;
  repos: ReturnType<typeof createRepos>;
  verifyModelConnection: ReturnType<typeof createModelConnector>["verifyModelConnection"];
  prepareMcpServer: ReturnType<typeof createMcpServers>["prepareMcpServer"];
  insertMcpServer: ReturnType<typeof createMcpServers>["insertMcpServer"];
  announceRoutine: ReturnType<typeof createRoutineAnnouncer>;
}) {
  type ImportKey = Awaited<ReturnType<typeof prepareOrganizationModel>>;
  const agentImportServices: AgentImportServices<ImportKey> = {
    prisma: deps.prisma,
    // Serializable so the create-only key check cannot race a connection saved meanwhile.
    createBot: (actor, input) =>
      withTransactionRetry(() =>
        repos.createBot(actor, {
          ...input,
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        }),
      ),
    hasModelConnection: async (actor, provider) =>
      Boolean(
        await runAsSystem("find a company model for an imported agent", () =>
          deps.prisma.organizationModelConnection.findFirst({
            where: { provider, ...organizationModelConnectionIn(actor) },
            select: { id: true },
          }),
        ),
      ),
    mcpCredentialValues: async (actor, server) => {
      const secret = await deps.prisma.secret.findFirst({
        where: { id: server.secretId, spaceId: actor.spaceId, userId: actor.userId },
      });
      if (!secret) return null;
      // A decrypt or parse error can quote the secret, so it is neither rethrown nor logged.
      try {
        return mcpCredentialRecords(
          JSON.parse(await deps.secrets.load(secret.ciphertext, { recordId: secret.id })),
        );
      } catch {
        getLogger().warn("imported mcp server credential could not be read", {
          "mcp.server.id": server.id,
        });
        return null;
      }
    },
    connectedProviders: async (actor, providers) => {
      const rows = await runAsSystem("list the models available for an imported agent", () =>
        deps.prisma.organizationModelConnection.findMany({
          where: organizationModelConnectionIn(actor),
          select: { provider: true },
        }),
      );
      const have = new Set(rows.map((row) => canonicalPiProviderId(row.provider)));
      return new Set(providers.filter((provider) => have.has(canonicalPiProviderId(provider))));
    },
    validateBotModel: async (actor, provider, modelId) => {
      return (await companyModelForChoice(deps.prisma, actor, provider, modelId))
        ? null
        : "Scegli un modello collegato dall’azienda.";
    },
    stdioAllowed: async (actor) => {
      const admin = await isAdmin(deps, actor.userId);
      return (command) => admin && !mcpStdioRefusal(command, mcpStdioPolicy(deps));
    },
    prepareModelKey: async (actor, input, signal) => {
      if (
        !(await runAsSystem("authorize a company model from an agent import", () =>
          managedOrganizationId(deps.prisma, actor),
        ))
      )
        throw new OrganizationAdminRequiredError();
      const connect = ModelConnectInputSchema.parse({ ...input, credentialId: null });
      const { plaintext } = await verifyModelConnection(actor, connect, signal);
      const modelId = input.modelId ?? defaultCatalogModelId(input.provider, plaintext);
      if (!modelId)
        throw new Error(
          "Scegli un modello aziendale nelle impostazioni prima di importare l’agente.",
        );
      return prepareOrganizationModel(
        deps,
        actor,
        { provider: input.provider, modelId, label: input.provider },
        plaintext,
        signal,
      );
    },
    writeModelKey: (tx, actor, key) =>
      runAsSystemInTransaction(tx, "save the company connection chosen for an agent import", () =>
        writeOrganizationModel(tx, actor, key, true),
      ),
    afterModelKey: (provider, secretId) =>
      (deps.providerCatalog ?? providerCatalogCache).invalidate(provider, secretId),
    prepareMcpServer,
    insertMcpServer,
    findBot: async (actor, botId) =>
      (await repos.listBots(actor)).find((bot) => bot.id === botId) ?? null,
    // Read when an import runs, from the settings the routine editor reads.
    get routineTriggers() {
      return {
        messageProviders: deps.messaging?.providers ?? [],
        email: Boolean(deps.env.inboundEmailDomain),
      };
    },
    assertRoutineSchedule,
    routineNextRunAt,
    routineRowData,
    announceRoutine,
    notifyThread: (threadId, seq) => deps.events.notify(threadId, seq),
  };
  return agentImportServices;
}
