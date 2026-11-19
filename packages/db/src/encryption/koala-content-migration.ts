import type { PrismaClient } from "../database/client.js";
import { Prisma } from "../database/client.js";
import {
  ContentDecryptionError,
  ciphertextKeyId,
  decryptText,
  encryptText,
} from "./content-crypto.js";
import { contentEncryptionOf } from "./content-encryption.js";
import type { ContentMigrationMode, ContentMigrationProgress } from "./content-migration.js";

// These identifiers come exclusively from the catalog below. Input values remain bound parameters.
const specs = [
  { table: "koala_checks", owner: "spaceId", columns: ["situation", "expectedRule"] },
  { table: "koala_check_results", owner: "spaceId", columns: ["reason", "response"] },
  { table: "koala_chats", owner: "spaceId", id: "threadId", columns: ["title"] },
  { table: "pages", owner: "userId", columns: ["title"] },
  {
    table: "page_versions",
    owner: "pageId",
    parent: "pages",
    columns: ["title", "source", "code"],
  },
  {
    table: "koala_consultant_comments",
    owner: "shareId",
    parent: "koala_consultant_shares",
    columns: ["text"],
  },
  { table: "scratchpad_items", owner: "botId", columns: ["title", "notes"] },
  { table: "tickets", owner: "boardId", columns: ["title", "description"] },
  { table: "ticket_comments", owner: "ticketId", columns: ["body"] },
] satisfies Array<{
  table: string;
  owner: string;
  columns: string[];
  id?: string;
  parent?: string;
}>;
const ident = (name: string) => Prisma.raw(`"${name}"`);
const occupied = (table: string, column: string) =>
  table === "koala_chats"
    ? Prisma.sql`NULLIF(t.${ident(column)},'')`
    : Prisma.sql`t.${ident(column)}`;
export const koalaContentCounts = Prisma.join(
  specs.map(({ table, columns }) => {
    const hasText = columns.map((c) => Prisma.sql`${occupied(table, c)} IS NOT NULL`);
    const plain = columns.map((c) => Prisma.sql`${occupied(table, c)} !~ '^rkz1:[^:]+:'`);
    return Prisma.sql`SELECT ${table}::text AS "table", count(*) FILTER (WHERE ${Prisma.join(hasText, " OR ")}) AS rows,
    count(*) FILTER (WHERE ${Prisma.join(plain, " OR ")}) AS plaintext FROM ${ident(table)} t`;
  }),
  " UNION ALL ",
);

type Row = { id: string; spaceId: string; owner: string; fields: Array<string | null> };

export async function migrateKoalaContent(
  prisma: PrismaClient,
  options: {
    mode: ContentMigrationMode;
    batchSize?: number;
    dryRun?: boolean;
    signal?: AbortSignal;
    report?: (progress: ContentMigrationProgress) => void;
  },
) {
  const ring = contentEncryptionOf(prisma)?.ring;
  if (!ring) throw new Error("Content migration needs an encrypting database client");
  const results: ContentMigrationProgress[] = [];
  for (const spec of specs) {
    const { table, columns, owner, parent } = spec;
    const id = ident(spec.id ?? "id");
    const from = Prisma.sql`FROM ${ident(table)} t ${parent ? Prisma.sql`JOIN ${ident(parent)} p ON p.id=t.${ident(owner)}` : Prisma.empty}`;
    const select = Prisma.sql`SELECT t.${id} AS id, ${parent ? Prisma.raw('p."spaceId"') : Prisma.raw('t."spaceId"')} AS "spaceId",
      t.${ident(owner)} AS owner, ARRAY[${Prisma.join(columns.map((c) => occupied(table, c)))}] AS fields ${from}`;
    const progress = { table, scanned: 0, updated: 0 };
    let cursor = "";
    const take = options.batchSize ?? 200;
    for (;;) {
      options.signal?.throwIfAborted();
      const rows = await prisma.$queryRaw<
        Row[]
      >`${select} WHERE t.${id}>${cursor} ORDER BY t.${id} LIMIT ${take}`;
      if (!rows.length) break;
      const needs = async (row: Row, value: string | null) => {
        if (value === null) return false;
        const keyId = ciphertextKeyId(value);
        if (options.mode === "decrypt") return Boolean(keyId);
        if (!keyId) return true;
        if (options.mode !== "reencrypt") return false;
        return keyId !== (await ring.all(row.spaceId)).at(-1)?.id;
      };
      for (const row of rows) {
        if (!(await Promise.all(row.fields.map((v) => needs(row, v)))).some(Boolean)) continue;
        if (options.dryRun) {
          progress.updated++;
          continue;
        }
        const changed = await prisma.$transaction(async (tx) => {
          const [fresh] = await tx.$queryRaw<
            Row[]
          >`${select} WHERE t.${id}=${row.id} FOR UPDATE OF t`;
          if (!fresh) return 0;
          const sets: Prisma.Sql[] = [];
          for (const [index, column] of columns.entries()) {
            const value = fresh.fields[index];
            if (value == null || !(await needs(fresh, value))) continue;
            const loc = { table, column, rowId: fresh.id, owner: fresh.owner };
            const old = ciphertextKeyId(value);
            let plain = value;
            if (old) {
              const key = await ring.byId(old);
              if (key.spaceId !== fresh.spaceId) throw new ContentDecryptionError();
              plain = decryptText(key, loc, value);
            }
            const stored =
              options.mode === "decrypt"
                ? ciphertextKeyId(plain)
                  ? `\u200b${plain}`
                  : plain
                : encryptText(await ring.current(fresh.spaceId), loc, plain);
            sets.push(Prisma.sql`${ident(column)}=${stored}`);
          }
          if (!sets.length) return 0;
          return tx.$executeRaw`UPDATE ${ident(table)} SET ${Prisma.join(sets)} WHERE ${id}=${fresh.id}`;
        });
        progress.updated += changed;
      }
      progress.scanned += rows.length;
      options.report?.({ ...progress });
      cursor = rows.at(-1)!.id;
      if (rows.length < take) break;
    }
    results.push(progress);
  }
  return results;
}
