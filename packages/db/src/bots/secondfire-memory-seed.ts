import { isSecondfirePilot } from "@secondfire/core";
import type { Prisma } from "../database/client.js";
import { runAsSystem, runAsSystemInTransaction } from "../database/row-security.js";

export function organizationOwnsSpaceMemory(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  spaceId: string,
) {
  if (!isSecondfirePilot() || !db.$queryRaw) return Promise.resolve(false);
  return runAsSystem("read the organization memory switch before bootstrapping", () =>
    db.$queryRaw<{ connected: boolean }[]>`
    SELECT EXISTS (
      SELECT FROM secondfire_organization_memory_connections c JOIN spaces s ON s."organizationId" = c.organization_id
      WHERE s.id = ${spaceId} AND c.status <> 'off'
    ) AS connected
  `.then(([row]) => row?.connected === true),
  );
}

export async function stageOrganizationBotMemory(
  tx: Prisma.TransactionClient,
  actor: { spaceId: string; userId: string },
  botId: string,
) {
  if (!isSecondfirePilot()) return false;
  return runAsSystemInTransaction(
    tx,
    "stage new bot memory at the organization provider",
    async () => {
      const [row] = await tx.$queryRaw<{ organization_id: string }[]>`
      INSERT INTO secondfire_arkbrain_bot_seeds (bot_id, author_id, organization_id)
      SELECT ${botId}, ${actor.userId}, c.organization_id
      FROM secondfire_organization_memory_connections c JOIN spaces s ON s."organizationId" = c.organization_id
      WHERE s.id = ${actor.spaceId} AND c.status <> 'off'
      RETURNING organization_id
    `;
      if (!row) return false;
      await tx.$queryRaw`SELECT 1 FROM secondfire_queue_memory_sync(${row.organization_id}, 90)`;
      await tx.$queryRaw`SELECT 1 FROM pg_notify('rakazo_events', json_build_object('topic', 'secondfire.memory.sync', 'payload', ${row.organization_id}::text)::text)`;
      return true;
    },
  );
}
