import type { AdapterContext, SecretStore } from "@secondfire/adapter-kit";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import { pilotEnabled } from "@secondfire/secondfire/runtime";
import type { EffectiveMemoryProvider } from "../../../memory/memory-provider-factory.js";
import type { ArkbrainEndpoint } from "./arkbrain-client.js";

type MemoryCredentials = Pick<SecretStore, "put" | "load">;
export type MemoryDependencies = { prisma: PrismaClient; secrets: MemoryCredentials };
export type MemoryDatabase = Prisma.TransactionClient;
export type MemoryRole = "manager" | "member" | "guest";
export type { ModelLocation } from "../../../models/secondfire-model-location.js";

export type MemoryConnection = ArkbrainEndpoint & {
  organization_id: string;
  provider: string;
  tenant_id: string;
  status: "off" | "active" | "migrating" | "migrating_back";
  revision: bigint;
  retry_after: Date | null;
  synced_revision: bigint;
  secret_id: string;
  settings: ArkbrainEndpoint["settings"] & { enclave_allowed?: boolean };
};

export async function readMemoryConnection(db: MemoryDatabase, organizationId: string) {
  const [connection] = await db.$queryRaw<MemoryConnection[]>`
    SELECT * FROM secondfire_organization_memory_connections WHERE organization_id = ${organizationId}
  `;
  return connection;
}

export async function spaceMemoryConnection(
  db: Pick<MemoryDatabase, "$queryRaw">,
  spaceId: string,
) {
  if (!pilotEnabled() || !db.$queryRaw) return undefined;
  const [connection] = await runAsSystem(
    "read the organization memory switch",
    () =>
      db.$queryRaw<MemoryConnection[]>`
      SELECT c.* FROM secondfire_organization_memory_connections c
      JOIN spaces s ON s."organizationId" = c.organization_id
      WHERE s.id = ${spaceId} AND c.status <> 'off'
    `,
  );
  return connection;
}

export async function saveMemoryCredential(
  db: MemoryDatabase,
  secrets: MemoryCredentials,
  organizationId: string,
  key: string,
  context: AdapterContext,
) {
  const stored = await secrets.put(key, context, { ephemeral: true });
  await db.secret.create({
    data: {
      id: stored.id,
      organizationId,
      kind: "organization-memory",
      ciphertext: stored.ciphertext,
    },
  });
  return stored.id;
}

export async function loadMemoryCredential(
  db: Pick<MemoryDatabase, "secret">,
  secrets: Pick<SecretStore, "load">,
  organizationId: string,
  secretId: string,
  signal?: AbortSignal,
) {
  const secret = await db.secret.findFirstOrThrow({
    where: { id: secretId, organizationId, kind: "organization-memory" },
    select: { ciphertext: true },
  });
  return secrets.load(secret.ciphertext, { recordId: secretId, signal });
}

export function organizationMemoryIdentity(connection: MemoryConnection) {
  return `org:${connection.organization_id}:${connection.tenant_id}`;
}

export const organizationMemorySyncTopic = "secondfire.memory.sync";
export const organizationMemorySecretKind = "organization-memory";
export const organizationMemoryLease = (organizationId: string) =>
  `org-memory-sync:${organizationId}`;

export async function readOrganizationMemoryProvider(
  db: Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "secret" | "$transaction">,
  secrets: Pick<SecretStore, "load">,
  spaceId: string,
): Promise<EffectiveMemoryProvider | undefined> {
  const connection = await spaceMemoryConnection(db, spaceId);
  if (!connection) return;
  const secret = await runAsSystem("read organization memory refusal", () =>
    db.secret.findFirst({
      where: { id: connection.secret_id, kind: organizationMemorySecretKind },
      select: { accountRefusedAt: true },
    }),
  );
  return {
    provider: connection.provider,
    settings: { baseUrl: connection.base_url },
    connectionVersion: organizationMemoryIdentity(connection),
    defaultMemoryScope: "shared",
    secretId: connection.secret_id,
    accountRefusedAt: secret?.accountRefusedAt ?? null,
    changeScope: spaceId,
    loadCredentials: async () => ({}),
    async createProvider() {
      const { createArkbrainMemoryProvider } = await import("./arkbrain-memory-provider.js");
      return createArkbrainMemoryProvider(db, secrets, connection);
    },
  };
}
