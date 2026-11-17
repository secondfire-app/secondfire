import type { Prisma, PrismaClient } from "./client.js";
import { koalaUseHiddenItems, koalaUseOrigin, koalaUseRecordOrigin } from "./koala-use-origin.js";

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
  return { id: { notIn: await koalaUseHiddenItems(db, kind, { ...input, userId: input.userId }) } };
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
