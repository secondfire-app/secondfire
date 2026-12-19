import { t } from "@lingui/core/macro";
import type { BotProposalSession } from "@rakazo/chat-ui/command-preview";
import { activeBotProposal, syncBotProposalSession } from "@rakazo/chat-ui/command-preview";
import type { ComputerProposal, ComputerStatus } from "@rakazo/contracts";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button } from "@rakazo/ui-web";
import { Check, Square } from "lucide-react";
import { useState } from "react";
import { Notice } from "../../../components/Notice";
import { runsOnUserMachine } from "../../../lib/computers/computer-sandbox";
import type { RpcClient } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";

/** Answers a pending Freefall proposal via threads.answer and refreshes the view. */
export async function answerWebComputerProposal(
  rpc: RpcClient,
  botId: string,
  proposal: ComputerProposal,
  answer: "allow" | "deny",
  refresh: () => Promise<unknown>,
): Promise<void> {
  await rpc.threads.answer({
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

/** Compact Freefall bot proposal strip rendered under the side Computer preview. */
export function SecondfireProposalPanel({
  botId,
  computer,
  computerOpen,
  onAnswerProposal,
}: {
  botId: string;
  computer: ComputerStatus | null;
  computerOpen: boolean;
  onAnswerProposal?: (proposal: ComputerProposal, answer: "allow" | "deny") => Promise<void>;
}) {
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const inControl = Boolean(
    computer && computer.botId === botId && computer.controlHolder !== "none",
  );
  const pendingProposal =
    computer && computer.botId === botId ? computer.pendingProposal : undefined;
  const [session, setSession] = useState<BotProposalSession>(() => ({
    botId,
    computerId,
    stoppedProposalId: null,
    inFlight: null,
  }));
  const [error, setError] = useState<string | null>(null);
  const current = syncBotProposalSession(session, {
    botId,
    computerId,
    inControl,
    proposalId: pendingProposal?.approvalEffectId ?? null,
  });
  if (current !== session) {
    setSession(current);
    if (error !== null) setError(null);
  }
  const allowed = !computerOpen && !inControl && !runsOnUserMachine(computer);
  const liveProposal = allowed ? activeBotProposal(pendingProposal, current) : undefined;
  const stopped = !liveProposal && allowed && current.stoppedProposalId !== null;
  if (!liveProposal && !stopped) return null;

  const submit = (answer: "allow" | "deny") => {
    if (!liveProposal || !onAnswerProposal || current.inFlight !== null) return;
    setError(null);
    setSession({
      botId,
      computerId: computerId ?? current.computerId,
      stoppedProposalId:
        answer === "deny" ? liveProposal.approvalEffectId : current.stoppedProposalId,
      inFlight: answer,
    });
    void onAnswerProposal(liveProposal, answer).then(
      () =>
        setSession((prev) => ({
          ...prev,
          inFlight: null,
        })),
      (err: unknown) => {
        setSession((prev) => ({
          ...prev,
          inFlight: null,
          stoppedProposalId:
            answer === "deny" && prev.stoppedProposalId === liveProposal.approvalEffectId
              ? null
              : prev.stoppedProposalId,
        }));
        setError(errorText(err, t`Could not run command`));
      },
    );
  };

  return (
    <div
      data-testid="computer-panel-proposal"
      data-command-preview={
        liveProposal ? (current.inFlight === "allow" ? "running" : "proposed") : "stopped"
      }
      className="mt-2 flex flex-col gap-2 rounded-[14px] border border-sidebar-border px-3 py-2.5"
    >
      <div role="status" className="min-w-0">
        {liveProposal ? (
          <>
            <div className="text-label font-medium text-muted-foreground">{t`Proposed action`}</div>
            <div className="break-words text-body font-medium text-foreground">
              {liveProposal.text}
            </div>
            {liveProposal.detail ? (
              <div className="mt-0.5 truncate text-label text-muted-foreground">
                {liveProposal.detail}
              </div>
            ) : null}
          </>
        ) : (
          <div className="text-body font-medium text-foreground">{t`Proposal cancelled`}</div>
        )}
        {error ? (
          <Notice tone="error" className="mt-1">
            {error}
          </Notice>
        ) : null}
      </div>
      {liveProposal && onAnswerProposal ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="default"
            data-command-action="confirm"
            disabled={current.inFlight !== null}
            onClick={() => submit("allow")}
          >
            <Check aria-hidden data-icon="inline-start" />
            {t({ message: "Confirm", context: "computer command preview" })}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            data-command-action="stop"
            disabled={current.inFlight !== null}
            onClick={() => submit("deny")}
          >
            <Square aria-hidden data-icon="inline-start" />
            {t({ message: "Stop", context: "computer command preview" })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
