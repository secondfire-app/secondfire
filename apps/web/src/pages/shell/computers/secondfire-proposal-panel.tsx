import { t } from "@lingui/core/macro";
import type { BotProposalSession } from "@rakazo/chat-ui/command-preview";
import {
  activeBotProposal,
  syncBotProposalSession,
  useEngineCard,
} from "@rakazo/chat-ui/command-preview";
import type { ComputerProposal, ComputerProposalAnswer, ComputerStatus } from "@rakazo/contracts";
import {
  freefallAlwaysLabel,
  freefallMessages,
  freefallPreview,
  loginSummary,
  temporaryLabel,
} from "@rakazo/i18n/secondfire-freefall-actions";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button } from "@rakazo/ui-web";
import { Check, ChevronDown, ChevronUp, Square } from "lucide-react";
import { useState } from "react";
import { Notice } from "../../../components/Notice";
import type { RpcClient } from "../../../lib/query/rpc";
import { errorText } from "../../../lib/query/user-error";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

const EXPANDABLE_DETAIL_CHARS = 240;
const EXPANDABLE_DETAIL_LINES = 4;

/** Answers a pending Freefall proposal via threads.answer and refreshes the view. */
export async function answerWebComputerProposal(
  rpc: RpcClient,
  botId: string,
  proposal: ComputerProposal,
  answer: ComputerProposalAnswer,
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

/**
 * Renders a Freefall proposal's complete detail without line clamping or truncation.
 * Long details scroll immediately and offer a toggle to expand in place.
 */
export function SecondfireProposalDetail({
  detail,
  detailFormat,
}: {
  detail: string;
  detailFormat?: "text" | "code";
}) {
  const [expanded, setExpanded] = useState(false);
  const longDetail =
    detail.length > EXPANDABLE_DETAIL_CHARS || detail.split("\n").length > EXPANDABLE_DETAIL_LINES;
  return (
    <div className="mt-1 min-w-0">
      <pre
        data-testid="computer-proposal-detail"
        className={`overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 text-label leading-[1.45] text-foreground/90 ${
          detailFormat === "code" ? "font-mono" : "font-sans"
        } ${expanded ? "max-h-[60vh]" : "max-h-36"}`}
      >
        {detail}
      </pre>
      {longDetail ? (
        <button
          type="button"
          data-proposal-detail-toggle=""
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-1 inline-flex items-center gap-1 text-label font-medium text-muted-foreground hover:text-foreground"
        >
          {expanded ? <ChevronUp aria-hidden size={13} /> : <ChevronDown aria-hidden size={13} />}
          {expanded ? t`Compact` : t`Show all`}
        </button>
      ) : null}
    </div>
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
  onAnswerProposal?: (proposal: ComputerProposal, answer: ComputerProposalAnswer) => Promise<void>;
}) {
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const engine = useEngineCard(computer, botId, freefallMessages);
  const inControl = engine.blocked;
  const login = loginSummary(engine.proposal);
  const pendingProposal = engine.proposal && freefallPreview(engine.proposal);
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
  const allowed = !computerOpen && !inControl;
  if (allowed && engine.text)
    return (
      <div
        role="status"
        data-testid="computer-engine-status"
        className="mt-2 px-3 py-2 text-body text-foreground"
      >
        {engine.text}
      </div>
    );
  const liveProposal = allowed ? activeBotProposal(pendingProposal, current) : undefined;
  const stopped = !liveProposal && allowed && current.stoppedProposalId !== null;
  if (!liveProposal && !stopped) return null;

  const submit = (answer: ComputerProposalAnswer) => {
    if (!liveProposal || !onAnswerProposal || current.inFlight !== null) return;
    if (liveProposal.engineExpiresAt) return void engine.respond(answer, onAnswerProposal);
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
        liveProposal
          ? current.inFlight === "allow" ||
            current.inFlight === "always" ||
            current.inFlight === "ten_minutes"
            ? "running"
            : "proposed"
          : "stopped"
      }
      className="mt-2 flex flex-col gap-2 rounded-[14px] border border-sidebar-border px-3 py-2.5"
    >
      <div role="status" className="min-w-0">
        {liveProposal && login ? (
          <SecondfireLoginSummary login={login} />
        ) : liveProposal ? (
          <>
            <div className="text-label font-medium text-muted-foreground">{t`Proposed action`}</div>
            <div className="break-words text-body font-medium text-foreground">
              {liveProposal.text}
            </div>
            {liveProposal.detail ? (
              <SecondfireProposalDetail
                key={liveProposal.approvalEffectId}
                detail={liveProposal.detail}
                detailFormat={liveProposal.detailFormat}
              />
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
            {login?.confirm ?? t({ message: "Confirm", context: "computer command preview" })}
          </Button>
          {!login && liveProposal.temporaryTarget ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-command-action="ten_minutes"
              disabled={current.inFlight !== null}
              onClick={() => submit("ten_minutes")}
            >
              {temporaryLabel(liveProposal.temporaryTarget)}
            </Button>
          ) : null}
          {!login && liveProposal.allowAlways ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-command-action="always"
              disabled={current.inFlight !== null}
              onClick={() => submit("always")}
            >
              {freefallAlwaysLabel(liveProposal.site)}
            </Button>
          ) : null}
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
