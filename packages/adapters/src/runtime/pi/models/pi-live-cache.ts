/**
 * Deployment-wide catalog probing switch; tests opt in with injected transports. Unset or blank
 * means on. Anything but off/false/0/no or on/true/1/yes is refused, so a spelling the operator
 * meant as "off" can't leave outbound catalog fetches running.
 */
export function liveModelCatalogEnabled(source: NodeJS.ProcessEnv = process.env): boolean {
  const value = source.RAKAZO_LIVE_MODEL_CATALOG?.trim().toLowerCase();
  if (!value || ["on", "true", "1", "yes"].includes(value)) return true;
  if (["off", "false", "0", "no"].includes(value)) return false;
  throw new Error("RAKAZO_LIVE_MODEL_CATALOG must be on or off");
}

export type CatalogFetch<T> =
  | { attempted: false; remember?: boolean; forget?: boolean }
  | { attempted: true; models: T[] | undefined; needsConfirmation?: boolean };
type Entry<T> = {
  version?: string;
  models?: T[];
  candidate?: T[];
  expiresAt: number;
  fetchedAt: number;
};

/** Shared SWR lifecycle for account and API-key catalogs. Invalidation fences in-flight writes. */
export class LiveCatalogCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly inflight = new Map<
    string,
    { version?: string; promise: Promise<T[] | undefined> }
  >();
  constructor(
    private readonly options: {
      now?: () => number;
      ttlMs: number;
      failureTtlMs: number;
      waitMs: number;
      deadlineMs: number;
      staleMaxAgeMs: number;
      maxEntries: number;
    },
  ) {}

  invalidate(prefix: string): void {
    for (const map of [this.entries, this.inflight]) {
      for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
    }
  }

  async read(
    key: string,
    fetchModels: (signal: AbortSignal, fresh?: T[]) => Promise<CatalogFetch<T>>,
    waitMs = this.options.waitMs,
    version?: string,
  ): Promise<T[] | undefined> {
    const entry = this.entries.get(key);
    const sameVersion = entry?.version === version;
    const current = this.inflight.get(key);
    if (
      sameVersion &&
      entry &&
      entry.expiresAt > this.now() &&
      (!current || current.version === version)
    )
      return this.trusted(entry);
    let pending = current?.version === version ? current?.promise : undefined;
    if (!pending) {
      if (!current && this.inflight.size >= this.options.maxEntries)
        return sameVersion && entry ? this.trusted(entry) : undefined;
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), this.options.deadlineMs);
      const aborted = new Promise<CatalogFetch<T>>((resolve) =>
        controller.signal.addEventListener(
          "abort",
          () => resolve({ attempted: true, models: undefined }),
          { once: true },
        ),
      );
      const fresh =
        entry && entry.fetchedAt + this.options.ttlMs > this.now()
          ? this.trusted(entry)
          : undefined;
      const work = (async () =>
        fetchModels(controller.signal, sameVersion ? undefined : fresh))().catch(
        (): CatalogFetch<T> => ({ attempted: true, models: undefined }),
      );
      pending = Promise.race([work, aborted]).then((outcome) => {
        clearTimeout(deadline);
        if (this.inflight.get(key)?.promise !== pending) return undefined;
        this.inflight.delete(key);
        if (!outcome.attempted && !outcome.remember) {
          if (outcome.forget) this.entries.delete(key);
          return undefined;
        }
        if (outcome.attempted && fresh && outcome.models === fresh && entry) {
          // The credential rotated while the catalog was fresh. Keep the original deadlines.
          this.entries.set(key, { ...entry, version });
          return fresh;
        }
        // A successful but unfamiliar account list needs a second, independent matching probe.
        const reported = outcome.attempted ? outcome.models : undefined;
        const needsConfirmation = outcome.attempted && outcome.needsConfirmation;
        const matches = (prior?: T[]) =>
          prior !== undefined &&
          prior.length === reported?.length &&
          prior.every((value, i) => value === reported[i]);
        const pendingConfirmation =
          needsConfirmation && !matches(entry?.candidate) && !matches(entry && this.trusted(entry));
        const models = pendingConfirmation
          ? undefined
          : reported?.length || needsConfirmation
            ? reported
            : undefined;
        const next = models
          ? { models, fetchedAt: this.now(), expiresAt: this.now() + this.options.ttlMs }
          : {
              candidate: pendingConfirmation ? reported : undefined,
              models: outcome.attempted && entry ? this.trusted(entry) : undefined,
              fetchedAt: entry?.fetchedAt ?? this.now(),
              expiresAt: this.now() + this.options.failureTtlMs,
            };
        if (!this.entries.has(key) && this.entries.size >= this.options.maxEntries)
          this.entries.delete(this.entries.keys().next().value!);
        this.entries.set(key, { ...next, version });
        return next.models;
      });
      this.inflight.set(key, { version, promise: pending });
    }
    if ((entry && sameVersion) || waitMs === 0)
      return sameVersion && entry ? this.trusted(entry) : undefined;
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(undefined), waitMs);
      void pending.then((models) => {
        clearTimeout(timer);
        resolve(models);
      });
    });
  }
  private now() {
    return (this.options.now ?? Date.now)();
  }
  private trusted(entry: Entry<T>) {
    return entry.fetchedAt + this.options.staleMaxAgeMs > this.now() ? entry.models : undefined;
  }
}
