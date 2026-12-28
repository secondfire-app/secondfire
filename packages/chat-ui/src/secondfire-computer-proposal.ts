import type { ComputerProposal, ComputerProposalAnswer } from "@secondfire/contracts";

export type BotProposalSession = {
  botId: string | null;
  computerId: string | null;
  stoppedProposalId: string | null;
  inFlight: ComputerProposalAnswer | null;
};

/**
 * Tracks a bot's live Freefall proposal alongside the manual command preview session.
 * Keeps "stopped" across frame renewals for the same bot/computer and stopped proposal,
 * resets on bot/computer switch or interactive control, and reveals any newer proposal id.
 */
export function syncBotProposalSession(
  session: BotProposalSession,
  next: {
    botId: string;
    computerId: string | null;
    inControl: boolean;
    proposalId: string | null;
  },
): BotProposalSession {
  if (next.inControl) {
    return session.stoppedProposalId === null &&
      session.inFlight === null &&
      session.botId === next.botId &&
      session.computerId === next.computerId
      ? session
      : {
          botId: next.botId,
          computerId: next.computerId,
          stoppedProposalId: null,
          inFlight: null,
        };
  }
  if (session.botId !== null && session.botId !== next.botId) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      stoppedProposalId: null,
      inFlight: null,
    };
  }
  if (
    next.computerId !== null &&
    session.computerId !== null &&
    session.computerId !== next.computerId
  ) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      stoppedProposalId: null,
      inFlight: null,
    };
  }
  const stoppedProposalId =
    next.proposalId !== null &&
    session.stoppedProposalId !== null &&
    next.proposalId !== session.stoppedProposalId
      ? null
      : session.stoppedProposalId;
  const resolvedComputerId = next.computerId ?? session.computerId;
  if (
    session.botId === next.botId &&
    session.computerId === resolvedComputerId &&
    session.stoppedProposalId === stoppedProposalId
  ) {
    return session;
  }
  return {
    botId: next.botId,
    computerId: resolvedComputerId,
    stoppedProposalId,
    inFlight: session.inFlight,
  };
}

export function activeBotProposal(
  proposal: ComputerProposal | undefined,
  session: BotProposalSession,
): ComputerProposal | undefined {
  if (!proposal) return undefined;
  if (session.stoppedProposalId === proposal.approvalEffectId) return undefined;
  return proposal;
}
