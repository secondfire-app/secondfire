import { finishThreadStop, pilotStopNote } from "@secondfire/adapters";
import type { IdentityRow, MessagingInboundDeps } from "./messaging-inbound.js";

type Stop = Parameters<typeof finishThreadStop>[3];

const UNCONFIRMED = { state: "unconfirmed", commandStarted: false } as const;

/** What the recorded reply says until the computers answered. */
export const unconfirmedPilotStop = (deps: MessagingInboundDeps, identity: IdentityRow) =>
  pilotStopNote(deps.prisma, identity.userId, UNCONFIRMED);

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
  const body = await pilotStopNote(deps.prisma, identity.userId, outcome ?? UNCONFIRMED);
  await deps.prisma.messagingOutbound.update({
    where: { id: replyId },
    data: { body },
  });
  await deps.delivery.send([{ identityId: identity.id }]);
}
