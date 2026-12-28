import { SAVED_MODEL_UNAVAILABLE } from "@secondfire/core";
import { expect, it, vi } from "vitest";
import { selectConfiguredModel } from "../../models/model-roles.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { runModelBackups, startRunModel } from "./run-model-start.js";

it("requires a replacement instead of starting a deployment model or backup for an expired bot pin", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2027, 0, 14));
  try {
    const deps = { billingEnabled: false } as ExecutorDeps;
    const run = { id: "run", userId: "user", spaceId: "space", modelPinned: false };
    const selected = selectConfiguredModel({
      override: { modelProvider: "openai", modelId: "gpt-4o", thinkingLevel: null },
      overrideCredential: null,
      main: null,
      defaults: { deployment: { provider: "azure", model: "gpt-4o" } },
    });
    const backups = runModelBackups(deps, run, {}, false, vi.fn());
    const attempt = vi.spyOn(backups, "startOnBackup");
    const result = await startRunModel(deps, run, selected, undefined, backups, vi.fn());
    expect(result.failure?.message).toBe(SAVED_MODEL_UNAVAILABLE);
    expect(attempt).not.toHaveBeenCalled();
  } finally {
    now.mockRestore();
  }
});
