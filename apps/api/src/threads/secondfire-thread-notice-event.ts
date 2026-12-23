import type { ProductEvent } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { restrictedMemoryThreadIds } from "@rakazo/db";
import { pilotEnabled } from "@rakazo/secondfire/runtime";
import { getLogger } from "@rakazo/logging";

export async function secondfireThreadNoticeEvent(
  prisma: PrismaClient,
  event: ProductEvent,
): Promise<ProductEvent> {
  if (!pilotEnabled() || event.type !== "thread.message.created") return event;
  const restricted = await restrictedMemoryThreadIds(prisma, [event.threadId])
    .then((ids) => ids.has(event.threadId))
    .catch((error) => {
      getLogger().error("thread notice classification", error);
      return true;
    });
  return restricted ? { ...event, payload: { ...event.payload, koalaGenericNotice: true } } : event;
}
