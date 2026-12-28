import type { Actor, UpdateBotInput } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { assertCanChangeBot, conversationModeOf } from "@secondfire/db";
import { requireBotEditor } from "@secondfire/secondfire/data-levels"; // SECONDFIRE: guests

/**
 * Refuses a shared edit on a bot the caller only uses. A save that names only the caller's own
 * mute is always theirs to make, including on a private bot. Returns whether the mode changed.
 */
export async function botUpdateAccess(
  prisma: PrismaClient,
  actor: Actor,
  existing: Parameters<typeof assertCanChangeBot>[2],
  input: UpdateBotInput,
): Promise<boolean> {
  const modeChange =
    input.conversationMode !== undefined && input.conversationMode !== conversationModeOf(existing);
  const muteOnly =
    input.notifyOnFinish !== undefined &&
    Object.entries(input).every(
      ([key, value]) => value === undefined || key === "botId" || key === "notifyOnFinish",
    );
  if (!muteOnly) await requireBotEditor(prisma, actor, existing); // SECONDFIRE: guests
  if (!muteOnly) await assertCanChangeBot(prisma, actor, existing, { modeChange });
  return modeChange;
}
