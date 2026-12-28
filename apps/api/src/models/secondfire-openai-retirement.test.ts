import { retiredOpenAIModel } from "@secondfire/contracts";
import { afterEach, expect, it, vi } from "vitest";
import { assertNewModel, selectableModels } from "./secondfire-openai-retirement.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it("preserves direct saved picks until January 14 without offering them or hiding Azure", () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 14) - 1);
  const old = { provider: "openai", id: "gpt-4o", label: "GPT-4o", billing: "API" };
  const current = { ...old, id: "gpt-6-luna", label: "GPT-6 Luna" };
  const azure = { ...old, provider: "azure" };
  expect(selectableModels([old, current, azure])).toEqual([
    { ...current, retiringModels: ["GPT-4o"] },
    azure,
  ]);
  expect(() => assertNewModel(old.provider, old.id)).toThrow(/Choose another model/);
  expect(retiredOpenAIModel(old.provider, old.id)).toBe(false);
  now.mockReturnValue(Date.UTC(2027, 0, 14));
  expect(retiredOpenAIModel(old.provider, old.id)).toBe(true);
  expect(retiredOpenAIModel("openai", "gpt-4.1-mini-2025-04-14")).toBe(true);
  expect(retiredOpenAIModel("azure", old.id)).toBe(false);
  expect(retiredOpenAIModel("openrouter", "openai/gpt-4o")).toBe(false);
});
