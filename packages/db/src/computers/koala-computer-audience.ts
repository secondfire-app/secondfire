import { createHash } from "node:crypto";
import { ClientError } from "@rakazo/core";
import type { Computer, PrismaClient } from "../database/client.js";
import { koalaUseMetadata } from "../koala-use-metadata.js";
import { ensureComputerRecord } from "./computers.js";

type AudienceDb = Pick<PrismaClient, "$queryRaw">;
type DiskAudience = Pick<Computer, "koalaQuarantined" | "koalaBaseId" | "koalaAudienceKey">;
type Work = { spaceId: string; userId: string; botId: string; runId?: string };
const changed = () =>
  new ClientError(
    "FORBIDDEN",
    "I destinatari del computer sono cambiati. Riapri la conversazione.",
  );
async function audience(db: AudienceDb, scope: Work) {
  if (!scope.runId) return ["manual", scope.userId];
  const [row] = await koalaUseMetadata(
    db,
    () => db.$queryRaw<{ thread: string; generation: number; readers: string[] }[]>`
    SELECT t.id AS thread,t."historyCompactionGeneration" AS generation,
      ARRAY(SELECT a.person FROM koala_levels_audience(r."spaceId",t.id) a ORDER BY a.person) AS readers
    FROM runs r JOIN threads t ON t.id=r."threadId"
    WHERE r.id=${scope.runId} AND r."userId"=${scope.userId} AND r."spaceId"=${scope.spaceId} AND r."botId"=${scope.botId}`,
  );
  if (!row || !row.readers.includes(scope.userId)) throw changed();
  return ["chat", row.thread, row.generation, ...row.readers];
}
async function audienceKey(db: AudienceDb, scope: Work, baseId: string) {
  return createHash("sha256")
    .update(JSON.stringify([scope.spaceId, baseId, scope.botId, ...(await audience(db, scope))]))
    .digest("hex");
}
export async function assertKoalaComputerAudience(
  db: AudienceDb,
  scope: Work,
  computer: DiskAudience,
) {
  if (computer.koalaQuarantined) throw changed();
  if (
    computer.koalaBaseId &&
    (await audienceKey(db, scope, computer.koalaBaseId)) !== computer.koalaAudienceKey
  )
    throw changed();
}

export async function koalaComputerForWork(db: PrismaClient, scope: Work, base: Computer) {
  if (base.koalaQuarantined) throw changed();
  // Providers with no computer never open a disk. Every provisioned computer requires its own confirmed audience.
  if (base.kind === "none") return base;
  if (base.koalaBaseId) {
    await assertKoalaComputerAudience(db, scope, base);
    return base;
  }
  const key = await audienceKey(db, scope, base.id);
  const known = await db.computer.findUnique({
    where: { koalaBaseId_koalaAudienceKey: { koalaBaseId: base.id, koalaAudienceKey: key } },
  });
  if (known) return known;
  const home = "chat-" + key.slice(0, 34);
  return db.$transaction(async (tx) => {
    const row = await ensureComputerRecord(tx, {
      mode: "dedicated",
      spaceId: scope.spaceId,
      userId: scope.userId,
      botId: home,
      kind: base.kind,
    });
    if (row.koalaBaseId && (row.koalaBaseId !== base.id || row.koalaAudienceKey !== key))
      throw changed();
    return tx.computer.update({
      where: { id: row.id },
      data: { koalaBaseId: base.id, koalaAudienceKey: key, size: base.size },
    });
  });
}
