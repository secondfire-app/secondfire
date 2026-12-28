import { reopenWaitingBotNotes } from "@secondfire/secondfire/work-continuity";

type WaitingRow = { id: string; notes: string | null };

type ScratchpadTx = {
  scratchpadItem: {
    findMany: (args: {
      where: {
        spaceId: string;
        botId: string;
        memberUserId: string | null;
        status: "parked";
      };
      select: { id: true; notes: true };
    }) => Promise<WaitingRow[]>;
    update: (args: {
      where: { id: string };
      data: { notes: string; status: "open" };
    }) => Promise<unknown>;
  };
};

/** Reopen parked notes waiting on `peer` in this bot's shared or private pad. Returns whether any row changed. */
export async function reopenWaitingWork(
  tx: ScratchpadTx,
  input: { spaceId: string; botId: string; memberUserId: string | null; peer: string },
): Promise<boolean> {
  const waiting = await tx.scratchpadItem.findMany({
    where: {
      spaceId: input.spaceId,
      botId: input.botId,
      memberUserId: input.memberUserId,
      status: "parked",
    },
    select: { id: true, notes: true },
  });
  let changed = false;
  for (const item of waiting) {
    const notes = reopenWaitingBotNotes(item.notes, input.peer);
    if (!notes) continue;
    await tx.scratchpadItem.update({
      where: { id: item.id },
      data: { notes, status: "open" },
    });
    changed = true;
  }
  return changed;
}
