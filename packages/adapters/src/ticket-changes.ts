import type { JobPublisher } from "@rakazo/adapter-kit";
import type { LabFeature } from "@rakazo/contracts";
import type { BoardEvents, PrismaClient } from "@rakazo/db";
import { wakeTicketAssignee } from "./ticket-wake.js";

export type TicketChange = {
  userId?: string;
  spaceId: string;
  boardId: string;
  ticketId: string;
  commentId?: string;
  assigneeBotId: string | null;
  wakeAssignee: boolean;
};
export type TicketChangeNotifier = (change: TicketChange) => Promise<void>;

export function createTicketChangeNotifier(deps: {
  boardEvents: BoardEvents;
  prisma: PrismaClient;
  jobs: JobPublisher;
  deploymentLabs?: readonly LabFeature[];
}): TicketChangeNotifier {
  return async (change) => {
    await deps.boardEvents
      .notify(change.spaceId, {
        boardId: change.boardId,
        ticketId: change.ticketId,
        ...(change.commentId ? { commentId: change.commentId } : {}),
      })
      .catch(() => undefined);
    if (change.wakeAssignee && change.assigneeBotId) {
      await wakeTicketAssignee(deps, {
        spaceId: change.spaceId,
        ticketId: change.ticketId,
        ...(change.commentId ? { commentId: change.commentId } : {}),
        botId: change.assigneeBotId,
        userId: change.userId,
      });
    }
  };
}
