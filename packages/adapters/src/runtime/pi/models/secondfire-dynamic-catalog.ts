import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";
import { canonicalPiProviderId, usableModelId } from "@rakazo/contracts";
import { deadlineSignal } from "@rakazo/core";
import { bestEffort, getLogger } from "@rakazo/logging";
import { piBuiltinModels } from "./pi-builtin-models.js";
import { liveModelCatalogEnabled } from "./pi-live-cache.js";
import { savedModelOnly } from "./secondfire-catalog.js";
import type {
  DynamicCatalogProvider,
  InstalledProviderAnchor,
} from "./secondfire-dynamic-schema.js";
import {
  DYNAMIC_CATALOG_PROVIDERS,
  DYNAMIC_PROVIDER_TAR_PATHS,
  isDynamicCatalogProvider,
  parseProviderModelCards,
} from "./secondfire-dynamic-schema.js";
import type { SigstoreTrustBundle } from "./secondfire-npm-verify.js";
import {
  expectedPackumentUrl,
  loadDefaultSigstoreTrust,
  MIN_RELEASE_AGE_MS,
  NPM_REGISTRY_ORIGIN,
  PI_AI_EXPECTED_OIDC_ISSUER,
  PI_AI_EXPECTED_REPOSITORY,
  PI_AI_PACKAGE_NAME,
  PI_AI_UNSCOPED_NAME,
  selectEligibleVersion,
  verifyProvenanceAttestation,
  verifyRegistrySignature,
  verifyTarballIntegrity,
} from "./secondfire-npm-verify.js";
import type { TarExtractLimits } from "./secondfire-tar.js";
import { DEFAULT_TAR_EXTRACT_LIMITS, extractTarGzFiles } from "./secondfire-tar.js";

const DEFAULT_DYNAMIC_REFRESH_INTERVAL_MS = 6 * 60 * 60_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 25_000;
const DEFAULT_ON_DEMAND_WAIT_MS = 6_000;
const DEFAULT_ON_DEMAND_COOLDOWN_MS = 30_000;
const MAX_PACKUMENT_BYTES = 12 * 1024 * 1024;
const MAX_ATTESTATIONS_BYTES = 2 * 1024 * 1024;

interface DynamicCatalogStoreOptions {
  installedVersion?: string;
  origin?: string;
  packageName?: string;
  unscopedName?: string;
  expectedRepository?: string;
  expectedIssuer?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  env?: () => NodeJS.ProcessEnv;
  minAgeMs?: number;
  requestTimeoutMs?: number;
  totalTimeoutMs?: number;
  onDemandWaitMs?: number;
  onDemandCooldownMs?: number;
  tarLimits?: Partial<TarExtractLimits>;
  trust?: () => SigstoreTrustBundle;
}

type DynamicCatalogRefreshResult =
  | {
      status: "updated";
      version: string;
      addedCount: number;
      addedIds: string[];
      rejectedCount: number;
    }
  | { status: "up-to-date"; version: string; reason: string }
  | { status: "disabled" }
  | { status: "failed"; reason: string };

interface InstalledCatalogBaseline {
  anchors: Record<DynamicCatalogProvider, InstalledProviderAnchor>;
  bundledIds: Set<string>;
}

let cachedInstalledVersion: string | undefined;
let cachedBaseline: InstalledCatalogBaseline | undefined;

function installedPiAiVersion(): string {
  if (cachedInstalledVersion) return cachedInstalledVersion;
  const entry = fileURLToPath(import.meta.resolve("@earendil-works/pi-ai"));
  let dir = path.dirname(entry);
  for (let i = 0; i < 6; i += 1) {
    const candidate = path.join(dir, "package.json");
    try {
      const pkg = JSON.parse(readFileSync(candidate, "utf8")) as {
        name?: string;
        version?: string;
      };
      if (pkg.name === PI_AI_PACKAGE_NAME && typeof pkg.version === "string" && pkg.version) {
        cachedInstalledVersion = pkg.version;
        return cachedInstalledVersion;
      }
    } catch {
      // Keep walking up until the package root.
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error("Could not read installed @earendil-works/pi-ai version");
}

function installedBaseline(): InstalledCatalogBaseline {
  if (cachedBaseline) return cachedBaseline;
  const models = piBuiltinModels();
  const bundledIds = new Set<string>();
  const anchors = {} as Record<DynamicCatalogProvider, InstalledProviderAnchor>;
  for (const providerId of DYNAMIC_CATALOG_PROVIDERS) {
    const provider = models.getProvider?.(providerId);
    if (!provider) {
      throw new Error(`Installed Pi catalog is missing provider "${providerId}"`);
    }
    const cards = provider.getModels();
    const allCards = provider.getAllModels?.() ?? cards;
    const expectedApi = providerId === "anthropic" ? "anthropic-messages" : "openai-responses";
    const first = cards.find((card) => card.api === expectedApi);
    const baseUrl = provider.baseUrl || first?.baseUrl;
    if (!first || !baseUrl) {
      throw new Error(`Installed Pi provider "${providerId}" has no anchor model or baseUrl`);
    }
    anchors[providerId] = {
      provider: providerId,
      api: expectedApi,
      baseUrl,
    };
    for (const card of allCards) {
      bundledIds.add(`${providerId}:${card.id}`);
    }
  }
  cachedBaseline = { anchors, bundledIds };
  return cachedBaseline;
}

async function fetchBoundedBytes(
  fetchImpl: typeof fetch,
  url: string,
  maxBytes: number,
  signal: AbortSignal,
  accept: string,
): Promise<Buffer> {
  const response = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    headers: { accept },
    signal,
  });
  if (response.status >= 300 && response.status < 400) {
    void bestEffort("cancel npm registry redirect body", response.body?.cancel());
    throw new Error(`Redirect refused (${response.status})`);
  }
  if (!response.ok) {
    void bestEffort("cancel npm registry error body", response.body?.cancel());
    throw new Error(`HTTP ${response.status} fetching npm registry`);
  }
  const declared = response.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared.trim())) {
    const length = Number.parseInt(declared.trim(), 10);
    if (length > maxBytes) {
      void bestEffort("cancel oversized npm registry body", response.body?.cancel());
      throw new Error("Response exceeds byte limit");
    }
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error("Response exceeds byte limit");
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await bestEffort("cancel oversized npm registry stream", reader.cancel());
        throw new Error("Response exceeds byte limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Per-process store holding verified additive Anthropic and xAI model cards loaded
 * from public `@earendil-works/pi-ai` npm registry data. Keeps the last good state
 * on errors and never writes to disk or modifies installed cards.
 */
export class DynamicCatalogStore {
  private readonly installedVersionValue: string;
  private readonly origin: string;
  private readonly packageName: string;
  private readonly unscopedName: string;
  private readonly expectedRepository: string;
  private readonly expectedIssuer: string;
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => number;
  private readonly envFn: () => NodeJS.ProcessEnv;
  private readonly minAgeMs: number;
  private readonly requestTimeoutMs: number;
  private readonly totalTimeoutMs: number;
  private readonly onDemandWaitMs: number;
  private readonly onDemandCooldownMs: number;
  private readonly tarLimits: TarExtractLimits;
  private readonly trustFn: () => SigstoreTrustBundle;

  private activeVersionValue: string;
  private generationValue = 0;
  private readonly cardsByProvider = new Map<DynamicCatalogProvider, Map<string, Model<Api>>>([
    ["anthropic", new Map()],
    ["xai", new Map()],
  ]);
  private inflight: Promise<DynamicCatalogRefreshResult> | null = null;
  private lastOnDemandAttemptAt = -Infinity;

  constructor(options: DynamicCatalogStoreOptions = {}) {
    this.installedVersionValue = options.installedVersion ?? installedPiAiVersion();
    this.activeVersionValue = this.installedVersionValue;
    this.origin = options.origin ?? NPM_REGISTRY_ORIGIN;
    this.packageName = options.packageName ?? PI_AI_PACKAGE_NAME;
    this.unscopedName = options.unscopedName ?? PI_AI_UNSCOPED_NAME;
    this.expectedRepository = options.expectedRepository ?? PI_AI_EXPECTED_REPOSITORY;
    this.expectedIssuer = options.expectedIssuer ?? PI_AI_EXPECTED_OIDC_ISSUER;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.nowFn = options.now ?? Date.now;
    this.envFn = options.env ?? (() => process.env);
    this.minAgeMs = options.minAgeMs ?? MIN_RELEASE_AGE_MS;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.totalTimeoutMs = options.totalTimeoutMs ?? DEFAULT_TOTAL_TIMEOUT_MS;
    this.onDemandWaitMs = options.onDemandWaitMs ?? DEFAULT_ON_DEMAND_WAIT_MS;
    this.onDemandCooldownMs = options.onDemandCooldownMs ?? DEFAULT_ON_DEMAND_COOLDOWN_MS;
    this.tarLimits = { ...DEFAULT_TAR_EXTRACT_LIMITS, ...options.tarLimits };
    this.trustFn = options.trust ?? loadDefaultSigstoreTrust;
  }

  get generation(): number {
    return this.generationValue;
  }

  get activeVersion(): string {
    return this.activeVersionValue;
  }

  enabled(): boolean {
    return liveModelCatalogEnabled(this.envFn());
  }

  isDynamicModel(provider: string, id: string): boolean {
    const canonical = canonicalPiProviderId(provider);
    if (!isDynamicCatalogProvider(canonical)) return false;
    return this.cardsByProvider.get(canonical)?.has(id) === true;
  }

  hasKnownModel(provider: string, id: string): boolean {
    const canonical = canonicalPiProviderId(provider);
    if (!isDynamicCatalogProvider(canonical)) return true;
    const baseline = installedBaseline();
    return (
      baseline.bundledIds.has(`${canonical}:${id}`) ||
      savedModelOnly(canonical, id) ||
      this.cardsByProvider.get(canonical)?.has(id) === true
    );
  }

  applyToModels(models: MutableModels): void {
    for (const providerId of DYNAMIC_CATALOG_PROVIDERS) {
      const additions = this.cardsByProvider.get(providerId);
      if (!additions || additions.size === 0) continue;
      const provider = models.getProvider?.(providerId);
      if (!provider) continue;
      const current = provider.getModels();
      const currentAll = provider.getAllModels?.() ?? current;
      const existingIds = new Set(currentAll.map((entry) => entry.id));
      const newCards: Model<Api>[] = [];
      for (const card of additions.values()) {
        if (existingIds.has(card.id) || savedModelOnly(providerId, card.id)) continue;
        newCards.push(card);
      }
      if (newCards.length === 0) continue;
      const merged = [...current, ...newCards];
      const mergedAll = [...currentAll, ...newCards];
      models.setProvider({
        ...provider,
        getModels: () => merged,
        getAllModels: () => mergedAll,
      });
    }
  }

  async refresh(
    options: { allowSameVersion?: boolean; signal?: AbortSignal } = {},
  ): Promise<DynamicCatalogRefreshResult> {
    if (!this.enabled()) return { status: "disabled" };
    if (this.inflight && !options.allowSameVersion) {
      return this.inflight;
    }
    const work = this.runRefresh(options).finally(() => {
      if (this.inflight === work) this.inflight = null;
    });
    if (!options.allowSameVersion) {
      this.inflight = work;
    }
    return work;
  }

  private async runRefresh(options: {
    allowSameVersion?: boolean;
    signal?: AbortSignal;
  }): Promise<DynamicCatalogRefreshResult> {
    const totalSignal = deadlineSignal(this.totalTimeoutMs, options.signal);
    const requestSignal = () => deadlineSignal(this.requestTimeoutMs, totalSignal);

    try {
      const nowMs = this.nowFn();
      const packumentUrl = expectedPackumentUrl(this.origin, this.packageName);
      const packumentBytes = await fetchBoundedBytes(
        this.fetchImpl,
        packumentUrl,
        MAX_PACKUMENT_BYTES,
        requestSignal(),
        "application/json",
      );
      let packument: unknown;
      try {
        packument = JSON.parse(packumentBytes.toString("utf8"));
      } catch {
        return this.fail("Packument response is not valid JSON");
      }

      const selection = selectEligibleVersion(packument, {
        installedVersion: this.installedVersionValue,
        activeVersion: this.activeVersionValue,
        nowMs,
        minAgeMs: this.minAgeMs,
        origin: this.origin,
        packageName: this.packageName,
        unscopedName: this.unscopedName,
        allowSameVersion: options.allowSameVersion,
      });
      if (selection.status === "up-to-date") {
        return { status: "up-to-date", version: this.activeVersionValue, reason: selection.reason };
      }
      if (selection.status === "rejected") {
        return this.fail(selection.reason);
      }

      const [attestationsBytes, tarballBytes] = await Promise.all([
        fetchBoundedBytes(
          this.fetchImpl,
          selection.attestationsUrl,
          MAX_ATTESTATIONS_BYTES,
          requestSignal(),
          "application/json",
        ),
        fetchBoundedBytes(
          this.fetchImpl,
          selection.tarballUrl,
          this.tarLimits.maxCompressedBytes,
          requestSignal(),
          "application/octet-stream",
        ),
      ]);

      // Verify integrity, registry signature, and Sigstore provenance BEFORE reading archive bytes.
      const integrityCheck = verifyTarballIntegrity(tarballBytes, selection.integrity);
      if (!integrityCheck.ok) {
        return this.fail(integrityCheck.reason);
      }

      const trust = this.trustFn();
      const registrySigCheck = verifyRegistrySignature({
        packageName: this.packageName,
        version: selection.version,
        integrity: selection.integrity,
        signatures: selection.signatures,
        keys: trust.npmKeys,
        publishedAtMs: selection.publishedAtMs,
      });
      if (!registrySigCheck.ok) {
        return this.fail(registrySigCheck.reason);
      }

      let attestationsPayload: unknown;
      try {
        attestationsPayload = JSON.parse(attestationsBytes.toString("utf8"));
      } catch {
        return this.fail("Attestations response is not valid JSON");
      }

      const provenanceCheck = verifyProvenanceAttestation({
        attestationsPayload,
        packageName: this.packageName,
        version: selection.version,
        expectedSha512Hex: integrityCheck.sha512Hex,
        nowMs,
        minAgeMs: this.minAgeMs,
        trustMaterial: trust.trustMaterial,
        verifierOptions: trust.verifierOptions,
        expectedRepository: this.expectedRepository,
        expectedIssuer: this.expectedIssuer,
      });
      if (!provenanceCheck.ok) {
        return this.fail(provenanceCheck.reason);
      }

      // Extract only the two public data JSON files in memory.
      const expectedPaths = DYNAMIC_CATALOG_PROVIDERS.map(
        (provider) => DYNAMIC_PROVIDER_TAR_PATHS[provider],
      );
      const files = await extractTarGzFiles(tarballBytes, expectedPaths, this.tarLimits);

      const baseline = installedBaseline();
      const parsedByProvider = new Map<DynamicCatalogProvider, Model<Api>[]>();
      let rejectedCount = 0;

      for (const providerId of DYNAMIC_CATALOG_PROVIDERS) {
        const rawBytes = files.get(DYNAMIC_PROVIDER_TAR_PATHS[providerId]);
        if (!rawBytes) {
          return this.fail(`Missing extracted data for ${providerId}`);
        }
        let rawJson: unknown;
        try {
          rawJson = JSON.parse(rawBytes.toString("utf8"));
        } catch {
          return this.fail(`Invalid JSON in ${providerId} model catalog`);
        }
        const parsed = parseProviderModelCards(rawJson, baseline.anchors[providerId]);
        parsedByProvider.set(providerId, parsed.models);
        rejectedCount += parsed.rejected.length;
        if (parsed.rejected.length > 0) {
          getLogger().warn("secondfire.dynamic_catalog.cards_discarded", {
            provider: providerId,
            version: selection.version,
            discardedCount: parsed.rejected.length,
            discardedKeys: parsed.rejected.slice(0, 10).map((entry) => entry.key),
          });
        }
      }

      // Additive merge only: never overwrite installed cards, saved retired cards, or prior additions.
      const addedIds: string[] = [];
      for (const providerId of DYNAMIC_CATALOG_PROVIDERS) {
        const store = this.cardsByProvider.get(providerId)!;
        for (const card of parsedByProvider.get(providerId) ?? []) {
          const fullKey = `${providerId}:${card.id}`;
          if (
            baseline.bundledIds.has(fullKey) ||
            savedModelOnly(providerId, card.id) ||
            store.has(card.id)
          ) {
            continue;
          }
          store.set(card.id, card);
          addedIds.push(fullKey);
        }
      }

      this.activeVersionValue = selection.version;
      if (addedIds.length > 0) {
        this.generationValue += 1;
        getLogger().info("secondfire.dynamic_catalog.updated", {
          version: selection.version,
          addedCount: addedIds.length,
          addedIds,
        });
      }

      return {
        status: "updated",
        version: selection.version,
        addedCount: addedIds.length,
        addedIds,
        rejectedCount,
      };
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  private fail(reason: string): DynamicCatalogRefreshResult {
    getLogger().warn("secondfire.dynamic_catalog.refresh_failed", { reason });
    return { status: "failed", reason };
  }

  /**
   * When an unknown Anthropic or xAI model ID arrives in a process that has not refreshed
   * yet (for example a worker receiving a model saved on the API process), perform one
   * bounded, cooldown-protected refresh without sending the unknown ID over the network.
   */
  async ensureModel(
    provider: string | null | undefined,
    modelId: string | null | undefined,
  ): Promise<boolean> {
    if (!provider || !modelId) return false;
    const canonical = canonicalPiProviderId(provider);
    if (!isDynamicCatalogProvider(canonical)) return false;
    const cleanId = usableModelId(modelId);
    if (!cleanId) return false;
    if (this.hasKnownModel(canonical, cleanId)) return false;
    if (!this.enabled()) return false;

    const nowMs = this.nowFn();
    if (!this.inflight && nowMs - this.lastOnDemandAttemptAt < this.onDemandCooldownMs) {
      return false;
    }
    this.lastOnDemandAttemptAt = nowMs;

    const beforeGeneration = this.generationValue;
    const refreshPromise = this.refresh();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, this.onDemandWaitMs);
      timer.unref?.();
      void refreshPromise.finally(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return this.generationValue > beforeGeneration && this.hasKnownModel(canonical, cleanId);
  }

  startBackgroundRefresh(
    options: {
      intervalMs?: number;
      signal?: AbortSignal;
      onUpdated?: (result: Extract<DynamicCatalogRefreshResult, { status: "updated" }>) => void;
    } = {},
  ): () => void {
    if (!this.enabled()) return () => {};
    const intervalMs = options.intervalMs ?? DEFAULT_DYNAMIC_REFRESH_INTERVAL_MS;
    const trigger = () => {
      if (options.signal?.aborted) return;
      void this.refresh({ signal: options.signal }).then((result) => {
        if (result.status === "updated" && result.addedCount > 0) {
          options.onUpdated?.(result);
        }
      });
    };
    trigger();
    const timer = setInterval(trigger, intervalMs);
    timer.unref?.();
    const stop = () => {
      clearInterval(timer);
      options.signal?.removeEventListener("abort", stop);
    };
    options.signal?.addEventListener("abort", stop, { once: true });
    return stop;
  }
}

let activeStore: DynamicCatalogStore = new DynamicCatalogStore();
let storeSwitchCount = 0;

export function dynamicCatalogGeneration(): number {
  return activeStore.generation + storeSwitchCount * 1_000_000;
}

export function isDynamicSubscriptionModel(provider: string, id: string): boolean {
  return activeStore.isDynamicModel(provider, id);
}

export function applyDynamicCatalogModels(models: MutableModels): void {
  activeStore.applyToModels(models);
}

export function ensureDynamicCatalogModel(
  provider: string | null | undefined,
  modelId: string | null | undefined,
): Promise<boolean> {
  return activeStore.ensureModel(provider, modelId);
}

export function startSecondfireDynamicCatalogRefresh(options?: {
  intervalMs?: number;
  signal?: AbortSignal;
  onUpdated?: (result: Extract<DynamicCatalogRefreshResult, { status: "updated" }>) => void;
}): () => void {
  return activeStore.startBackgroundRefresh(options);
}

/** Test-only helper to swap the active process store with an isolated instance. */
export function useDynamicCatalogStoreForTests(store: DynamicCatalogStore): void {
  activeStore = store;
  storeSwitchCount += 1;
}

/** Test-only helper to restore a clean default process store. */
export function resetDynamicCatalogStoreForTests(): void {
  activeStore = new DynamicCatalogStore();
  storeSwitchCount += 1;
}
