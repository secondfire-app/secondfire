import type { SecretStore } from "@rakazo/adapter-kit";
import type { ModelCatalogEntry } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { isModelProviderAllowed } from "./model-provider-policy.js";
import type { ProviderCatalogCache } from "./runtime/pi/models/pi-live-catalog.js";
import { liveCatalogEntry } from "./runtime/pi/models/pi-live-catalog.js";
import { listPiCatalog } from "./runtime/pi/models/pi-models.js";

/** Merge each Grok subscription's answer into the same catalog used by Settings and chat. */
export async function withXaiSubscriptionModels(
  prisma: Pick<PrismaClient, "secret">,
  secrets: Pick<SecretStore, "load">,
  userId: string,
  connections: readonly { id: string; secretId: string; provider: string }[],
  catalog: ModelCatalogEntry[],
  cache: ProviderCatalogCache,
  onExpired?: (secretId: string, rejectedCiphertext?: string) => void,
): Promise<ModelCatalogEntry[]> {
  const owners = connections.filter((owner) => owner.provider === "xai");
  if (!owners.length || !cache.enabled || !isModelProviderAllowed("xai", "oauth")) return catalog;
  const existing = catalog.filter(
    (entry) => entry.provider === "xai" && entry.protocol !== "decisions",
  );
  if (existing.some((entry) => entry.managed)) return catalog;
  const rows = await prisma.secret.findMany({
    where: { userId, spaceId: null, id: { in: owners.map((owner) => owner.secretId) } },
    select: { id: true, ciphertext: true },
  });
  const bySecret = new Map(
    await Promise.all(
      rows.map(async (row) => {
        const ids = await cache.readXaiSubscription(row, secrets, onExpired);
        return [row.id, ids && new Set(ids)] as const;
      }),
    ),
  );
  if (![...bySecret.values()].some((ids) => ids !== undefined)) return catalog;

  const priorModels = new Map(existing.map((entry) => [entry.id, entry]));
  const byId = new Map(priorModels);
  const bundled = new Map(
    listPiCatalog()
      .filter((entry) => entry.provider === "xai")
      .map((entry) => [entry.id, entry]),
  );
  for (const ids of bySecret.values()) {
    for (const id of ids ?? []) {
      if (byId.has(id)) continue;
      const entry = bundled.get(id) ?? liveCatalogEntry("xai", id);
      if (entry) byId.set(id, { ...entry, auth: "oauth" });
    }
  }
  const merged: ModelCatalogEntry[] = [];
  for (const entry of byId.values()) {
    const prior = priorModels.get(entry.id);
    const serving = owners.filter((owner) => {
      const ids = bySecret.get(owner.secretId);
      return ids
        ? ids.has(entry.id)
        : Boolean(prior && (!prior.credentialIds || prior.credentialIds.includes(owner.id)));
    });
    if (serving.length) merged.push({ ...entry, credentialIds: serving.map((owner) => owner.id) });
  }
  const first = catalog.findIndex(
    (entry) => entry.provider === "xai" && entry.protocol !== "decisions",
  );
  const remaining = catalog.filter(
    (entry) => entry.provider !== "xai" || entry.protocol === "decisions",
  );
  remaining.splice(first < 0 ? remaining.length : first, 0, ...merged);
  return remaining;
}
