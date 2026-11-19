import type { KoalaUseOriginLabel } from "@rakazo/contracts";
import type { PrismaClient } from "./database/client.js";
import { koalaText } from "./encryption/koala-text.js";

export async function koalaUseCommonLabel(
  db: Pick<PrismaClient, "$queryRaw">,
  actor: { spaceId: string },
): Promise<KoalaUseOriginLabel | undefined> {
  const [company] = await db.$queryRaw<Array<{ shared: boolean }>>`
    SELECT count(*)>1 AS shared FROM space_members WHERE "spaceId"=${actor.spaceId}`;
  return company?.shared ? { scope: "common" } : undefined;
}

/** Called after the resource's visibility filters; the origin query also checks full readership. */
export async function koalaUseLabelRows<T extends { id: string }>(
  db: Pick<PrismaClient, "$queryRaw">,
  actor: { spaceId: string; userId: string },
  kind: "memory" | "scratchpad",
  rows: T[],
): Promise<Array<T & { useOrigin?: KoalaUseOriginLabel }>> {
  if (!rows.length) return rows;
  if (!(await koalaUseCommonLabel(db, actor))) return rows;
  const origins = await db.$queryRaw<
    Array<{ itemId: string; sourceThreadId: string; title: string }>
  >`
    SELECT o."itemId",o."sourceThreadId",c.title FROM koala_use_origins o JOIN koala_chats c ON c."threadId"=o."sourceThreadId"
    WHERE o.kind=${kind} AND o."spaceId"=${actor.spaceId} AND o."itemId"=ANY(${rows.map((row) => row.id)}::text[])
      AND o."chatScoped" AND o."sourceThreadId" IN (SELECT koala_use_full_threads(${actor.userId}))`;
  const names = new Map(
    await Promise.all(
      origins.map(
        async (row) =>
          [
            row.itemId,
            await koalaText(db, "koala_chats", row.sourceThreadId, actor.spaceId).open(
              "title",
              row.title,
            ),
          ] as const,
      ),
    ),
  );
  return rows.map((row) => ({
    ...row,
    useOrigin: names.has(row.id)
      ? { scope: "chat", chatTitle: names.get(row.id)! }
      : { scope: "common" },
  }));
}
