import type { Prisma } from "@secondfire/db";

export function revokeBrowserPush(
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  userId: string,
) {
  return tx.$executeRaw`DELETE FROM pilot_web_push_devices WHERE "userId"=${userId}`;
}
