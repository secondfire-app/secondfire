import { ClientError } from "@secondfire/core";
import { runAsSystem } from "@secondfire/db";
import * as z from "zod";
import { MemoryStoreUnavailableError } from "../../../memory/secondfire-memory-errors.js";
import { ArkbrainRequestError, arkbrainClient } from "./arkbrain-client.js";
import type { MemoryDatabase, MemoryDependencies } from "./organization-memory.js";
import { loadMemoryCredential } from "./organization-memory.js";

export type ArkbrainConsent = "requested" | "granted" | "withdrawn";

type Actor = { spaceId: string; userId: string };
type ConsentLink = {
  id: string;
  room: "shared" | "private";
  state: ArkbrainConsent;
};

export async function requestArkbrainConsent(
  db: Pick<MemoryDatabase, "$queryRaw">,
  actor: Actor,
  id: string,
  previous: ArkbrainConsent | null,
) {
  if (previous !== null && previous !== "granted") return;
  await db.$queryRaw`
    WITH requested AS (
      UPDATE secondfire_organization_memory_links SET external_consent = 'requested'
      WHERE space_id = ${actor.spaceId} AND user_id = ${actor.userId} AND remote_id = ${id}::uuid
        AND kind IN ('shared:external', 'private:external')
        AND external_consent IS NOT DISTINCT FROM ${previous}::text
      RETURNING user_id
    )
    SELECT pg_notify('rakazo_events', json_build_object(
      'topic', 'organization-changes:' || user_id, 'payload', '')::text)::text FROM requested
  `;
}

export async function arkbrainConsentSettings(
  { prisma }: Pick<MemoryDependencies, "prisma">,
  actor: Actor,
) {
  return runAsSystem("list the current person's Arkbrain consent", async () => {
    const [active] = await prisma.$queryRaw<{ enabled: boolean }[]>`
      SELECT EXISTS (
        SELECT FROM spaces s JOIN secondfire_organization_memory_connections c ON c.organization_id = s."organizationId"
        JOIN secondfire_organization_memory_links p ON p.organization_id = c.organization_id
          AND p.kind = 'person' AND p.user_id = ${actor.userId}
        WHERE s.id = ${actor.spaceId} AND c.status = 'active'
          AND secondfire_memory_role(s.id, p.user_id) IN ('member', 'manager')
      ) AS enabled
    `;
    const grants = await prisma.$queryRaw<ConsentLink[]>`
      SELECT a.remote_id AS id, split_part(a.kind, ':', 1) AS room, a.external_consent AS state
      FROM secondfire_organization_memory_links a
      JOIN secondfire_organization_memory_connections c ON c.organization_id = a.organization_id
      JOIN secondfire_organization_memory_links m ON m.organization_id = a.organization_id
        AND m.space_id = a.space_id AND m.user_id = a.user_id AND m.kind = 'membership'
      WHERE a.space_id = ${actor.spaceId} AND a.user_id = ${actor.userId}
        AND a.kind IN ('shared:external', 'private:external') AND a.external_consent IS NOT NULL
        AND c.status = 'active' AND NOT COALESCE(m.applied_state @> '{"exiting":true}'::jsonb, false)
        AND secondfire_memory_role(a.space_id, a.user_id) IS NOT NULL
      ORDER BY a.kind
    `;
    return { enabled: active?.enabled === true, grants };
  });
}

export async function changeArkbrainConsent(
  { prisma, secrets }: MemoryDependencies,
  actor: Actor,
  input: { id: string; grant: boolean },
  signal: AbortSignal,
) {
  return runAsSystem("change the current person's Arkbrain consent", () =>
    prisma.$transaction(
      async (tx) => {
        const [link] = await tx.$queryRaw<
          {
            organization_id: string;
            base_url: string;
            settings: { endpointTrust?: string };
            secret_id: string | null;
            state: ArkbrainConsent;
          }[]
        >`
        SELECT a.organization_id, c.base_url, c.settings, p.secret_id, a.external_consent AS state
        FROM secondfire_organization_memory_links a
        JOIN secondfire_organization_memory_connections c ON c.organization_id = a.organization_id
        JOIN secondfire_organization_memory_links p ON p.organization_id = a.organization_id
          AND p.user_id = a.user_id AND p.kind = 'person' AND p.space_id = ''
        JOIN secondfire_organization_memory_links m ON m.organization_id = a.organization_id
          AND m.user_id = a.user_id AND m.space_id = a.space_id AND m.kind = 'membership'
        WHERE a.space_id = ${actor.spaceId} AND a.user_id = ${actor.userId}
          AND a.remote_id = ${input.id}::uuid AND a.kind IN ('shared:external', 'private:external')
          AND a.external_consent IS NOT NULL AND c.status = 'active'
          AND NOT COALESCE(m.applied_state @> '{"exiting":true}'::jsonb, false)
          AND secondfire_memory_role(a.space_id, a.user_id) IS NOT NULL
        FOR UPDATE OF a
      `;
        if (!link)
          throw new ClientError("NOT_FOUND", "This memory consent request is unavailable.");
        if (!link.secret_id) throw new MemoryStoreUnavailableError();
        const state = input.grant ? "granted" : "withdrawn";
        if (link.state === state) return;
        const key = await loadMemoryCredential(
          tx,
          secrets,
          link.organization_id,
          link.secret_id,
          signal,
        );
        const client = await arkbrainClient(link, key, signal);
        const path = `/v1/agents/${input.id}/consent`;
        try {
          if (input.grant) await client("PUT", path, z.object({ consent_id: z.uuid() }));
          else await client("DELETE", path, z.undefined());
        } catch (error) {
          if (error instanceof ArkbrainRequestError) throw new MemoryStoreUnavailableError();
          throw error;
        }
        await tx.$executeRaw`
        UPDATE secondfire_organization_memory_links SET external_consent = ${state}
        WHERE organization_id = ${link.organization_id} AND space_id = ${actor.spaceId}
          AND user_id = ${actor.userId} AND remote_id = ${input.id}::uuid
      `;
        await tx.$queryRaw`SELECT pg_notify('rakazo_events', json_build_object(
        'topic', 'organization-changes:' || ${actor.userId}::text, 'payload', '')::text)::text`;
      },
      { timeout: 65_000 },
    ),
  );
}
