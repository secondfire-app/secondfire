import type { AgentRunRequest, SemanticMemoryProvider } from "@rakazo/adapter-kit";
import { modelRoleConnectionId } from "@rakazo/contracts";
import { runAsSystem } from "@rakazo/db";
import { gatewayRouteLocation } from "@rakazo/koala-pilot/runtime";
import type { ModelLocation } from "../../models/koala-model-location.js";
import { selectedOrganizationModelConnection } from "../../models/model-roles.js";
import { parseModelSecret } from "../../models/model-secret.js";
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

  async function location(
    provider: string,
    modelId: string,
    connectionId?: string,
  ): Promise<ModelLocation> {
    if (!connectionId) return provider === "local" ? gatewayRouteLocation(modelId) : "external";
    const row = await selectedOrganizationModelConnection(
      deps.prisma,
      run,
      connectionId,
      provider,
      modelId,
    );
    if (!row) return "external";
    const secret = parseModelSecret(await deps.secretStore.load(row.ciphertext, row.secretId));
    return secret && "modelLocation" in secret ? (secret.modelLocation ?? "external") : "external";
  }

  let modelLocation: ModelLocation = "external";
  try {
    const main =
      "modelLocation" in model.resolved
        ? (model.resolved.modelLocation ?? "external")
        : await location(mainRunModel.provider, mainRunModel.id, mainRunModel.connectionId);
    const backups = await Promise.all(
      fallbacks.fallbackModels.map((fallback) =>
        location(fallback.provider, fallback.modelId, modelRoleConnectionId(fallback)),
      ),
    );
    const computer = saved.pinnedTurnModels?.computer;
    const computerLocation = computer
      ? await location(computer.provider, computer.id, computer.connectionId)
      : main;
    if (
      !saved.storedTurnCheckpoint &&
      backups.every((backup) => backup === main) &&
      computerLocation === main
    )
      modelLocation = main;
  } catch {
    // An unreadable declaration cannot grant access to more sensitive memory.
  }

  const [blocks] = await runAsSystem(
    "read memory level blocks for the current model",
    () =>
      deps.prisma.$queryRaw<{ blocked: boolean; public_blocked: boolean; enclave: boolean }[]>`
      SELECT count(*) > 0 AS blocked, coalesce(bool_or(b.level = 'pubblico'), false) AS public_blocked,
        EXISTS (
          SELECT 1 FROM spaces s JOIN koala_organization_memory_connections c ON c.organization_id = s."organizationId"
          WHERE s.id = ${run.spaceId} AND c.settings->>'enclave_allowed' = 'true'
        ) AS enclave
      FROM koala_model_level_blocks b WHERE b.space_id = ${run.spaceId}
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
];

export function organizationMemoryDisabledTools(
  disabled: readonly string[] | undefined,
  connected: Pick<ConnectedRun, "memoryTurn" | "semanticMemory">,
) {
  const hideNotes = connected.memoryTurn?.hideNotes;
  const readOnly = connected.semanticMemory?.describe().capabilities.readOnly;
  if (!hideNotes && !readOnly) return disabled;
  return [
    ...(disabled ?? []),
    ...(hideNotes ? organizationMemoryNoteTools : []),
    ...(readOnly ? ["save_memory"] : []),
  ];
}

export async function startOrganizationMemoryModel(
  startTurnModel: () => Promise<StartedTurnModel | undefined>,
  hold: RunHold,
  parts: { saved: SavedTurn; records: RunRecords },
) {
  if (!organizationMemoryProvider(parts.records.configuredMemory?.provider)) return;
  const model = await startTurnModel();
  return model
    ? { model, memoryTurn: await prepareOrganizationMemoryTurn(hold, { ...parts, model }) }
    : { model };
}

export type OrganizationMemoryTurn = Awaited<ReturnType<typeof prepareOrganizationMemoryTurn>>;
