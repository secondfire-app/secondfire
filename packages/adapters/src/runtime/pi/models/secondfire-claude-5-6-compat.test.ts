import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { describe, expect, it } from "vitest";
import { resolveDeploymentModel } from "../../../models/deployment-model.js";
import { subscriptionSignInChoice } from "../../../models/model-selection.js";
import { modelsForRequest, thinkingLevelFor } from "../pi-runtime-models.js";
import { applyPiModelCompatibility } from "./pi-model-compat.js";
import { listPiCatalog } from "./pi-models.js";

function anthropicSuccessStream(): Response {
  const sse = [
    'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_fixture","type":"message","role":"assistant","model":"claude-sonnet-5-6","content":[],"stop_reason":null,"stop_sequence":null,"usage":{"input_tokens":10,"output_tokens":1}}}\n',
    'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n',
    'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Ready"}}\n',
    'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n',
    'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn","stop_sequence":null},"usage":{"output_tokens":2}}\n',
    'event: message_stop\ndata: {"type":"message_stop"}\n',
  ].join("\n");
  return new Response(sse, { headers: { "content-type": "text/event-stream" } });
}

describe("Claude 5.6 defaults and Pi catalog compatibility", () => {
  it("defaults Claude subscription sign-in to Opus 5.6 (low) and Anthropic key deployment to Sonnet 5.6", () => {
    expect(subscriptionSignInChoice("anthropic", "claude-haiku-5-5", null)).toEqual({
      modelId: "claude-opus-5-6",
      thinkingLevel: "low",
    });
    expect(subscriptionSignInChoice("anthropic", undefined, undefined)).toEqual({
      modelId: "claude-opus-5-6",
      thinkingLevel: "low",
    });
    expect(
      resolveDeploymentModel({
        ANTHROPIC_API_KEY: "sk-ant-fixture",
        PI_DEFAULT_PROVIDER: "anthropic",
      }),
    ).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-6",
      key: "sk-ant-fixture",
      configured: true,
      hostCredentials: false,
    });
  });

  it.each([
    ["claude-opus-5-6", "Claude Opus 5.6", { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }],
    [
      "claude-sonnet-5-6",
      "Claude Sonnet 5.6",
      { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    ],
  ] as const)(
    "exposes %s in the catalog and runtime for both API key and Claude subscription OAuth",
    (id, name, cost) => {
      const entries = listPiCatalog().filter(
        (entry) => entry.provider === "anthropic" && entry.id === id,
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        label: name,
        auth: "both",
        images: true,
        reasoning: true,
        thinkingLevels: ["low", "medium", "high", "xhigh", "max"],
        contextWindow: 1_000_000,
        maxTokens: 128_000,
      });

      const apiKeyModel = modelsForRequest(
        { model: { provider: "anthropic", id } },
        "anthropic",
      ).getModel("anthropic", id);
      const oauthModel = modelsForRequest(
        {
          model: {
            provider: "anthropic",
            id,
            oauth: {
              credential: {
                type: "oauth",
                access: "sk-ant-oat-fixture",
                refresh: "refresh-fixture",
                expires: Date.now() + 60_000,
              },
            },
          },
        },
        "anthropic",
      ).getModel("anthropic", id);

      for (const model of [apiKeyModel, oauthModel]) {
        expect(model).toMatchObject({
          id,
          name,
          api: "anthropic-messages",
          provider: "anthropic",
          reasoning: true,
          contextWindow: 1_000_000,
          maxTokens: 128_000,
          cost,
        });
        expect(model?.input).toContain("image");
        expect(getSupportedThinkingLevels(model!)).toEqual([
          "low",
          "medium",
          "high",
          "xhigh",
          "max",
        ]);
        expect(thinkingLevelFor(model!, "off")).toBe("low");
        expect(thinkingLevelFor(model!, "minimal")).toBe("low");
      }
    },
  );

  it("adds each Claude 5.6 model once and keeps native Pi entries when present", () => {
    const appliedTwice = applyPiModelCompatibility(applyPiModelCompatibility(builtinModels()));
    const ids = appliedTwice
      .getProvider("anthropic")!
      .getModels()
      .filter((model) => model.id.endsWith("-5-6"))
      .map((model) => model.id);
    expect(ids).toEqual(["claude-opus-5-6", "claude-sonnet-5-6"]);

    const builtin = builtinModels();
    const anthropic = builtin.getProvider("anthropic")!;
    const opusBase = builtin.getModel("anthropic", "claude-opus-5-5")!;
    const sonnetBase = builtin.getModel("anthropic", "claude-sonnet-5-5")!;
    const nativeOpus = { ...opusBase, id: "claude-opus-5-6", name: "Native Opus 5.6" };
    const providers = new Map<string, typeof anthropic>([
      [anthropic.id, { ...anthropic, getModels: () => [opusBase, sonnetBase, nativeOpus] }],
    ]);
    const fake = {
      getProvider: (id: string) => providers.get(id),
      getProviders: () => [...providers.values()],
      setProvider: (provider: typeof anthropic) => providers.set(provider.id, provider),
      getModel: (provider: string, id: string) =>
        providers
          .get(provider)
          ?.getModels()
          .find((model) => model.id === id),
    } as unknown as Parameters<typeof applyPiModelCompatibility>[0];

    const models = applyPiModelCompatibility(fake);
    expect(models.getModel("anthropic", "claude-opus-5-6")).toBe(nativeOpus);
    expect(models.getModel("anthropic", "claude-sonnet-5-6")?.name).toBe("Claude Sonnet 5.6");
  });

  it.each([
    ["claude-opus-5-6", "sk-ant-oat-fixture", "low"],
    ["claude-opus-5-6", "sk-ant-api-fixture", undefined],
    ["claude-sonnet-5-6", "sk-ant-api-fixture", "medium"],
    ["claude-sonnet-5-6", "sk-ant-api-fixture", undefined],
  ] as const)(
    "sends a 5.6-compatible request payload for %s (reasoning=%s)",
    async (id, apiKey, reasoning) => {
      const models = applyPiModelCompatibility(builtinModels());
      const model = models.getModel("anthropic", id);
      expect(model).toBeDefined();
      if (!model) return;

      let sentBody: Record<string, unknown> | undefined;
      const result = await models
        .streamSimple(
          model,
          {
            systemPrompt: "Fixture instructions.",
            messages: [{ role: "user", content: "Fixture request.", timestamp: 1 }],
          },
          {
            apiKey,
            ...(reasoning ? { reasoning } : {}),
            temperature: 0.7,
            maxRetries: 0,
            fetch: async (_input, init) => {
              sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
              return anthropicSuccessStream();
            },
          },
        )
        .result();

      expect(result.stopReason).toBe("stop");
      expect(sentBody).toBeDefined();
      expect(sentBody?.model).toBe(id);
      // 5.6 rejects disabled/between_tools/budget_tokens thinking, sampling params, and forced tool_choice.
      expect(sentBody?.thinking).toMatchObject({ type: "adaptive" });
      expect((sentBody?.thinking as Record<string, unknown>)?.budget_tokens).toBeUndefined();
      expect(sentBody?.output_config).toMatchObject({ effort: "low" });
      expect(sentBody?.temperature).toBeUndefined();
      expect(sentBody?.top_p).toBeUndefined();
      expect(sentBody?.top_k).toBeUndefined();
      expect(sentBody?.tool_choice).toBeUndefined();
    },
  );
});
