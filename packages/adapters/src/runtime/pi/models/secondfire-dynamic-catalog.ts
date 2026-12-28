import { isDeepStrictEqual } from "node:util";
import type { Api, Model, MutableModels } from "@earendil-works/pi-ai";
import { canonicalPiProviderId, usableModelId } from "@secondfire/contracts";
import { deadlineSignal } from "@secondfire/core";
import { bestEffort, getLogger } from "@secondfire/logging";
import { piBuiltinModels } from "./pi-builtin-models.js";
import { liveModelCatalogEnabled } from "./pi-live-cache.js";
import { savedModelOnly } from "./secondfire-catalog.js";
import { CatalogPackageCache, defaultCatalogCacheDir } from "./secondfire-catalog-cache.js";
import type { CatalogPackage } from "./secondfire-catalog-package.js";
import { readVerifiedCards } from "./secondfire-catalog-package.js";
import type {
  DynamicCatalogProvider,
  InstalledProviderAnchor,
} from "./secondfire-dynamic-schema.js";
import {
  DYNAMIC_CATALOG_PROVIDERS,
  isDynamicCatalogProvider,
} from "./secondfire-dynamic-schema.js";
import type { SigstoreTrustBundle } from "./secondfire-npm-verify.js";
import {
  compareSemver,
  expectedPackumentUrl,
  loadDefaultSigstoreTrust,
  MIN_RELEASE_AGE_MS,
  NPM_REGISTRY_ORIGIN,
  PI_AI_EXPECTED_OIDC_ISSUER,
  PI_AI_EXPECTED_REPOSITORY,
  PI_AI_PACKAGE_NAME,
  PI_AI_UNSCOPED_NAME,
  parseStableSemver,
  selectEligibleVersion,
} from "./secondfire-npm-verify.js";
import type { TarExtractLimits } from "./secondfire-tar.js";
import { DEFAULT_TAR_EXTRACT_LIMITS } from "./secondfire-tar.js";

/**
 * The bundled server cannot look a package up by name from dist, so the version is written here.
 * A test keeps it equal to the dependency in package.json.
 */
export const INSTALLED_PI_AI_VERSION = "1.12.0";

const REFRESH_INTERVAL_MS = 6 * 60 * 60_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_TOTAL_TIMEOUT_MS = 25_000;
const DEFAULT_ON_DEMAND_WAIT_MS = 6_000;
/** Pause before an unknown id may ask npm again, after npm answered and after it did not. */
const DEFAULT_ON_DEMAND_COOLDOWN_MS = 15 * 60_000;
const DEFAULT_ON_DEMAND_FAILURE_COOLDOWN_MS = 2 * 60_000;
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
  onDemandFailureCooldownMs?: number;
  /** Where verified releases are kept between restarts; nothing is kept when absent. */
  cache?: () => CatalogPackageCache;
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

let cachedBaseline: InstalledCatalogBaseline | undefined;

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

function parseJson(bytes: Buffer, what: string): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`${what} response is not valid JSON`);
  }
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
 * Per-process store of verified Anthropic and xAI model cards from public
 * `@earendil-works/pi-ai` releases. Keeps the last good state on errors and never changes an
 * installed card. Releases are kept on the shared data volume and verified again on every read,
 * so a restart without npm keeps its models, and so does a model that a later release dropped.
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
  private readonly onDemandFailureCooldownMs: number;
  private readonly cache: CatalogPackageCache | undefined;
  private readonly tarLimits: TarExtractLimits;
  private readonly trustFn: () => SigstoreTrustBundle;

  private generationValue = 0;
  /** Cards each verified release adds to the installed ones, by `provider:id`. */
  private readonly releases = new Map<string, Map<string, Model<Api>>>();
  /** What the releases add together; the newest release describing a model wins. */
  private cards = new Map<string, Model<Api>>();
  private inflight: Promise<DynamicCatalogRefreshResult> | null = null;
  private loading: Promise<void> | null = null;
  private onDemandWaitUntil = -Infinity;
  private onDemandAllowedAt = -Infinity;

  constructor(options: DynamicCatalogStoreOptions = {}) {
    this.installedVersionValue = options.installedVersion ?? INSTALLED_PI_AI_VERSION;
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
    this.onDemandFailureCooldownMs =
      options.onDemandFailureCooldownMs ?? DEFAULT_ON_DEMAND_FAILURE_COOLDOWN_MS;
    this.cache = options.cache?.();
    this.tarLimits = { ...DEFAULT_TAR_EXTRACT_LIMITS, ...options.tarLimits };
    this.trustFn = options.trust ?? loadDefaultSigstoreTrust;
  }

  get generation(): number {
    return this.generationValue;
  }

  get activeVersion(): string {
    return [this.installedVersionValue, ...this.releases.keys()].reduce((newest, version) =>
      compareSemver(parseStableSemver(version)!, parseStableSemver(newest)!) > 0 ? version : newest,
    );
  }

  enabled(): boolean {
    return liveModelCatalogEnabled(this.envFn());
  }

  isDynamicModel(provider: string, id: string): boolean {
    return this.cards.has(`${canonicalPiProviderId(provider)}:${id}`);
  }

  hasKnownModel(provider: string, id: string): boolean {
    const canonical = canonicalPiProviderId(provider);
    if (!isDynamicCatalogProvider(canonical)) return true;
    const baseline = installedBaseline();
    return (
      baseline.bundledIds.has(`${canonical}:${id}`) ||
      savedModelOnly(canonical, id) ||
      this.isDynamicModel(canonical, id)
    );
  }

  /** Whether only the disk or npm can tell what this Claude or Grok model is. */
  needsLookup(provider: string, modelId: string): boolean {
    const id = usableModelId(modelId);
    return Boolean(id) && this.enabled() && !this.hasKnownModel(provider, id!);
  }

  applyToModels(models: MutableModels): void {
    for (const providerId of DYNAMIC_CATALOG_PROVIDERS) {
      const additions = [...this.cards.values()].filter((card) => card.provider === providerId);
      if (additions.length === 0) continue;
      const provider = models.getProvider?.(providerId);
      if (!provider) continue;
      const current = provider.getModels();
      const currentAll = provider.getAllModels?.() ?? current;
      const existingIds = new Set(currentAll.map((entry) => entry.id));
      const newCards: Model<Api>[] = [];
      for (const card of additions) {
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

  async refresh(options: { signal?: AbortSignal } = {}): Promise<DynamicCatalogRefreshResult> {
    if (!this.enabled()) return { status: "disabled" };
    this.inflight ??= this.runRefresh(options)
      .then((result) => {
        const failed = result.status === "failed";
        this.onDemandAllowedAt =
          this.nowFn() + (failed ? this.onDemandFailureCooldownMs : this.onDemandCooldownMs);
        return result;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  private async runRefresh(options: {
    signal?: AbortSignal;
  }): Promise<DynamicCatalogRefreshResult> {
    try {
      await this.loadSavedReleases();
      const totalSignal = deadlineSignal(this.totalTimeoutMs, options.signal);
      const download = (url: string, maxBytes: number, accept: string) =>
        fetchBoundedBytes(
          this.fetchImpl,
          url,
          maxBytes,
          deadlineSignal(this.requestTimeoutMs, totalSignal),
          accept,
        );
      const packument = parseJson(
        await download(
          expectedPackumentUrl(this.origin, this.packageName),
          MAX_PACKUMENT_BYTES,
          "application/json",
        ),
        "Packument",
      );
      const selection = selectEligibleVersion(packument, {
        installedVersion: this.installedVersionValue,
        activeVersion: this.activeVersion,
        nowMs: this.nowFn(),
        minAgeMs: this.minAgeMs,
        origin: this.origin,
        packageName: this.packageName,
        unscopedName: this.unscopedName,
      });
      if (selection.status === "up-to-date") {
        return { status: "up-to-date", version: this.activeVersion, reason: selection.reason };
      }
      if (selection.status === "rejected") return this.fail(selection.reason);

      const [attestations, tarball] = await Promise.all([
        download(selection.attestationsUrl, MAX_ATTESTATIONS_BYTES, "application/json"),
        download(
          selection.tarballUrl,
          this.tarLimits.maxCompressedBytes,
          "application/octet-stream",
        ),
      ]);
      const release: CatalogPackage = {
        version: selection.version,
        integrity: selection.integrity,
        signatures: selection.signatures,
        attestations: parseJson(attestations, "Attestations"),
        tarball,
      };
      const { addedIds, rejectedCount } = await this.addRelease(release);
      if (this.cache) {
        await bestEffort(
          "keep the verified model catalog on disk",
          this.cache.save(release, (version) => this.isRedundant(version)),
        );
      }
      return {
        status: "updated",
        version: release.version,
        addedCount: addedIds.length,
        addedIds,
        rejectedCount,
      };
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  /** Verify a release and merge its cards. Installed cards and saved retired ones never change. */
  private async addRelease(release: CatalogPackage) {
    const { cards, rejectedKeys } = await readVerifiedCards(release, {
      packageName: this.packageName,
      expectedRepository: this.expectedRepository,
      expectedIssuer: this.expectedIssuer,
      minAgeMs: this.minAgeMs,
      nowMs: this.nowFn(),
      tarLimits: this.tarLimits,
      trust: this.trustFn,
      anchors: () => installedBaseline().anchors,
    });
    if (rejectedKeys.length > 0) {
      getLogger().warn("secondfire.dynamic_catalog.cards_discarded", {
        version: release.version,
        discardedCount: rejectedKeys.length,
        discardedKeys: rejectedKeys.slice(0, 10),
      });
    }
    const { bundledIds } = installedBaseline();
    const additions = new Map<string, Model<Api>>();
    for (const { provider, card } of cards) {
      const key = `${provider}:${card.id}`;
      if (!bundledIds.has(key) && !savedModelOnly(provider, card.id)) additions.set(key, card);
    }
    this.releases.set(release.version, additions);
    const merged = new Map<string, Model<Api>>();
    for (const version of this.versionsOldestFirst())
      for (const [key, card] of this.releases.get(version)!) merged.set(key, card);
    const addedIds = [...merged.keys()].filter((key) => !this.cards.has(key));
    const changed = [...merged].some(
      ([key, card]) => !isDeepStrictEqual(card, this.cards.get(key)),
    );
    this.cards = merged;
    if (changed) {
      this.generationValue += 1;
      getLogger().info("secondfire.dynamic_catalog.updated", {
        version: release.version,
        addedCount: addedIds.length,
        addedIds,
      });
    }
    return { addedIds, rejectedCount: rejectedKeys.length };
  }

  private versionsOldestFirst(): string[] {
    return [...this.releases.keys()].sort((a, b) =>
      compareSemver(parseStableSemver(a)!, parseStableSemver(b)!),
    );
  }

  /** A release is worth keeping while it is the newest or alone in describing some model. */
  private isRedundant(version: string): boolean {
    const own = this.releases.get(version);
    if (!own) return false;
    const versions = this.versionsOldestFirst();
    const newer = versions.slice(versions.indexOf(version) + 1);
    return (
      newer.length > 0 &&
      [...own.keys()].every((key) => newer.some((other) => this.releases.get(other)!.has(key)))
    );
  }

  /** Read releases another process or an earlier start left on disk, verifying each in full. */
  private loadSavedReleases(): Promise<void> {
    if (!this.cache) return Promise.resolve();
    const { cache } = this;
    const unusable = (file: string, error: unknown) =>
      getLogger().warn("secondfire.dynamic_catalog.saved_release_unusable", {
        file,
        reason: error instanceof Error ? error.message : String(error),
      });
    this.loading ??= bestEffort(
      "read the saved model catalog",
      (async () => {
        const major = parseStableSemver(this.installedVersionValue)?.major;
        await cache.readNew(
          // Another major may describe cards this version cannot run.
          (version) => parseStableSemver(version)?.major === major,
          (release) => this.addRelease(release),
          unusable,
        );
      })(),
    )
      .then(() => undefined)
      .finally(() => {
        this.loading = null;
      });
    return this.loading;
  }

  private fail(reason: string): DynamicCatalogRefreshResult {
    getLogger().warn("secondfire.dynamic_catalog.refresh_failed", { reason });
    return { status: "failed", reason };
  }

  /**
   * Whether a published card describes this model, looking for it first when the id is unknown:
   * on disk, where another process may have left it, then once on npm. The id itself never
   * leaves the server. Callers share one bounded wait, and later ones do not wait again.
   */
  async ensureModel(
    provider: string | null | undefined,
    modelId: string | null | undefined,
  ): Promise<boolean> {
    const canonical = provider ? canonicalPiProviderId(provider) : "";
    const id = usableModelId(modelId);
    if (!id || !isDynamicCatalogProvider(canonical)) return false;
    if (this.hasKnownModel(canonical, id) || !this.enabled())
      return this.isDynamicModel(canonical, id);
    await this.loadSavedReleases();
    if (this.isDynamicModel(canonical, id)) return true;

    const nowMs = this.nowFn();
    const waiting = this.inflight && nowMs < this.onDemandWaitUntil;
    if (!waiting) {
      if (nowMs < this.onDemandAllowedAt) return false;
      this.onDemandWaitUntil = nowMs + this.onDemandWaitMs;
      // Holds until the refresh ends and sets its own pause.
      this.onDemandAllowedAt = nowMs + this.onDemandFailureCooldownMs;
    }
    const refreshed = this.refresh();
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, this.onDemandWaitUntil - nowMs);
      timer.unref?.();
      void refreshed.finally(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return this.isDynamicModel(canonical, id);
  }

  /** Refresh now and every few hours until `signal` aborts. Never keeps the process alive. */
  startBackgroundRefresh(signal?: AbortSignal): void {
    if (!this.enabled() || signal?.aborted) return;
    void this.refresh({ signal });
    const timer = setInterval(() => void this.refresh({ signal }), REFRESH_INTERVAL_MS);
    timer.unref();
    signal?.addEventListener("abort", () => clearInterval(timer), { once: true });
  }
}

let activeStore: DynamicCatalogStore | undefined;
let storeSwitchCount = 0;

/** Created on first use, so nothing about this feature runs while the server loads. */
function store(): DynamicCatalogStore {
  activeStore ??= new DynamicCatalogStore({
    cache: () => new CatalogPackageCache(defaultCatalogCacheDir()),
  });
  return activeStore;
}

export function dynamicCatalogGeneration(): number {
  return store().generation + storeSwitchCount * 1_000_000;
}

export function isDynamicSubscriptionModel(provider: string, id: string): boolean {
  return store().isDynamicModel(provider, id);
}

/** Whether a Claude or Grok model has an installed, saved or published card. */
export function hasSubscriptionModelCard(provider: string, id: string): boolean {
  return store().hasKnownModel(provider, id);
}

export function subscriptionModelNeedsLookup(provider: string, modelId: string): boolean {
  return store().needsLookup(provider, modelId);
}

export function applyDynamicCatalogModels(models: MutableModels): void {
  store().applyToModels(models);
}

export function ensureDynamicCatalogModel(
  provider: string | null | undefined,
  modelId: string | null | undefined,
): Promise<boolean> {
  return store().ensureModel(provider, modelId);
}

export function startSecondfireDynamicCatalogRefresh(signal?: AbortSignal): void {
  store().startBackgroundRefresh(signal);
}

/** Test-only helper to swap the active process store with an isolated instance. */
export function useDynamicCatalogStoreForTests(replacement: DynamicCatalogStore): void {
  activeStore = replacement;
  storeSwitchCount += 1;
}

/** Test-only helper to restore a clean default process store. */
export function resetDynamicCatalogStoreForTests(): void {
  activeStore = undefined;
  storeSwitchCount += 1;
}
