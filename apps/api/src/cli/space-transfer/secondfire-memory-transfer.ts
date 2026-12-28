import type { PoolClient } from "@secondfire/db";
import { TransferError } from "./transfer-selection.js";

export async function requireLocalSpaceMemory(client: PoolClient, spaceIds: string[]) {
  const { rows } = await client.query(
    "SELECT to_regclass('secondfire_organization_memory_connections') AS table_name",
  );
  if (!rows[0]?.table_name) return;
  const connected = await client.query(
    `SELECT 1 FROM spaces s
     JOIN secondfire_organization_memory_connections c ON c.organization_id = s."organizationId"
     WHERE s.id = ANY($1) AND c.status <> 'off' LIMIT 1`,
    [spaceIds],
  );
  const restricted = await client.query(
    "SELECT to_regclass('secondfire_restricted_memory_threads') AS table_name",
  );
  if (restricted.rows[0]?.table_name) {
    const marked = await client.query(
      `SELECT 1 FROM threads t JOIN secondfire_restricted_memory_threads r ON r.thread_id = t.id
       WHERE t."spaceId" = ANY($1) LIMIT 1`,
      [spaceIds],
    );
    if (marked.rowCount)
      throw new TransferError("These Spaces contain threads protected by organization memory.");
  }
  if (connected.rowCount)
    throw new TransferError(
      "Return organization memory to Secondfire and disconnect it before transferring these Spaces.",
    );
}
