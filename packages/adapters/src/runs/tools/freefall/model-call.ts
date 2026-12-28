import type { Api, Context, Model } from "@earendil-works/pi-ai";
import type { AgentRunModel, AgentRuntime, AgentRuntimeEvent } from "@secondfire/adapter-kit";
import { bestEffort } from "@secondfire/logging";
import { withCloudflareAuth } from "../../../models/endpoints/cloudflare-ai-gateway.js";
import { lowTextTokens } from "../../../runtime/context/context-selection.js";
import { estimatePiImageTokens } from "../../../runtime/pi/pi-image-context.js";
import {
  acceptedReasoningEfforts,
  modelForCompletion,
  resolveRuntimeModel,
  thinkingLevelFor,
} from "../../../runtime/pi/pi-runtime-models.js";
import { reliableModelStream } from "../../../runtime/pi/stream/pi-runtime-stream.js";
import { withoutPiTelemetryContent } from "../../../runtime/pi/usage/pi-telemetry.js";
import { observedPiStream } from "../../../runtime/pi/usage/pi-usage.js";
import { externalProgram } from "./lent-model.js";

type ModelCallInput = { context: Context; maxTokens: number; temperature?: number };
type VisionTarget = NonNullable<ReturnType<typeof visionTarget>>;

/** Room for the reasoning a model does even at its lowest level, on top of the reply limit. */
const REASONING_TOKENS = 2048;

/** One resolved target per session, so parallel calls share a single credential refresh. */
export function visionTarget(config: AgentRunModel) {
  if (externalProgram(config.provider)) return;
  const { models, model, apiKey, credentials } = resolveRuntimeModel(config);
  if (!model?.input.includes("image")) return;
  return {
    config,
    models,
    model: modelForCompletion(model, config.maxTokens),
    apiKey,
    credentials,
  };
}

export function lowestThinkingLevel(model: Model<Api>) {
  // Copilot's Responses models state no effort when off, and then reason at their default.
  const unstated = model.provider === "github-copilot" && model.api === "openai-responses";
  return thinkingLevelFor(
    unstated ? { ...model, thinkingLevelMap: { ...model.thinkingLevelMap, off: null } } : model,
    "off",
  );
}

/**
 * A single reply as text: no tools, continuation, backup model or session record. An empty, cut
 * or failed reply throws, so the caller can never mistake it for a finished one.
 */
export function modelCall(target: VisionTarget, input: ModelCallInput): AgentRuntime["run"] {
  return async function* (request, context) {
    const stop = new AbortController();
    const signal = context?.signal ? AbortSignal.any([context.signal, stop.signal]) : stop.signal;
    const record = request.onUsage;
    // Each call has its own id, so a second attempt at the same record never counts it twice.
    const settle = (event: AgentRuntimeEvent) => {
      if (event.type === "usage" && !event.accounted && record)
        void bestEffort(
          "record Freefall model usage",
          Promise.resolve().then(() => record(event)),
        );
    };
    async function* attempt(model: Model<Api>) {
      const level = lowestThinkingLevel(model);
      const stream = reliableModelStream(
        target.models,
        model,
        input.context,
        withCloudflareAuth(target.config, {
          apiKey: target.apiKey,
          signal,
          maxTokens: input.maxTokens + (level === "off" ? 0 : REASONING_TOKENS),
          ...(level !== "off" && { reasoning: level }),
          ...(!model.reasoning && { temperature: input.temperature }),
        }),
        target.config.maxTokens,
        () => target.credentials?.accessToken ?? target.apiKey,
        (options) =>
          withoutPiTelemetryContent(() =>
            observedPiStream(
              target.models,
              model,
              input.context,
              options,
              settle,
              target.config.callObserver,
              {
                operationKind: request.usageOperationKind ?? "answer",
                userId: context?.userId,
                runId: request.runId,
                billing: request.model.billing,
              },
              {
                recordUsage: record,
                imageTokens: estimatePiImageTokens,
                beforeCall: () => request.beforeModelCall?.(target.config) ?? Promise.resolve(),
              },
            ),
          ),
        target.config.cacheCapabilities?.retentionMode,
      );
      let text = "";
      for await (const event of stream) {
        if (event.type === "text_delta") {
          text += event.delta;
          let read = false;
          try {
            // Not every provider takes an output limit.
            if (lowTextTokens(text) > input.maxTokens) return {};
            yield { type: "text" as const, text: event.delta };
            read = true;
          } finally {
            // Leaving the loop makes the stream deaf, so the provider has to hear it before.
            if (!read) stop.abort();
          }
        } else if (event.type === "error") {
          return text ? {} : { rejected: event.error.errorMessage };
        } else if (event.type === "done") {
          return { complete: event.reason === "stop" && text.trim() !== "" };
        }
      }
      return {};
    }
    try {
      let outcome: { complete?: boolean; rejected?: string } = yield* attempt(target.model);
      const efforts =
        outcome.rejected && !signal.aborted
          ? acceptedReasoningEfforts(target.model, outcome.rejected)
          : undefined;
      if (efforts) {
        // Unless the model takes "none", off would go unstated and mean its default effort.
        const thinkingLevelMap = { ...efforts, off: efforts.off ?? null };
        const narrowed = { ...target.model, thinkingLevelMap };
        outcome = yield* attempt(narrowed);
        if (outcome.complete) target.model = narrowed;
      }
      if (!outcome.complete) throw new Error("The model gave no complete reply");
    } finally {
      stop.abort();
    }
  };
}
