import type { Prisma, PrismaClient } from "./database/client.js";
import { koalaUseMetadata } from "./koala-use-metadata.js";
import { koalaUseOperationMemo } from "./koala-use-operation.js";
import { koalaUseOrigin, koalaUseRecordOrigin } from "./koala-use-origin.js";

export type KoalaUseRecordScope = {
  spaceId: string;
  userId?: string;
  botId?: string;
  runId?: string;
};

/** Tenant screens use RLS; a worker's signed system connection needs an explicit predicate. */
export async function koalaUseRecordWhere(
  db: Pick<PrismaClient, "$queryRaw">,
  kind: string,
  input: KoalaUseRecordScope,
) {
  if (!input.runId) return {};
  if (!input.userId) throw new Error("Resource not found");
  const context = { ...input, userId: input.userId };
  const origin = await koalaUseOrigin(db, context);
  if (kind === "memory" && !origin?.internalAudience) return { id: { in: [] as string[] } };
  const threads =
    origin?.personal && (!origin.solo || origin.hasPrivateData)
      ? await koalaUseOperationMemo(
          db,
          `readers:${input.spaceId}:${input.userId}:${origin.sourceThreadId}`,
          async () => {
            const rows = await koalaUseMetadata(
              db,
              () =>
                db.$queryRaw<
                  Array<{ id: string }>
                >`SELECT koala_levels_private_sources(${input.spaceId},${input.userId},${origin.sourceThreadId}) AS id`,
            );
            return rows.map((row) => row.id);
          },
        )
      : [];
  // Prisma translates these inverse relations to SQL EXISTS / NOT EXISTS subqueries.
  // An absent row remains common; a private row with a deleted source stays hidden.
  return {
    AND: [
      {
        OR: [
          { koalaUseOrigin: { is: null } },
          { koalaUseOrigin: { is: { chatScoped: false } } },
          ...(threads.length
            ? [{ koalaUseOrigin: { is: { chatScoped: true, sourceThreadId: { in: threads } } } }]
            : []),
        ],
      },
    ],
  };
}

/** Resource and provenance become visible together or roll back together. */
export async function koalaUseCreateRecord<T extends { id: string }>(
  db: PrismaClient,
  kind: string,
  input: KoalaUseRecordScope,
  create: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  if (!input.runId) return create(db);
  if (!input.userId) throw new Error("Resource not found");
  const context = { ...input, userId: input.userId };
  return db.$transaction(async (tx) => {
    const origin = await koalaUseOrigin(tx, context, true);
    const row = await create(tx);
    await koalaUseRecordOrigin(tx, kind, row.id, origin);
    return row;
  });
}
