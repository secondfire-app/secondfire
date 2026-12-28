import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import type { AgentRunRequest } from "@secondfire/adapter-kit";
import { normalizeRunError } from "@secondfire/core";
import { describe, expect, it, vi } from "vitest";
import { turnCheckpointModelResolver } from "../../../computers/computer-model-settings.js";
import {
  deploymentModelProviders,
  matchingAdminDeploymentModel,
} from "../../../models/deployment-model.js";
import { deploymentModelRole, selectConfiguredModel } from "../../../models/model-roles.js";
import { runModelChoice } from "../../../models/model-selection.js";
import { PiAgentRuntime } from "../pi-runtime.js";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import { computerTarget } from "../tools/pi-runtime-computer-mode.js";
import { listAvailablePiCatalog } from "./pi-catalog-availability.js";
import { listPiCatalog, offeredCatalog } from "./pi-models.js";

describe("saved model compatibility", () => {
  it("keeps a saved OpenAI snapshot runnable only before shutdown", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 14) - 1);
    try {
      const choice = { provider: "openai", id: "gpt-4.1-mini-2025-04-14" };
      expect(offeredCatalog(listPiCatalog())).not.toContainEqual(expect.objectContaining(choice));
      expect(resolveRuntimeModel(choice).model).toMatchObject(choice);
      now.mockReturnValue(Date.UTC(2027, 0, 14));
      expect(resolveRuntimeModel(choice).model).toBeUndefined();
      expect(resolveRuntimeModel({ provider: "azure", id: "gpt-4o" }).model?.id).toBe("gpt-4o");
    } finally {
      now.mockRestore();
    }
  });
  it.each(["oauth", "api_key"] as const)("offers both native Claude models with %s", (auth) => {
    const ids = offeredCatalog(listAvailablePiCatalog({ anthropic: auth }))
      .filter((entry) => entry.provider === "anthropic")
      .map((entry) => entry.id);
    for (const id of ["claude-opus-5-6", "claude-sonnet-5-6"])
      expect(builtinModels().getModel("anthropic", id)).toBeDefined();
    expect(ids).toEqual(expect.arrayContaining(["claude-opus-5-6", "claude-sonnet-5-6"]));
  });

  it.each([
    ["anthropic", "claude-sonnet-4-5"],
    ["anthropic", "claude-sonnet-4-5-20250929"],
    ["openai", "gpt-5"],
    ["openai", "o3"],
    ["openrouter", "google/gemini-2.5-pro"],
    ["amazon-bedrock", "anthropic.claude-fable-5-2"],
    ["huggingface", "thinkingmachines/Inkling-Small"],
    ["opencode", "subq-savant-1.4-free"],
    ["opencode-go", "subq-savant-1.4-free"],
    ["openrouter", "scaledown/toolcall-fast:free"],
    ["vercel-ai-gateway", "moonshotai/kimi-k2.7-code"],
  ])("keeps %s/%s only for saved selections", (provider, id) => {
    const catalog = listPiCatalog();
    const card = expect.objectContaining({ provider, id });
    expect(offeredCatalog(catalog)).not.toContainEqual(card);
    expect(offeredCatalog(catalog, new Set([`${provider}:${id}`]))).toContainEqual(card);
    expect(resolveRuntimeModel({ provider, id }).model).toMatchObject({ provider, id });
  });

  it.each([false, true])("keeps the original bot or routine model (pinned %s)", (modelPinned) => {
    const saved = { modelProvider: "anthropic", modelId: "claude-sonnet-4-5", thinkingLevel: null };
    const other = { ...saved, modelId: "claude-sonnet-5-6" };
    const choice = runModelChoice(
      { ...(modelPinned ? saved : other), modelPinned },
      modelPinned ? other : saved,
    );
    expect(
      resolveRuntimeModel({ provider: choice.modelProvider!, id: choice.modelId! }).model?.id,
    ).toBe(saved.modelId);
  });

  it("keeps a retired admin default for everyone without offering it as a new choice", () => {
    const provider = "openrouter";
    const modelId = "scaledown/toolcall-fast:free";
    const settings = {
      deploymentModelProvider: provider,
      deploymentModelId: modelId,
      deploymentModelCredentialCipher: "fixture",
    };
    const deployment = { provider, model: "anthropic/claude-haiku-5.5" };
    expect(deploymentModelRole("main", { settings, deployment }).primary).toEqual({
      provider,
      modelId,
    });
    expect(matchingAdminDeploymentModel(settings, provider, modelId)?.cipher).toBe("fixture");
    const picker = deploymentModelProviders().find((entry) => entry.id === provider);
    expect(picker?.models.map((entry) => entry.id)).not.toContain(modelId);
  });

  it("retains the organization connection and the saved model instead of the deployment default", () => {
    const selected = selectConfiguredModel({
      main: {
        provider: "anthropic",
        modelId: "claude-sonnet-4-5",
        credential: null,
        organizationConnectionId: "shared",
      },
      override: null,
      overrideCredential: null,
      defaults: {
        settings: null,
        deployment: { provider: "anthropic", model: "claude-sonnet-5-6" },
      },
    });
    expect(selected.connectionId).toBe("organization:shared");
    expect(resolveRuntimeModel({ provider: selected.provider!, id: selected.id! }).model?.id).toBe(
      "claude-sonnet-4-5",
    );
  });

  it("resumes computer use on the saved card and refuses another connection", async () => {
    const main = { provider: "openai", id: "gpt-5", connectionId: "main", apiKey: "fixture" };
    const computer = {
      provider: "anthropic",
      id: "claude-sonnet-4-5",
      connectionId: "screen",
      auth: "api-key",
    };
    const blob = JSON.stringify({
      version: 1,
      provider: main.provider,
      model: main.id,
      systemPrompt: "",
      pendingToolCallId: "tool",
      messages: [],
      computerMode: {
        version: 1,
        mode: "computer",
        main: {
          provider: main.provider,
          id: main.id,
          connectionId: main.connectionId,
          auth: "api-key",
        },
        computer,
      },
    });
    const resolve = turnCheckpointModelResolver(blob, main, async (provider, id, connectionId) => ({
      provider,
      id,
      connectionId,
      apiKey: "fixture",
    }));
    const config = await resolve!(computer.provider, computer.id, computer.connectionId);
    expect(computerTarget(config).model.id).toBe(computer.id);
    await expect(resolve!(computer.provider, computer.id, "other")).rejects.toThrow(/pinned/);
  });

  it.each(["gemini-3.5-flash", "gemini-3.8-flash"])(
    "switches Google's standard rates for %s at the January boundary without a restart",
    (id) => {
      const card = resolveRuntimeModel({ provider: "google", id }).model!;
      const clock = vi.spyOn(Date, "now");
      try {
        clock.mockReturnValue(Date.UTC(2027, 0, 1) - 1);
        expect(card.cost).toMatchObject({ input: 0.75, output: 3.75, cacheRead: 0.075 });
        clock.mockReturnValue(Date.UTC(2027, 0, 1));
        expect(card.cost).toMatchObject({ input: 1.5, output: 7.5, cacheRead: 0.15 });
      } finally {
        clock.mockRestore();
      }
    },
  );

  it("fails an unresolved turn before emitting any text or completion", async () => {
    const runtime = new PiAgentRuntime({});
    const events = runtime.run({
      runId: "missing",
      model: { provider: "anthropic", id: "missing-model" },
    } as AgentRunRequest);
    const first = events.next();
    await expect(first).rejects.toThrow("Choose another model");
    const error = await first.catch((reason: Error) => reason.message);
    expect(normalizeRunError(String(error))).toMatchObject({ summary: error, recovery: "model" });
  });
});
