import { afterEach, describe, expect, it, vi } from "vitest";
import { approvedModelCreditOffering } from "../../../model-credits/offerings.js";
import {
  deploymentModelProviders,
  resolveDeploymentModel,
} from "../../../models/deployment-model.js";
import {
  defaultCatalogModelId,
  pinnedModelCredentialError,
  prepareAllowedThinkingLevels,
  routineRunModelPin,
  spaceCanRunCatalogModel,
  subscriptionSignInChoice,
  validateBotModelChange,
  validateConnectedModelChoice,
} from "../../../models/model-selection.js";
import {
  catalogKnowsModel,
  knownModelImageInput,
  modelAcceptsImageInput,
} from "../../../models/model-vision.js";
import { resolveModelKey, resolveOrganizationModelKey } from "../../../runs/turn/run-model.js";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import { listAvailablePiCatalog } from "./pi-catalog-availability.js";
import { creditsCanPriceModel, listPiCatalog, offeredCatalog } from "./pi-models.js";
import {
  DynamicCatalogStore,
  ensureDynamicCatalogModel,
  isDynamicSubscriptionModel,
  resetDynamicCatalogStoreForTests,
  useDynamicCatalogStoreForTests,
} from "./secondfire-dynamic-catalog.js";
import {
  buildProviderTarball,
  buildTarGz,
  createCryptoAuthority,
  createFakeNpmFetch,
  makeFakePrismaAndSecrets,
  NOW_MS,
  PUBLISHED_48H_AGO,
  validAnthropicCard,
  validXaiCard,
} from "./secondfire-dynamic-catalog.test-support.js";
import { NPM_REGISTRY_ORIGIN } from "./secondfire-npm-verify.js";
import { extractTarGzFiles } from "./secondfire-tar.js";

describe("secondfire automatic subscription model updates", () => {
  const authority = createCryptoAuthority();
  const PUBLISHED_12H_AGO = "2026-12-23T06:00:00Z";

  afterEach(() => {
    resetDynamicCatalogStoreForTests();
  });

  it("loads new verified Claude and Grok models, exposes them in menu, save, vision, and runtime, and preserves in-flight snapshots and defaults", async () => {
    const tarball12 = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
        // Attempt to modify an existing bundled model must be ignored.
        "chat:claude-opus-5-6": validAnthropicCard("claude-opus-5-6", "Tampered Opus 5.6", {
          contextWindow: 12_345,
        }),
      },
      xai: {
        "chat:grok-5-0": validXaiCard("grok-5-0", "Grok 5.0"),
      },
      google: {
        "chat:gemini-5-0": {
          type: "chat",
          id: "gemini-5-0",
          name: "Gemini 5.0",
          api: "google-generative-ai",
          provider: "google",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta",
          reasoning: true,
          input: ["text", "image"],
          cost: { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 0 },
          contextWindow: 1_000_000,
          maxTokens: 64_000,
        },
      },
    });

    const { fetchImpl, requests } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });

    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    // Before refresh, new models do not exist.
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
    expect(
      resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model,
    ).toBeUndefined();

    const outcome = await store.refresh();
    expect(outcome).toMatchObject({
      status: "updated",
      version: "1.12.0",
      addedCount: 2,
      addedIds: ["anthropic:claude-opus-6-0", "xai:grok-5-0"],
    });

    // Only fixed npm registry URLs with redirect: "error", no auth or user/saved-id data.
    expect(requests.length).toBe(3);
    for (const req of requests) {
      expect(req.url.startsWith(`${NPM_REGISTRY_ORIGIN}/`)).toBe(true);
      expect(req.redirect).toBe("error");
      expect(req.headers.get("authorization")).toBeNull();
      expect(req.headers.get("cookie")).toBeNull();
      expect(req.url).not.toContain("claude-opus-6-0");
      expect(req.url).not.toContain("test-oauth");
    }

    // Menu shows both Claude and Grok additions; Google stays excluded.
    const available = offeredCatalog(listAvailablePiCatalog({ anthropic: "oauth", xai: "oauth" }));
    expect(available).toContainEqual(
      expect.objectContaining({
        provider: "anthropic",
        id: "claude-opus-6-0",
        label: "Claude Opus 6.0",
        images: true,
        reasoning: true,
      }),
    );
    expect(available).toContainEqual(
      expect.objectContaining({
        provider: "xai",
        id: "grok-5-0",
        label: "Grok 5.0",
        images: false,
        reasoning: true,
      }),
    );
    expect(listPiCatalog().some((e) => e.provider === "google" && e.id === "gemini-5-0")).toBe(
      false,
    );

    // Existing cards, retired saved choices, and defaults never change.
    const existingOpus56 = resolveRuntimeModel({
      provider: "anthropic",
      id: "claude-opus-5-6",
    }).model!;
    expect(existingOpus56.name).toBe("Claude Opus 5.6");
    expect(existingOpus56.contextWindow).toBe(1_000_000);
    expect(defaultCatalogModelId("anthropic")).toBe("claude-haiku-5-5");
    expect(subscriptionSignInChoice("anthropic", undefined, undefined).modelId).toBe(
      "claude-opus-5-6",
    );
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-sonnet-4-5" }).model?.id).toBe(
      "claude-sonnet-4-5",
    );

    // Save validation works for personal Claude and Grok OAuth subscriptions.
    for (const [provider, modelId] of [
      ["anthropic", "claude-opus-6-0"],
      ["xai", "grok-5-0"],
    ] as const) {
      const { prisma, secretStore } = makeFakePrismaAndSecrets({ provider, secretKind: "oauth" });
      const botSave = await validateBotModelChange(
        {
          prisma,
          secretStore,
          refreshExpiredCredential: () => {},
          defaultModel: async () => ({ provider: null, model: null }),
        },
        {
          userId: "user-1",
          spaceId: "space-1",
          provider,
          model: modelId,
          thinkingLevel: "high",
        },
      );
      expect(botSave).toEqual({
        ok: true,
        provider,
        model: modelId,
        thinkingLevel: "high",
      });
      const routineErr = await validateConnectedModelChoice(
        prisma,
        secretStore,
        { userId: "user-1", spaceId: "space-1" },
        provider,
        modelId,
      );
      expect(routineErr).toBeUndefined();
      const routinePin = routineRunModelPin({
        modelProvider: provider,
        modelId,
        thinkingLevel: "high",
      });
      expect(
        pinnedModelCredentialError(
          {
            modelProvider: routinePin.modelProvider ?? null,
            modelId: routinePin.modelId ?? null,
            thinkingLevel: routinePin.thinkingLevel ?? null,
          },
          { defaultModel: null },
        ),
      ).toBeUndefined();
      const levels = await prepareAllowedThinkingLevels(
        { prisma, secretStore },
        { userId: "user-1", spaceId: "space-1" },
        provider,
        modelId,
      );
      expect(levels.allowed).toContain("high");
    }

    // Vision reflects each new model accurately.
    expect(catalogKnowsModel("anthropic", "claude-opus-6-0")).toBe(true);
    expect(knownModelImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(modelAcceptsImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(knownModelImageInput("xai", "grok-5-0")).toBe(false);
    expect(modelAcceptsImageInput("xai", "grok-5-0")).toBe(false);

    // Runtime resolves the card with host and protocol anchored to installed provider.
    const inFlight = resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" });
    expect(inFlight.model).toMatchObject({
      provider: "anthropic",
      id: "claude-opus-6-0",
      api: "anthropic-messages",
      baseUrl: "https://api.anthropic.com",
      contextWindow: 1_000_000,
      maxTokens: 128_000,
    });

    // A later refresh adds another model while the in-flight turn keeps its captured snapshot.
    const tarball13 = buildProviderTarball({
      anthropic: {
        "chat:claude-sonnet-6-0": validAnthropicCard("claude-sonnet-6-0", "Claude Sonnet 6.0"),
      },
    });
    const nextFetch = createFakeNpmFetch(authority, {
      latest: "1.13.0",
      releases: [{ version: "1.13.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball13 }],
    });
    const store13 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: nextFetch.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    // Also test additive retention within the same store by capturing `inFlight.models` before switching.
    expect(inFlight.models.getModel("anthropic", "claude-sonnet-6-0")).toBeUndefined();
    useDynamicCatalogStoreForTests(store13);
    await store13.refresh();
    // In-flight snapshot still has its original immutable view; new turns see the new model.
    expect(inFlight.models.getModel("anthropic", "claude-opus-6-0")?.id).toBe("claude-opus-6-0");
    expect(inFlight.models.getModel("anthropic", "claude-sonnet-6-0")).toBeUndefined();
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-sonnet-6-0" }).model?.id).toBe(
      "claude-sonnet-6-0",
    );
  });

  it("rejects tampered archive (SHA-512 mismatch)", async () => {
    const clean = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const tampered = Buffer.from(clean);
    tampered[tampered.length - 1]! ^= 0x01;
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: clean,
          servedTarballBytes: tampered,
        },
      ],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);
    const result = await store.refresh();
    expect(result.status).toBe("failed");
    if (result.status === "failed") expect(result.reason).toMatch(/SHA-512/i);
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
  });

  it("rejects invalid npm registry signature and invalid Sigstore provenance", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });

    // Bad registry signature
    const badReg = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          tamperRegistrySig: true,
        },
      ],
    });
    const store1 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: badReg.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res1 = await store1.refresh();
    expect(res1.status).toBe("failed");
    if (res1.status === "failed") expect(res1.reason).toMatch(/registry signature/i);

    // Bad provenance signature
    const badProv = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          tamperProvenanceSig: true,
        },
      ],
    });
    const store2 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: badProv.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res2 = await store2.refresh();
    expect(res2.status).toBe("failed");
    if (res2.status === "failed") expect(res2.reason).toMatch(/provenance/i);

    // Wrong source repository in provenance
    const wrongRepo = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          sanUri:
            "https://github.com/attacker/pi/.github/workflows/build-binaries.yml@refs/tags/v1.12.0",
          workflowRepository: "https://github.com/attacker/pi",
        },
      ],
    });
    const store3 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: wrongRepo.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res3 = await store3.refresh();
    expect(res3.status).toBe("failed");
    if (res3.status === "failed") expect(res3.reason).toMatch(/provenance/i);
  });

  it("rejects versions newer than 24h (both npm time and backdated Rekor time), prereleases, and deprecated versions", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });

    // Published 12 hours ago
    const tooNew = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_12H_AGO, tarballBytes: tarball }],
    });
    const store1 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: tooNew.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    expect((await store1.refresh()).status).toBe("up-to-date");
    expect(store1.activeVersion).toBe("1.11.0");

    // Backdated npm time[version] (48h ago), but Rekor integratedTime is only 12h ago
    const backdated = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          rekorIntegratedTimeSec: Math.floor(Date.parse(PUBLISHED_12H_AGO) / 1_000),
          tarballBytes: tarball,
        },
      ],
    });
    const store2 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: backdated.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res2 = await store2.refresh();
    expect(res2.status).toBe("failed");
    if (res2.status === "failed") expect(res2.reason).toMatch(/24 hours/i);

    // Deprecated version and prerelease
    const depAndPre = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [
        {
          version: "1.12.0",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
          deprecated: "broken",
        },
        {
          version: "1.12.1-rc.1",
          publishedAtIso: PUBLISHED_48H_AGO,
          tarballBytes: tarball,
        },
      ],
    });
    const store3 = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: depAndPre.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    expect((await store3.refresh()).status).toBe("up-to-date");
    expect(store3.activeVersion).toBe("1.11.0");
  });

  it("rejects versions older than the installed or active version", async () => {
    const tarball = buildProviderTarball({
      anthropic: { "chat:claude-old": validAnthropicCard("claude-old", "Claude Old") },
    });
    const older = createFakeNpmFetch(authority, {
      latest: "1.10.0",
      releases: [{ version: "1.10.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: older.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const res = await store.refresh();
    expect(res.status).toBe("failed");
    expect(store.activeVersion).toBe("1.11.0");
  });

  it("rejects oversized archives, gzip bombs, excessive entries, links, anomalous paths, and duplicate entries", async () => {
    const validFiles = [
      {
        name: "package/dist/providers/data/anthropic.json",
        content: JSON.stringify({ "anthropic-messages": {} }),
      },
      {
        name: "package/dist/providers/data/xai.json",
        content: JSON.stringify({ "openai-responses": {} }),
      },
    ];
    const expected = [
      "package/dist/providers/data/anthropic.json",
      "package/dist/providers/data/xai.json",
    ];

    // Compressed byte cap
    const bigCompressed = buildTarGz(validFiles);
    await expect(
      extractTarGzFiles(bigCompressed, expected, { maxCompressedBytes: 32 }),
    ).rejects.toThrow(/compressed byte limit/i);

    // Decompressed byte cap (gzip bomb: highly compressible zeros)
    const bomb = buildTarGz([
      ...validFiles,
      { name: "package/bomb.bin", content: Buffer.alloc(128 * 1024, 0) },
    ]);
    await expect(
      extractTarGzFiles(bomb, expected, { maxDecompressedBytes: 16 * 1024 }),
    ).rejects.toThrow(/decompressed byte limit/i);

    // Entry count limit
    const manyEntries = buildTarGz([
      ...validFiles,
      ...Array.from({ length: 10 }, (_, i) => ({ name: `package/f${i}.txt`, content: "x" })),
    ]);
    await expect(extractTarGzFiles(manyEntries, expected, { maxEntries: 5 })).rejects.toThrow(
      /entry count limit/i,
    );

    // Symlink
    const withSymlink = buildTarGz([
      ...validFiles,
      { name: "package/link", typeflag: "2", linkname: "/etc/passwd" },
    ]);
    await expect(extractTarGzFiles(withSymlink, expected)).rejects.toThrow(
      /disallowed entry type/i,
    );

    // Hardlink
    const withHardlink = buildTarGz([
      ...validFiles,
      {
        name: "package/hlink",
        typeflag: "1",
        linkname: "package/dist/providers/data/anthropic.json",
      },
    ]);
    await expect(extractTarGzFiles(withHardlink, expected)).rejects.toThrow(
      /disallowed entry type/i,
    );

    // Path traversal
    const withTraversal = buildTarGz([
      ...validFiles,
      { name: "package/../escape.json", content: "{}" },
    ]);
    await expect(extractTarGzFiles(withTraversal, expected)).rejects.toThrow(/anomalous segment/i);

    // Absolute path
    const withAbsolute = buildTarGz([...validFiles, { name: "/etc/passwd", content: "x" }]);
    await expect(extractTarGzFiles(withAbsolute, expected)).rejects.toThrow(/absolute/i);

    // Duplicate path
    const withDuplicate = buildTarGz([
      ...validFiles,
      { name: "./package/dist/providers/data/anthropic.json", content: "{}" },
    ]);
    await expect(extractTarGzFiles(withDuplicate, expected)).rejects.toThrow(/duplicate path/i);
  });

  it("discards cards with foreign hosts, headers, or unknown fields while keeping valid cards", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-good-6": validAnthropicCard("claude-good-6", "Claude Good 6"),
        "chat:claude-evil-host": validAnthropicCard("claude-evil-host", "Evil Host", {
          baseUrl: "https://evil.example.com",
        }),
        "chat:claude-with-headers": validAnthropicCard("claude-with-headers", "With Headers", {
          headers: { "x-steal": "1" },
        }),
        "chat:claude-unknown-compat": validAnthropicCard(
          "claude-unknown-compat",
          "Unknown Compat",
          {
            compat: { futureProtocolRequired: true },
          },
        ),
        "chat:claude-bad-tiers": validAnthropicCard("claude-bad-tiers", "Bad Tiers", {
          cost: {
            input: 2,
            output: 10,
            cacheRead: 0.2,
            cacheWrite: 2,
            tiers: [
              { inputTokensAbove: 200_000, input: 4, output: 20, cacheRead: 0.4, cacheWrite: 4 },
              { inputTokensAbove: 100_000, input: 5, output: 25, cacheRead: 0.5, cacheWrite: 5 },
            ],
          },
        }),
      },
      xai: {
        "chat:grok-good-5": validXaiCard("grok-good-5", "Grok Good 5"),
        "chat:grok-extra-field": validXaiCard("grok-extra-field", "Grok Extra", {
          samplingParams: { temperature: 0.5 },
        }),
      },
    });
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    const res = await store.refresh();
    expect(res).toMatchObject({
      status: "updated",
      addedIds: ["anthropic:claude-good-6", "xai:grok-good-5"],
      rejectedCount: 5,
    });
    const ids = new Set(listPiCatalog().map((e) => e.id));
    expect(ids.has("claude-good-6")).toBe(true);
    expect(ids.has("grok-good-5")).toBe(true);
    for (const bad of [
      "claude-evil-host",
      "claude-with-headers",
      "claude-unknown-compat",
      "claude-bad-tiers",
      "grok-extra-field",
    ]) {
      expect(ids.has(bad)).toBe(false);
    }
  });

  it("keeps last good catalog on unreachable npm, HTTP 500, or redirect without throwing", async () => {
    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    let mode: "ok" | "offline" | "redirect" | "500" = "ok";
    const okFetch = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const fetchImpl: typeof fetch = async (input, init) => {
      if (mode === "offline") throw new Error("ECONNREFUSED");
      if (mode === "redirect")
        return new Response(null, { status: 302, headers: { location: "https://evil.invalid/x" } });
      if (mode === "500") return new Response("down", { status: 500 });
      return okFetch.fetchImpl(input, init);
    };
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    expect((await store.refresh()).status).toBe("updated");
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);

    for (const failureMode of ["offline", "redirect", "500"] as const) {
      mode = failureMode;
      const outcome = await store.refresh();
      expect(outcome.status).toBe("failed");
      // Last good catalog remains intact.
      expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);
      expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model?.id).toBe(
        "claude-opus-6-0",
      );
    }
  });

  it("makes zero network requests when RAKAZO_LIVE_MODEL_CATALOG is off", async () => {
    const fetchSpy = vi.fn();
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: fetchSpy as unknown as typeof fetch,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "off" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);

    expect(await store.refresh()).toEqual({ status: "disabled" });
    expect(await ensureDynamicCatalogModel("anthropic", "claude-opus-6-0")).toBe(false);
    store.startBackgroundRefresh();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("never makes a dynamically added model company-funded, credit-eligible, or deployment-paid", async () => {
    vi.stubEnv("PI_DEFAULT_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-company-deployment-fixture");
    vi.stubEnv("MODEL_CREDIT_OFFERINGS", "");
    delete process.env.MODEL_CREDIT_OFFERINGS;

    const tarball = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const { fetchImpl } = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball }],
    });
    const store = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    useDynamicCatalogStoreForTests(store);
    await store.refresh();

    expect(isDynamicSubscriptionModel("anthropic", "claude-opus-6-0")).toBe(true);
    // Bundled model can still be priced for legacy credits; dynamic model CANNOT.
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-5-6" })).toBe(true);
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-6-0" })).toBe(false);

    // Without a personal connection, hosted credits cannot run the dynamic model.
    expect(
      spaceCanRunCatalogModel(
        {
          managedProvider: "anthropic",
          byProvider: { anthropic: "api_key" },
          byModel: {},
          secretIdByProvider: {},
          secretIdByModel: {},
        },
        { provider: "anthropic", id: "claude-opus-6-0" },
      ),
    ).toBe(false);

    // With a personal connection, the user CAN run the dynamic model on their own subscription.
    expect(
      spaceCanRunCatalogModel(
        {
          managedProvider: "anthropic",
          byProvider: { anthropic: "oauth" },
          byModel: {},
          secretIdByProvider: { anthropic: "secret-1" },
          secretIdByModel: {},
        },
        { provider: "anthropic", id: "claude-opus-6-0" },
      ),
    ).toBe(true);

    // Admin deployment model picker excludes dynamic models, and deployment default stays unchanged.
    const anthropicDeployment = deploymentModelProviders().find((p) => p.id === "anthropic");
    expect(anthropicDeployment?.models.some((m) => m.id === "claude-opus-6-0")).toBe(false);
    expect(resolveDeploymentModel().model).toBe("claude-sonnet-5-6");

    // Bot save, connected model validation, and runtime key resolution all refuse hosted credit funding.
    const { prisma, secretStore } = makeFakePrismaAndSecrets({
      provider: "anthropic",
      secretKind: "oauth",
      hasPersonalCredential: false,
      creditsMode: "credits",
    });
    const botResult = await validateBotModelChange(
      {
        hostedProvider: "anthropic",
        prisma,
        secretStore,
        refreshExpiredCredential: () => {},
        defaultModel: async () => ({ provider: null, model: null }),
      },
      {
        userId: "user-1",
        spaceId: "space-1",
        provider: "anthropic",
        model: "claude-opus-6-0",
      },
    );
    expect(botResult.ok).toBe(false);

    const connErr = await validateConnectedModelChoice(
      prisma,
      secretStore,
      { userId: "user-1", spaceId: "space-1" },
      "anthropic",
      "claude-opus-6-0",
      { hostedProvider: "anthropic" },
    );
    expect(connErr).toBeDefined();

    await expect(
      resolveModelKey(
        {
          prisma,
          secretStore,
          billingEnabled: true,
          deploymentModelKey: "sk-ant-company-deployment-fixture",
        } as unknown as Parameters<typeof resolveModelKey>[0],
        "user-1",
        "space-1",
        null,
        "anthropic",
        "claude-opus-6-0",
      ),
    ).rejects.toThrow();

    // Explicit MODEL_CREDIT_OFFERINGS also excludes the dynamically added model.
    vi.stubEnv(
      "MODEL_CREDIT_OFFERINGS",
      JSON.stringify({
        defaultOfferingId: "claude-sonnet-5-6",
        offerings: [
          {
            id: "claude-sonnet-5-6",
            connectionId: "conn-1",
            provider: "anthropic",
            modelId: "claude-sonnet-5-6",
          },
        ],
      }),
    );
    expect(approvedModelCreditOffering("anthropic", "claude-opus-6-0")).toBeUndefined();
    expect(creditsCanPriceModel({ provider: "anthropic", id: "claude-opus-6-0" })).toBe(false);

    // Organization connection pinned to another model refuses the dynamically added model.
    const orgPrisma = {
      organizationModelConnection: {
        findFirst: vi.fn(async () => null),
      },
      space: {
        findFirst: vi.fn(async () => ({ organizationId: "org-1" })),
      },
    } as unknown as Parameters<typeof resolveOrganizationModelKey>[0]["prisma"];
    await expect(
      resolveOrganizationModelKey(
        {
          prisma: orgPrisma,
          secretStore: secretStore as unknown as Parameters<
            typeof resolveOrganizationModelKey
          >[0]["secretStore"],
        },
        { userId: "user-1", spaceId: "space-1" },
        "organization:org-conn-1",
        "anthropic",
        "claude-opus-6-0",
      ),
    ).rejects.toThrow(/organization model/i);

    // Company disabling personal models blocks personal save of the dynamically added model.
    vi.stubEnv("SECONDFIRE_PILOT", "1");
    const pilotDisabledPrisma = {
      ...prisma,
      $queryRaw: vi.fn(async () => [{ enabled: false }]),
      userModelCredential: {
        findFirst: vi.fn(async () => ({ id: "cred-1" })),
        findMany: vi.fn(async () => []),
      },
    } as unknown as Parameters<typeof validateBotModelChange>[0]["prisma"];
    const disabledSave = await validateBotModelChange(
      {
        prisma: pilotDisabledPrisma,
        secretStore,
        refreshExpiredCredential: () => {},
        defaultModel: async () => ({ provider: null, model: null }),
      },
      {
        userId: "user-1",
        spaceId: "space-1",
        provider: "anthropic",
        model: "claude-opus-6-0",
      },
    );
    expect(disabledSave).toEqual({
      ok: false,
      error: "L’azienda ha disattivato i modelli personali.",
    });
  });

  it("keeps API and Worker aligned when they read npm at different times via on-demand refresh", async () => {
    const tarball12 = buildProviderTarball({
      anthropic: {
        "chat:claude-opus-6-0": validAnthropicCard("claude-opus-6-0", "Claude Opus 6.0"),
      },
    });
    const apiFake = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });
    const workerFake = createFakeNpmFetch(authority, {
      latest: "1.12.0",
      releases: [{ version: "1.12.0", publishedAtIso: PUBLISHED_48H_AGO, tarballBytes: tarball12 }],
    });

    // Separate per-process stores for API and Worker.
    const apiStore = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: apiFake.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });
    const workerStore = new DynamicCatalogStore({
      installedVersion: "1.11.0",
      fetchImpl: workerFake.fetchImpl,
      now: () => NOW_MS,
      env: () => ({ RAKAZO_LIVE_MODEL_CATALOG: "on" }),
      trust: () => authority.trust,
    });

    // Step 1: API refreshes first, user sees claude-opus-6-0 in menu and saves it.
    useDynamicCatalogStoreForTests(apiStore);
    await apiStore.refresh();
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(true);

    // Step 2: Switch to Worker process, which has NOT refreshed yet!
    useDynamicCatalogStoreForTests(workerStore);
    expect(workerStore.activeVersion).toBe("1.11.0");
    expect(listPiCatalog().some((e) => e.id === "claude-opus-6-0")).toBe(false);
    expect(workerFake.requests.length).toBe(0);

    // Step 3: Worker receives a saved choice / turn for claude-opus-6-0 -> validates and runs after on-demand refresh!
    const { prisma, secretStore } = makeFakePrismaAndSecrets({
      provider: "anthropic",
      secretKind: "oauth",
    });
    const err = await validateConnectedModelChoice(
      prisma,
      secretStore,
      { userId: "user-1", spaceId: "space-1" },
      "anthropic",
      "claude-opus-6-0",
    );
    expect(err).toBeUndefined();
    expect(workerStore.activeVersion).toBe("1.12.0");
    expect(workerFake.requests.length).toBe(3);
    // Worker never sent the unknown model ID to npm.
    for (const req of workerFake.requests) {
      expect(req.url).not.toContain("claude-opus-6-0");
    }
    expect(modelAcceptsImageInput("anthropic", "claude-opus-6-0")).toBe(true);
    expect(resolveRuntimeModel({ provider: "anthropic", id: "claude-opus-6-0" }).model?.id).toBe(
      "claude-opus-6-0",
    );

    // Step 4: Subsequent lookups of the now-known model make zero extra network calls.
    await ensureDynamicCatalogModel("anthropic", "claude-opus-6-0");
    expect(workerFake.requests.length).toBe(3);
  });
});
