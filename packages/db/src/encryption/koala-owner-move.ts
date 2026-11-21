import { getLogger } from "@rakazo/logging";
import type { Prisma } from "../database/client.js";
import { contentEncryptionOf, ENCRYPTED_MODELS } from "./content-encryption.js";
import { ROW_OWNER } from "./content-keys.js";

/** Encrypted models whose owner in the AAD is a person (`userId`), who can change. */
export type KoalaOwnerMovable = "Thread" | "Page" | "MemoryDocument" | "MeetingSession";

type Row = Record<string, unknown> & { id: string };

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * Koala fork, collaudo 21/11/2026: content is sealed with its row's owner in the AAD. When the
 * original moved a row to another person (a removed member's chats to the space's owner, a
 * meeting to another booker), its sealed text stayed bound to the old owner and could not be
 * read any more, the same family as the owner's «Encrypted content could not be decrypted» of
 * 20/11. Call it inside the transaction that moves the rows: it reads the sealed text as it is,
 * runs `move`, then seals the same text for each row's new owner and tells this process's key
 * ring who owns the row now. A row whose text was already unreadable is left as it was.
 */
export async function koalaKeepSealedThroughOwnerMove<T>(
  tx: Prisma.TransactionClient,
  model: KoalaOwnerMovable,
  ids: readonly string[],
  move: () => Promise<T>,
): Promise<T> {
  const encryption = contentEncryptionOf(tx);
  if (!encryption || !ids.length) return move();
  const spec = ENCRYPTED_MODELS[model]!;
  const owner = ROW_OWNER[spec.table];
  const fields = Object.keys(spec.fields);
  const sealed = await readSealed(tx, model, spec.table, owner, fields, ids);
  const opened: Row[] = [];
  for (const row of sealed) {
    try {
      await encryption.openRows(model, [row]);
      opened.push(row);
    } catch (error) {
      getLogger().warn("sealed content already unreadable before its owner moved", {
        "koala.table": spec.table,
        "koala.row": row.id,
        error,
      });
    }
  }
  const moved = await move();
  if (!opened.length) return moved;
  const now = await tx.$queryRawUnsafe<Array<{ id: string; owner: string; spaceId: string }>>(
    `SELECT id, ${quote(owner)} AS owner, "spaceId" FROM ${quote(spec.table)} WHERE id = ANY($1::text[])`,
    opened.map((row) => row.id),
  );
  const current = new Map(now.map((row) => [row.id, row]));
  for (const row of opened) {
    const after = current.get(row.id);
    if (!after || after.owner === row[owner]) continue;
    const resealed = (await encryption.sealRow(model, {
      ...row,
      [owner]: after.owner,
      spaceId: after.spaceId,
    })) as Row;
    for (const field of fields) {
      if (row[field] === null || row[field] === undefined) continue;
      // Raw on purpose: the value is sealed already. For a chat with an agent the trigger
      // koala_chats_store_summary keeps the summary in koala_chats_summaries, as for any write.
      await tx.$executeRawUnsafe(
        `UPDATE ${quote(spec.table)} SET ${quote(field)} = $1 WHERE id = $2`,
        resealed[field],
        row.id,
      );
    }
    encryption.ring.remember(spec.table, row.id, { spaceId: after.spaceId, owner: after.owner });
  }
  return moved;
}

/** The rows' sealed text, with what the key ring needs to open it (id, owner, space). */
function readSealed(
  tx: Prisma.TransactionClient,
  model: KoalaOwnerMovable,
  table: string,
  owner: string,
  fields: string[],
  ids: readonly string[],
): Promise<Row[]> {
  // Koala keeps a chat's compacted history in koala_chats_summaries, at the Thread location.
  if (model === "Thread")
    return tx.$queryRaw<Row[]>`
      SELECT t.id, t."userId", t."spaceId",
        COALESCE(s.summary, t."historyCompactionSummary") AS "historyCompactionSummary"
      FROM threads t LEFT JOIN koala_chats_summaries s ON s."threadId" = t.id
      WHERE t.id = ANY(${[...ids]}::text[])
        AND COALESCE(s.summary, t."historyCompactionSummary") IS NOT NULL`;
  const columns = ["id", owner, "spaceId", ...fields].map(quote).join(", ");
  const present = fields.map((field) => `${quote(field)} IS NOT NULL`).join(" OR ");
  return tx.$queryRawUnsafe<Row[]>(
    `SELECT ${columns} FROM ${quote(table)} WHERE id = ANY($1::text[]) AND (${present})`,
    [...ids],
  );
}
