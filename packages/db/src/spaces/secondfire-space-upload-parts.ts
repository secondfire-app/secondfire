import type { Prisma } from "../database/client.js";

export async function spaceUploadPartKeys(tx: Prisma.TransactionClient, spaceId: string) {
  const parts = await tx.artifactUploadPart.findMany({
    where: { spaceId },
    select: { storageKey: true, replacedStorageKey: true, writingUntil: true },
  });
  const now = new Date();
  // The deletion holds the exclusive Space lock, so no writer can reserve another key.
  if (parts.some((part) => part.writingUntil && part.writingUntil > now)) return undefined;
  return parts.flatMap(({ storageKey, replacedStorageKey }) =>
    [storageKey, replacedStorageKey].filter(
      (key): key is string => !!key && !key.startsWith("pending:"),
    ),
  );
}
