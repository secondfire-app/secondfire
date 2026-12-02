import { afterEach, expect, it, vi } from "vitest";
import { testCompanyModelRow } from "../../koala-access-executor.test-support.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveConnectedModelKey } from "./run-model.js";

const scope = { userId: "fixture-user", spaceId: "fixture-space" };
const provider = "openai-codex";
const modelId = "gpt-6.1-terra";
const companyId = "organization:fixture-company-model";

function fixture() {
  const grant = testCompanyModelRow(scope, { provider, modelId });
  const read = vi.fn(async () => [
    { slug: modelId, reasoningEfforts: [], supportsImages: false, supportsFastTier: false },
  ]);
  const load = vi.fn(async () =>
    JSON.stringify({
      type: "oauth",
      access: "access-inventato",
      refresh: "rinnovo-inventato",
      accountId: "abbonamento-azienda",
      expires: Date.now() + 3_600_000,
    }),
  );
  const deps = {
    prisma: { organizationModelConnection: grant },
    secretStore: { load },
    codexCatalog: { read },
  } as unknown as ExecutorDeps;
  return { deps, load, read };
}

afterEach(() => vi.unstubAllEnvs());

it("reads the live catalog of the company connection holding the named grant", async () => {
  vi.stubEnv("KOALA_MODEL_PROVIDERS", "openai-codex:oauth");
  vi.stubEnv("KOALA_MODEL_IDS", modelId);
  const { deps, read } = fixture();
  await expect(
    resolveConnectedModelKey(deps, scope, provider, modelId, undefined, true, companyId),
  ).resolves.toMatchObject({ resolved: { connectionId: companyId, acceptsImages: false } });
  expect(read).toHaveBeenCalledWith(
    companyId,
    expect.objectContaining({ accountId: "abbonamento-azienda" }),
    expect.anything(),
  );
});

it("refuses a personal connection before opening its key or probing its account catalog", async () => {
  const { deps, load, read } = fixture();
  await expect(
    resolveConnectedModelKey(deps, scope, provider, modelId, undefined, true, "fixture-personal"),
  ).rejects.toThrow("Seleziona un modello collegato dall’azienda.");
  expect(load).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it("refuses a run on a stored connection to a provider the allowlist leaves out", async () => {
  vi.stubEnv("RAKAZO_MODEL_PROVIDER_ALLOWLIST", "openrouter");
  const { deps, load, read } = fixture();
  await expect(
    resolveConnectedModelKey(deps, scope, provider, modelId, undefined, true, companyId),
  ).rejects.toThrow("This model provider is not allowed on this server.");
  expect(load).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});
