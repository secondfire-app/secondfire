import { randomUUID } from "node:crypto";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { AgentRunRequest, AgentRuntime, AgentRuntimeEvent } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { recordUsage } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { koalaAllowedModels } from "./model-provider-policy.js";
import { applyPiModelCompatibility } from "./runtime/pi/models/pi-model-compat.js";

/**
 * Koala fork, custode della memoria: the model it asks. The cheapest model Koala Gateway admits
 * that the person has connected, by the catalog's price per token; a local model costs nothing.
 * Every call is a run of a runtime built with the Gateway, with no tools, under the keeper's own
 * purpose, so the Gateway records it before anything is sent.
 */
export const KOALA_KEEPER_GATEWAY_PURPOSE = "custode della memoria";
const FAILED = /^(?:I hit a problem:|Unknown model )/i;

type Usage = Extract<AgentRuntimeEvent, { type: "usage" }>;
export type KoalaKeeperRunModel = AgentRunRequest["model"];

let prices: Map<string, number> | undefined;
function catalogPrice(provider: string, id: string) {
  if (provider === "local") return 0;
  prices ??= new Map(
    // The catalog Koala Gateway admits from, with the Koala additions priced like the rest.
    applyPiModelCompatibility(builtinModels())
      .getProviders()
      .flatMap((entry) =>
        entry
          .getModels()
          .map((model) => [
            `${entry.id}/${model.id}`,
            (model.cost?.input ?? Number.POSITIVE_INFINITY) +
              (model.cost?.output ?? Number.POSITIVE_INFINITY),
          ]),
      ),
  );
  return prices.get(`${provider}/${id}`) ?? Number.POSITIVE_INFINITY;
}

/** Admitted models, cheapest first; equal prices keep a fixed order. */
export function koalaModelsByPrice() {
  return koalaAllowedModels()
    .map((entry) => ({
      provider: entry.provider,
      id: entry.id,
      price: catalogPrice(entry.provider, entry.id),
    }))
    .sort(
      (a, b) =>
        a.price - b.price || a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id),
    );
}

export type KoalaKeeperModelDeps = {
  prisma: PrismaClient;
  runtime: AgentRuntime;
  /** The executor's own resolution: provider policy, the person's connection, the key. */
  resolveConnectedModel: (
    scope: { userId: string; spaceId: string },
    provider: string,
    modelId: string,
    registerSecrets?: (values: string[]) => void,
    requireStoredSecret?: boolean,
    thinkingLevel?: string | null,
    credentialId?: string,
  ) => Promise<KoalaKeeperRunModel>;
  /** Tests name the model; production takes the cheapest connected one. */
  candidates?: () => Array<{ provider: string; id: string; credentialId?: string }>;
};

export function koalaKeeperModelResolver(deps: KoalaKeeperModelDeps) {
  return async (scope: { userId: string; spaceId: string }) => {
    const candidates: Array<{ provider: string; id: string; credentialId?: string }> = (
      deps.candidates ?? koalaModelsByPrice
    )();
    for (const candidate of candidates) {
      let model: KoalaKeeperRunModel;
      try {
        model = await deps.resolveConnectedModel(
          scope,
          candidate.provider,
          candidate.id,
          undefined,
          false,
          "off",
          ...(candidate.credentialId ? ([candidate.credentialId] as const) : []),
        );
      } catch {
        continue;
      }
      if (model.provider === "scripted") continue;
      return {
        provider: candidate.provider,
        id: candidate.id,
        complete: (prompt: { system: string; user: string }, signal: AbortSignal) =>
          complete(deps, scope, model, prompt, signal),
      };
    }
    return null;
  };
}

async function complete(
  deps: KoalaKeeperModelDeps,
  scope: { userId: string; spaceId: string },
  model: KoalaKeeperRunModel,
  prompt: { system: string; user: string },
  signal: AbortSignal,
) {
  const id = `koala-memory-keeper:${randomUUID()}`;
  const record = async (event: Usage) => {
    await recordUsage(deps.prisma, event, {
      ...scope,
      operationId: id,
      operationKind: "setup",
    }).catch((error) => getLogger().warn("memory keeper usage not recorded", { error }));
  };
  let streamed = "";
  let final = "";
  try {
    for await (const event of deps.runtime.run(
      {
        botId: "koala-memory-keeper",
        threadId: id,
        runId: id,
        gatewayPurpose: KOALA_KEEPER_GATEWAY_PURPOSE,
        usageOperationKind: "setup",
        onUsage: record,
        prompt: prompt.user,
        instructions: prompt.system,
        history: [],
        // Nothing that acts: the keeper only reads what it is given.
        tools: [],
        model: { ...model, thinkingLevel: "off" },
        allowSilentEmpty: true,
      },
      { operationId: id, traceId: id, ...scope, signal },
    )) {
      if (event.type === "usage" && !event.accounted) await record(event);
      else if (event.type === "text") streamed += event.text;
      else if (event.type === "done" && event.text) final = event.text;
    }
  } finally {
    await deps.runtime.abort(id).catch(() => undefined);
  }
  const text = (final || streamed).trim();
  if (!text || FAILED.test(text)) throw new Error("Il modello non ha risposto");
  return text;
}
