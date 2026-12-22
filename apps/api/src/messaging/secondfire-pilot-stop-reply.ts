import { finishThreadStop, pilotStopNote } from "@rakazo/adapters";
import type { IdentityRow, MessagingInboundDeps } from "./messaging-inbound.js";

type Stop = Parameters<typeof finishThreadStop>[3];

/**
 * A Stop by message that stopped Pilot work: the reply waits until the computers answered,
 * so it never says «Stopped» first. Until then the recorded reply says Stop is unconfirmed.
 */
export async function replyAfterPilotStop(
  deps: MessagingInboundDeps,
  identity: IdentityRow,
  target: { kind: "bot"; botId: string; threadId: string },
  stop: Stop,
  replyId: string,
) {
  const outcome = await finishThreadStop(deps, identity, target, stop);
  await deps.prisma.messagingOutbound.update({
    where: { id: replyId },
    data: { body: pilotStopNote(outcome ?? { state: "unconfirmed", commandStarted: false }) },
  });
  await deps.delivery.send([{ identityId: identity.id }]);
}
