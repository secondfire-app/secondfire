import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";
import { koalaUseMetadata } from "@rakazo/db";

type WriteLease = {
  id: string;
  spaceId: string;
  botId: string;
  threadKey?: string;
  generation?: number;
};

/** Serialize a path without retaining a connection or a thread lock during provider I/O. */
export async function koalaUseFileWriteLease<T>(
  db: PrismaClient,
  lease: WriteLease,
  action: (assertLease: (tx: Pick<PrismaClient, "$queryRaw">) => Promise<void>) => Promise<T>,
) {
  const token = randomUUID();
  const acquired = await koalaUseMetadata(
    db,
    () => db.$queryRaw<Array<{ token: string }>>`
    INSERT INTO koala_use_file_writes (id,"spaceId","botId","threadKey",generation,token,"expiresAt")
    VALUES (${lease.id},${lease.spaceId},${lease.botId},${lease.threadKey ?? null},${lease.generation ?? null},${token},clock_timestamp()+interval '10 minutes')
    ON CONFLICT (id) DO UPDATE SET token=EXCLUDED.token,"threadKey"=EXCLUDED."threadKey",generation=EXCLUDED.generation,"expiresAt"=EXCLUDED."expiresAt"
      WHERE koala_use_file_writes."expiresAt"<clock_timestamp()
    RETURNING token`,
  );
  if (!acquired.length) throw new Error("The file is being changed. Try again.");
  let renewal = Promise.resolve();
  let renewalError: unknown;
  const timer = setInterval(() => {
    renewal = renewal
      .then(async () => {
        const updated = await koalaUseMetadata(
          db,
          () => db.$queryRaw<Array<{ token: string }>>`
        UPDATE koala_use_file_writes SET "expiresAt"=clock_timestamp()+interval '10 minutes'
        WHERE id=${lease.id} AND token=${token} AND "expiresAt">clock_timestamp() RETURNING token`,
        );
        if (!updated.length) throw new Error("The file write expired. Try again.");
      })
      .catch((error: unknown) => {
        renewalError = error;
      });
    return renewal;
  }, 60_000);
  timer.unref();
  const assertLease = async (tx: Pick<PrismaClient, "$queryRaw">) => {
    await renewal;
    if (renewalError) throw renewalError;
    const [row] = await koalaUseMetadata(
      tx,
      () => tx.$queryRaw<Array<{ valid: boolean }>>`
      SELECT token=${token} AND "expiresAt">clock_timestamp() AS valid FROM koala_use_file_writes WHERE id=${lease.id}`,
    );
    if (!row?.valid) throw new Error("The file write expired. Try again.");
  };
  try {
    return await action(assertLease);
  } finally {
    clearInterval(timer);
    await renewal;
    await koalaUseMetadata(db, () =>
      db.$transaction(async (tx) => {
        await tx.$queryRaw`DELETE FROM koala_use_file_writes WHERE id=${lease.id} AND token=${token}`;
        // A provider can finish after clearing. Its old generation stays hidden and is purged again once.
        if (lease.threadKey !== undefined)
          await tx.$queryRaw`UPDATE koala_use_file_cleanup SET "purgedAt"=NULL,revision=revision+1,"nextAttemptAt"=clock_timestamp()
          WHERE "spaceId"=${lease.spaceId} AND "threadKey"=${lease.threadKey} AND generation=${lease.generation ?? 0}`;
      }),
    );
  }
}
