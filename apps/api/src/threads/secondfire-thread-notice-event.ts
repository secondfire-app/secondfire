import type { ProductEvent } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { restrictedMemoryThreadIds } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import { pilotEnabled } from "@secondfire/secondfire/runtime";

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
