import type {
  AgentRunModel,
  AgentRunRequest,
  SecretStore,
  SemanticMemoryProvider,
} from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { appliedModelRole, runAsSystem } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { selectedOrganizationModelConnection } from "../../models/model-roles.js";
import { parseModelSecret } from "../../models/model-secret.js";
import type { ModelLocation } from "../../models/secondfire-model-location.js";
import {
  memoryTurnLocation,
  reservedMemoryRecallEnabled,
} from "../../providers/memory/arkbrain/arkbrain-location.js";
import { spaceMemoryConnection } from "../../providers/memory/arkbrain/organization-memory.js";
import type { RunHold } from "../lifecycle/run-attempt.js";
import { resolvedModelRunFields } from "../turn/run-model.js";
import type { StartedTurnModel } from "./run-assembly-capabilities.js";
import type { ConnectedRun, RunRecords, SavedTurn } from "./run-assembly-records.js";
import { loadModelFallbacks } from "./run-model-fallbacks.js";

export function mainTurnModel(saved: SavedTurn, model: StartedTurnModel): AgentRunRequest["model"] {
  const { runModelProvider, runModelId, credential, resolved, thinkingLevel } = model;
  return (
    saved.pinnedTurnModels?.main ?? {
      provider: runModelProvider,
      id: runModelId,
      ...(credential ? { connectionId: credential.id } : {}),
      fixedPersonalConnection: resolved.fixedPersonalConnection,
      ...resolvedModelRunFields(resolved, thinkingLevel),
    }
  );
}

function organizationMemoryProvider(provider?: SemanticMemoryProvider | null) {
  return provider?.describe().capabilities.privateMemberScope === true;
}

async function memoryModelLocation(
  deps: { prisma: PrismaClient; secretStore: Pick<SecretStore, "load"> },
  actor: { spaceId: string; userId: string },
  model: Pick<AgentRunModel, "id" | "provider" | "connectionId">,
): Promise<ModelLocation> {
  if (!model.connectionId) return "external";
  const row = await selectedOrganizationModelConnection(
    deps.prisma,
    actor,
    model.connectionId,
    model.provider,
    model.id,
  );
  if (!row) return "external";
  const secret = parseModelSecret(await deps.secretStore.load(row.ciphertext, row.secretId));
  return secret.kind === "openai_compatible" ? (secret.modelLocation ?? "external") : "external";
}

export async function permitRestrictedMemoryModel(
  deps: Parameters<typeof memoryModelLocation>[0],
  actor: Parameters<typeof memoryModelLocation>[1],
  model: AgentRunModel,
  turnLocation?: ModelLocation,
) {
  if (turnLocation !== "local" && turnLocation !== "enclave") return false;
  if ((await memoryModelLocation(deps, actor, model)) !== turnLocation) return false;
  if (turnLocation === "local") return true;
  const connection = await spaceMemoryConnection(deps.prisma, actor.spaceId);
  return connection?.status === "active" && connection.settings.enclave_allowed === true;
}

async function prepareOrganizationMemoryTurn(
  hold: RunHold,
  parts: Omit<Parameters<typeof loadModelFallbacks>[1], "capabilities"> & { saved: SavedTurn },
) {
  const { deps, run } = hold;
  const { saved, model, records } = parts;
  const mainRunModel = mainTurnModel(saved, model);
  const fallbacks = await loadModelFallbacks(hold, {
    records,
    model,
    capabilities: { mainRunModel },
  });

  const location = (provider: string, id: string, connectionId?: string) =>
    memoryModelLocation(deps, run, { provider, id, connectionId });

  let modelLocation =
    reservedMemoryRecallEnabled &&
    (run.trigger === "user" || run.trigger === "follow_up") &&
    !records.nonOwnerChatRun &&
    !records.channelId &&
    !records.conversationThread.externalConversationId
      ? await memoryTurnLocation({
          main: () => location(mainRunModel.provider, mainRunModel.id, mainRunModel.connectionId),
          pinnedComputer: saved.pinnedTurnModels?.computer,
          backups: fallbacks.fallbackModels,
          computer: () => appliedModelRole(deps.prisma, run, "computer"),
          location,
          resumed: Boolean(saved.storedTurnCheckpoint),
        })
      : "external";

  const [blocks] = await runAsSystem(
    "read memory level blocks for the current model",
    () =>
      deps.prisma.$queryRaw<{ blocked: boolean; public_blocked: boolean; enclave: boolean }[]>`
      SELECT count(*) > 0 AS blocked, coalesce(bool_or(b.level = 'pubblico'), false) AS public_blocked,
        EXISTS (
          SELECT 1 FROM spaces s JOIN secondfire_organization_memory_connections c ON c.organization_id = s."organizationId"
          WHERE s.id = ${run.spaceId} AND c.status = 'active' AND c.settings->>'enclave_allowed' = 'true'
        ) AS enclave
      FROM secondfire_model_level_blocks b WHERE b.space_id = ${run.spaceId}
    `,
  );
  if (modelLocation === "enclave" && !blocks?.enclave) modelLocation = "external";
  return {
    fallbacks,
    modelLocation,
    hideNotes: modelLocation !== "local" && blocks?.blocked === true,
    hideSemanticMemory: modelLocation !== "local" && blocks?.public_blocked === true,
  };
}

const organizationMemoryNoteTools = [
  "remember",
  "delete_shared_memory",
  "read_memory_archive",
  "suggest_team_learning",
  "save_memory",
];

export function organizationMemoryDisabledTools(
  disabled: readonly string[] | undefined,
  connected: Pick<ConnectedRun, "memoryTurn">,
  unavailable?: boolean,
) {
  const hideNotes = unavailable || connected.memoryTurn?.hideNotes;
  if (!hideNotes) return disabled;
  return [...(disabled ?? []), ...organizationMemoryNoteTools];
}

export async function startOrganizationMemoryModel(
  startTurnModel: () => Promise<StartedTurnModel | undefined>,
  hold: RunHold,
  parts: { saved: SavedTurn; records: RunRecords },
) {
  if (!organizationMemoryProvider(parts.records.configuredMemory?.provider)) return;
  const model = await startTurnModel();
  // The turn waits for this write much later; a failure until then must not go unobserved.
  if (model) void bestEffort("record the turn model", model.recordModelWrite);
  return model
    ? { model, memoryTurn: await prepareOrganizationMemoryTurn(hold, { ...parts, model }) }
    : { model };
}

export type OrganizationMemoryTurn = Awaited<ReturnType<typeof prepareOrganizationMemoryTurn>>;
