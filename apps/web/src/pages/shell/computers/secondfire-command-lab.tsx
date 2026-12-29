import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import {
  computerIdFor,
  hasEngineCard, // SECONDFIRE: freefall-engine
  useBotProposal,
  useCommandPreview,
} from "@secondfire/chat-ui/command-preview";
import type {
  ComputerProposal,
  ComputerProposalAnswer,
  ComputerStatus,
} from "@secondfire/contracts";
import { askHasReversingMarks, showReversingMarksIn } from "@secondfire/core"; // SECONDFIRE: reversing-marks
import { freefallAlwaysLabel, temporaryLabel } from "@secondfire/i18n/secondfire-freefall-actions";
import { Button } from "@secondfire/ui-web";
import { ArrowDown, Check, Square } from "lucide-react";
import { ReversingMarksNotice } from "../../../components/messages/secondfire-marks-notice"; // SECONDFIRE: reversing-marks
import { Notice } from "../../../components/Notice";
import { proxiedScreenCapability } from "../../../lib/computers/computer-screen";
import { errorText } from "../../../lib/query/user-error";
import { SecondfireProposalDetail, SecondfireProposalPanel } from "./secondfire-proposal-panel";

// This component has no reference to the frame, control request or input transport.
export function CommandLab({
  active,
  botProposalAllowed = false,
  computer,
  botId,
  url,
  hasControl,
  frameKey,
  onConfirm,
  onAnswerProposal,
}: {
  active: boolean;
  botProposalAllowed?: boolean;
  computer: ComputerStatus | null;
  botId: string;
  url: string | null;
  hasControl: boolean;
  frameKey?: string;
  onConfirm?: (signal: AbortSignal) => Promise<void>;
  onAnswerProposal?: (proposal: ComputerProposal, answer: ComputerProposalAnswer) => Promise<void>;
}) {
  const failure = (err: unknown) => errorText(err, t`Could not run command`);
  const screen = proxiedScreenCapability(url)?.policy;
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none") ||
    screen === "control";
  const proposal = useBotProposal({
    botId,
    computerId: computerIdFor(computer, botId),
    inControl,
    proposal: computer && computer.botId === botId ? computer.pendingProposal : undefined,
    allowed: !inControl && botProposalAllowed,
    failure,
  });
  const preview = useCommandPreview({
    active,
    computer,
    botId,
    frameKey,
    inControl,
    viewOnly: screen === "view",
    onConfirm,
    failure,
  });
  const { liveProposal } = proposal;
  const shown = showReversingMarksIn(liveProposal); // SECONDFIRE: reversing-marks

  // SECONDFIRE: freefall-engine
  if (hasEngineCard(computer, botId))
    return botProposalAllowed &&
      !hasControl &&
      proxiedScreenCapability(url)?.policy !== "control" ? (
      <SecondfireProposalPanel
        botId={botId}
        computer={computer}
        computerOpen={false}
        onAnswerProposal={onAnswerProposal}
      />
    ) : null;
  if (liveProposal || proposal.stopped) {
    const answerProposal = (answer: ComputerProposalAnswer) => {
      if (onAnswerProposal) proposal.answer(answer, onAnswerProposal);
    };
    const barState = liveProposal ? (proposal.running ? "running" : "proposed") : "stopped";
    return (
      <div
        data-command-preview={barState}
        data-bot-proposal={liveProposal?.approvalEffectId}
        data-marks-scope="" // SECONDFIRE: reversing-marks
        className="flex flex-wrap items-start justify-between gap-3 border-b border-sidebar-border px-3 py-2"
      >
        <div role="status" className="flex min-h-12 min-w-0 flex-1 flex-col justify-center">
          {/* SECONDFIRE: reversing-marks */}
          <ReversingMarksNotice show={askHasReversingMarks(liveProposal)} />
          {liveProposal ? (
            <>
              <div className="text-label font-medium text-muted-foreground">
                {t`Proposed action`}
              </div>
              <div className="break-words text-body font-medium text-foreground">{shown?.text}</div>
              {liveProposal && shown?.detail ? (
                <SecondfireProposalDetail
                  key={liveProposal.approvalEffectId}
                  detail={shown.detail}
                  detailFormat={shown.detailFormat}
                />
              ) : null}
            </>
          ) : (
            <div className="text-body font-medium text-foreground">{t`Proposal cancelled`}</div>
          )}
          {proposal.error ? <Notice tone="error">{proposal.error}</Notice> : null}
        </div>
        {liveProposal && onAnswerProposal ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xl"
              variant="default"
              data-command-action="confirm"
              disabled={proposal.session.inFlight !== null}
              onClick={() => answerProposal("allow")}
            >
              <Check aria-hidden data-icon="inline-start" />
              {t({ message: "Confirm", context: "computer command preview" })}
            </Button>
            {liveProposal.temporaryTarget ? (
              <Button
                type="button"
                size="xl"
                variant="secondary"
                data-command-action="ten_minutes"
                disabled={proposal.session.inFlight !== null}
                onClick={() => answerProposal("ten_minutes")}
              >
                {temporaryLabel(shown?.temporaryTarget ?? "")}
              </Button>
            ) : null}
            {liveProposal.allowAlways ? (
              <Button
                type="button"
                size="xl"
                variant="secondary"
                data-command-action="always"
                disabled={proposal.session.inFlight !== null}
                onClick={() => answerProposal("always")}
              >
                {freefallAlwaysLabel(shown?.site)}
              </Button>
            ) : null}
            <Button
              type="button"
              size="xl"
              variant="secondary"
              data-command-action="stop"
              disabled={proposal.session.inFlight !== null}
              onClick={() => answerProposal("deny")}
            >
              <Square aria-hidden data-icon="inline-start" />
              {t({ message: "Stop", context: "computer command preview" })}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (!preview.visible) {
    return null;
  }

  const { state, error, propose, stop, confirm } = preview;
  return (
    <div
      data-command-preview={state}
      className="flex items-center justify-between gap-3 border-b border-sidebar-border px-3 py-2"
    >
      <div role="status" className="flex min-h-12 flex-col justify-center text-body font-medium">
        {state === "proposed" || state === "running" ? (
          <>
            <div className="text-label text-muted-foreground">
              <Trans>Proposed action</Trans>
            </div>
            <Trans>Scroll down one screen</Trans>
          </>
        ) : state === "stopped" ? (
          <Trans>Proposal cancelled</Trans>
        ) : (
          <Trans>Test command</Trans>
        )}
        {error ? (
          <div role="alert" data-command-error="" className="text-label text-destructive">
            {error}
          </div>
        ) : null}
      </div>
      {state === "ready" ? (
        <Button
          type="button"
          size="xl"
          variant="secondary"
          data-command-action="propose"
          onClick={propose}
        >
          <ArrowDown aria-hidden data-icon="inline-start" />
          <Trans>Scroll down</Trans>
        </Button>
      ) : state === "proposed" || state === "running" ? (
        <div className="flex items-center gap-2">
          {state === "proposed" && onConfirm ? (
            <Button
              type="button"
              size="xl"
              variant="default"
              data-command-action="confirm"
              onClick={confirm}
            >
              <Check aria-hidden data-icon="inline-start" />
              {t({ message: "Confirm", context: "computer command preview" })}
            </Button>
          ) : null}
          <Button
            type="button"
            size="xl"
            variant="secondary"
            data-command-action="stop"
            onClick={stop}
          >
            <Square aria-hidden data-icon="inline-start" />
            {t({ message: "Stop", context: "computer command preview" })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
