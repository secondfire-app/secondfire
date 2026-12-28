import type { AdapterContext, SecretStore } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import {
  MemoryConsentRequiredError,
  MemoryPersonKeyRequiredError,
  MemoryStoreUnavailableError,
} from "../../../memory/secondfire-memory-errors.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import { organizationMemoryAgentLocation } from "./arkbrain-location.js";
import type { MemoryConnection } from "./organization-memory.js";
import { loadMemoryCredential } from "./organization-memory.js";
import type { ArkbrainConsent } from "./secondfire-arkbrain-consent.js";
import { requestArkbrainConsent } from "./secondfire-arkbrain-consent.js";

type Database = Pick<PrismaClient, "$queryRaw" | "secret" | "$transaction">;
type Access = {
  secret_id: string | null;
  remote_id: string;
  external_consent: ArkbrainConsent | null;
  revision: bigint;
  group_scope: string;
  group_id: string;
  remote_space_id: string;
  person_scope: string;
  person_id: string;
  channel_id: string | null;
  role: "manager" | "member" | "guest";
};

export const lockArkbrainMemberWrites = (
  db: Pick<Database, "$queryRaw">,
  org: string,
  spaceId: string,
  userId: string,
) =>
  db.$queryRaw`SELECT 1 AS locked FROM secondfire_lock_arkbrain_member_writes(${org}, ${spaceId}, ${userId})`;

export async function withArkbrainAccess<T>(
  db: Database,
  secrets: Pick<SecretStore, "load">,
  connection: MemoryConnection,
  context: AdapterContext,
  credential: "human" | "agent",
  operation: (access: Access, client: Awaited<ReturnType<typeof arkbrainClient>>) => Promise<T>,
  writing = false,
): Promise<T> {
  const org = connection.organization_id;
  const location = organizationMemoryAgentLocation(context.modelLocation);
  const room = context.privateMemberUserId ? "private" : "shared";
  if (context.privateMemberUserId && context.privateMemberUserId !== context.userId)
    throw new MemoryStoreUnavailableError();
  const kind = credential === "human" ? "person" : `${room}:${location}`;
  const use = async (tx: Pick<Database, "$queryRaw" | "secret">) => {
    if (writing) await lockArkbrainMemberWrites(tx, org, context.spaceId, context.userId);
    const read = async () => {
      const [access] = await tx.$queryRaw<Access[]>`
        SELECT a.secret_id, a.remote_id, a.external_consent, m.access_revision AS revision,
          g.scope_id AS group_scope, g.remote_id AS group_id, g.remote_space_id,
          p.scope_id AS person_scope, p.remote_id AS person_id, m.synced_role AS role, channel.remote_id AS channel_id
        FROM secondfire_organization_memory_connections c
        JOIN spaces s ON s."organizationId" = c.organization_id AND s.id = ${context.spaceId}
        JOIN secondfire_organization_memory_links m ON m.organization_id = c.organization_id
          AND m.space_id = s.id AND m.user_id = ${context.userId} AND m.kind = 'membership'
        JOIN secondfire_organization_memory_links a ON a.organization_id = m.organization_id
          AND a.user_id = m.user_id AND a.kind = ${kind}
          AND a.space_id = CASE WHEN ${kind} = 'person' THEN '' ELSE m.space_id END
        JOIN secondfire_organization_memory_links g ON g.organization_id = m.organization_id
          AND g.space_id = m.space_id AND g.user_id = '' AND g.kind = 'group'
        JOIN secondfire_organization_memory_links p ON p.organization_id = m.organization_id
          AND p.space_id = '' AND p.user_id = m.user_id AND p.kind = 'person'
        LEFT JOIN secondfire_organization_memory_links channel ON channel.organization_id = m.organization_id
          AND channel.space_id = '' AND channel.user_id = '' AND channel.kind = 'chat-channel'
        WHERE c.organization_id = ${org} AND c.tenant_id = ${connection.tenant_id}::uuid
          AND c.status = 'active' AND c.base_url = ${connection.base_url} AND c.secret_id = ${connection.secret_id}
          AND (${location} <> 'enclave' OR c.settings->>'enclave_allowed' = 'true')
          AND NOT m.pending_sync AND NOT COALESCE(m.applied_state @> '{"exiting":true}'::jsonb, false) AND m.synced_role = secondfire_memory_role(s.id, m.user_id)
          AND (${kind} = 'person' OR (a.secret_id IS NOT NULL AND p.secret_id IS NOT NULL)) AND (${kind} = 'person' AND NOT ${context.runId != null} OR ${location} = 'local' OR NOT EXISTS (
            SELECT 1 FROM secondfire_model_level_blocks b WHERE b.space_id = s.id AND b.level = 'pubblico'
          ))
      `;
      return access;
    };
    const access = await read();
    if (!access) throw new MemoryStoreUnavailableError();
    if (!access.secret_id) throw new MemoryPersonKeyRequiredError();
    const key = await loadMemoryCredential(tx, secrets, org, access.secret_id, context.signal);
    const client = await arkbrainClient(connection, key, context.signal);
    const externalRead = credential === "agent" && location === "external" && !writing;
    if (externalRead && access.external_consent !== "granted") {
      await requestArkbrainConsent(tx, context, access.remote_id, access.external_consent);
      throw new MemoryConsentRequiredError();
    }
    const result = await operation(access, client).catch(async (error: unknown) => {
      if (
        externalRead &&
        error instanceof ArkbrainRequestError &&
        error.code === "consent_required"
      ) {
        await requestArkbrainConsent(tx, context, access.remote_id, access.external_consent);
        throw new MemoryConsentRequiredError();
      }
      throw error;
    });
    const current = await read();
    if (externalRead && current && current.external_consent !== "granted")
      throw new MemoryConsentRequiredError();
    if (current?.revision !== access.revision || current.secret_id !== access.secret_id)
      throw new MemoryStoreUnavailableError();
    return result;
  };
  const reason = "authorize Arkbrain memory for the current member and room";
  return runAsSystem(reason, () => (writing ? db.$transaction(use, { timeout: 60_000 }) : use(db)));
}
