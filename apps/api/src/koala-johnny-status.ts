import type { PrismaClient } from "@rakazo/db";
import { koalaJohnnyAnnounceStatus } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026): after a case was passed, handed over,
 * noted or closed, the chat it came from hears that its state changed, on the stream of events
 * the chat already follows. Never fails what it follows: the case itself is already written.
 */
export async function koalaJohnnyStatusChanged(
  deps: {
    prisma: PrismaClient;
    events: { notify(threadId: string, seq: number): Promise<unknown> };
  },
  spaceId: string,
  caseId: string | null | undefined,
): Promise<void> {
  if (!caseId) return;
  try {
    const announced = await koalaJohnnyAnnounceStatus(deps.prisma, spaceId, caseId);
    if (announced) await deps.events.notify(announced.threadId, announced.seq);
  } catch (error) {
    getLogger().error("koala johnny status not announced to the chat", error);
  }
}
