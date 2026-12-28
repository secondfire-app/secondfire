import type { PoolClient } from "@secondfire/db";
import { REQUIRED_CONTENT } from "./secondfire-transfer-tables.js";
import type { TransferScope } from "./transfer-selection.js";
import { TransferError } from "./transfer-selection.js";

/**
 * Refuses Spaces that hold what a transfer would leave behind, saying what in plain words. The
 * export asks before it writes, and `delete-source` again for what was added since.
 */
export async function requireOnlyMovableContent(
  client: PoolClient,
  scope: TransferScope,
  step: "exported" | "deleted",
) {
  const found: string[] = [];
  for (const [label, tables] of Object.entries(REQUIRED_CONTENT)) {
    const { rows } = await client.query<{ found: boolean }>(
      `WITH transfer_params AS (SELECT $1::text[] AS a, $2::text[] AS b, $3::text[] AS c)
       SELECT ${Object.entries(tables)
         .map(([table, where]) => `EXISTS (SELECT 1 FROM ${table} WHERE ${where})`)
         .join(" OR ")} AS found FROM transfer_params`,
      [scope.spaceIds, scope.userIds, scope.organizationIds],
    );
    if (rows[0]?.found) found.push(label);
  }
  if (found.length)
    throw new TransferError(
      `These Spaces use Secondfire features a transfer cannot copy yet: ${found.join("; ")}. ` +
        `Nothing was ${step} and nothing changed. ` +
        "To move the whole install, restore a database backup instead.",
    );
}
