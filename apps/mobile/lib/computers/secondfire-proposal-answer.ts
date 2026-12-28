import type { ComputerProposal, ComputerProposalAnswer } from "@secondfire/contracts";
import { bestEffort } from "@secondfire/logging/best-effort";
import { rpc } from "../api/api";

/** Answers a pending Freefall proposal via threads/answer and refreshes computer status. */
export async function answerMobileComputerProposal(
  botId: string,
  proposal: ComputerProposal,
  answer: ComputerProposalAnswer,
  refresh: () => Promise<unknown>,
): Promise<void> {
  await rpc("threads/answer", {
    botId,
    expectedThreadId: proposal.threadId,
    runId: proposal.runId,
    messageId: proposal.messageId,
    approvalEffectId: proposal.approvalEffectId,
    answer,
  });
  await bestEffort(
    "refresh computer after proposal answer",
    refresh().then(() => undefined),
  );
}
