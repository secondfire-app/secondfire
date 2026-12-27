import type { PrismaClient } from "../database/client.js";
import { ciphertextKeyId, decryptText, encryptText } from "./content-crypto.js";
import type { ContentKeyRing } from "./content-keys.js";
import type { ContentMigrationProgress } from "./content-migration.js";

export async function resealPhoneBlocks(
  prisma: PrismaClient,
  ring: ContentKeyRing,
  options: {
    batchSize?: number;
    dryRun?: boolean;
    signal?: AbortSignal;
    report?: (progress: ContentMigrationProgress) => void;
  },
) {
  const progress = { table: "phone_callback_blocks", scanned: 0, updated: 0 };
  const size = options.batchSize ?? 200;
  let space = "",
    token = "";
  for (;;) {
    options.signal?.throwIfAborted();
    const rows = await prisma.$queryRaw<
      { spaceId: string; destination: string; details: string }[]
    >`SELECT "spaceId",destination,details FROM phone_callback_blocks WHERE ("spaceId",destination)>(${space},${token}) ORDER BY "spaceId",destination LIMIT ${size}`;
    for (const row of rows) {
      space = row.spaceId;
      token = row.destination;
      progress.scanned++;
      const key = await ring.current(space);
      const previous = ciphertextKeyId(row.details);
      if (!previous) throw new Error("Missing encrypted block details");
      if (previous === key.id) continue;
      const location = { table: progress.table, column: "details", owner: space, rowId: token };
      const old = await ring.byId(previous);
      if (old.spaceId !== space) throw new Error("Mismatched block key");
      const plain = decryptText(old, location, row.details);
      if (options.dryRun) {
        progress.updated++;
        continue;
      }
      // Compare the old ciphertext too. Never overwrite a replacement block.
      const details = encryptText(key, location, plain);
      progress.updated +=
        await prisma.$executeRaw`UPDATE phone_callback_blocks SET details=${details} WHERE "spaceId"=${space} AND destination=${token} AND details=${row.details}`;
    }
    if (rows.length) options.report?.({ ...progress });
    if (rows.length < size) return progress;
  }
}
