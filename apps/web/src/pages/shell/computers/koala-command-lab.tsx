import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type {
  BotProposalSession,
  PreviewEvent,
  PreviewSession,
} from "@rakazo/chat-ui/command-preview";
import {
  activeBotProposal,
  commandPreview,
  hasEngineCard, // SECONDFIRE: freefall-engine
  syncBotProposalSession,
  syncCommandPreview,
} from "@rakazo/chat-ui/command-preview";
import type { ComputerProposal, ComputerProposalAnswer, ComputerStatus } from "@rakazo/contracts";
import { freefallAlwaysLabel, temporaryLabel } from "@rakazo/i18n/secondfire-freefall-actions";
import { Button } from "@rakazo/ui-web";
import { ArrowDown, Check, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none") ||
    proxiedScreenCapability(url)?.policy === "control";
  const pendingProposal =
    computer && computer.botId === botId ? computer.pendingProposal : undefined;
  const [proposalSession, setProposalSession] = useState<BotProposalSession>(() => ({
    botId,
    computerId,
    stoppedProposalId: null,
    inFlight: null,
  }));
  const currentProposalSession = syncBotProposalSession(proposalSession, {
    botId,
    computerId,
    inControl,
    proposalId: pendingProposal?.approvalEffectId ?? null,
  });
  if (currentProposalSession !== proposalSession) {
    setProposalSession(currentProposalSession);
  }
  const liveProposal =
    !inControl && botProposalAllowed
      ? activeBotProposal(pendingProposal, currentProposalSession)
      : undefined;
  const proposalStopped =
    !liveProposal &&
    !inControl &&
    botProposalAllowed &&
    currentProposalSession.stoppedProposalId !== null;

  const visible =
    active &&
    Boolean(computer?.commandPreviewLab) &&
    Boolean(computerId) &&
    computer?.controlHolder === "none" &&
    !computer.busyBotName &&
    !computer.takeoverRequested &&
    proxiedScreenCapability(url)?.policy === "view";
  const [session, setSession] = useState<PreviewSession>(() => ({
    botId,
    computerId,
    frameKey,
    state: "ready",
  }));
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const current = syncCommandPreview(session, { botId, computerId, frameKey, inControl, visible });
  if (current !== session) {
    setSession(current);
    if (error !== null) setError(null);
  }
  useEffect(() => {
    if (current.state !== "running" && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, [current.state]);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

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
  if (liveProposal || proposalStopped) {
    const answerProposal = (answer: ComputerProposalAnswer) => {
      if (!liveProposal || !onAnswerProposal || currentProposalSession.inFlight !== null) return;
      setError(null);
      setProposalSession({
        botId,
        computerId: computerId ?? currentProposalSession.computerId,
        stoppedProposalId:
          answer === "deny"
            ? liveProposal.approvalEffectId
            : currentProposalSession.stoppedProposalId,
        inFlight: answer,
      });
      void onAnswerProposal(liveProposal, answer).then(
        () => {
          setProposalSession((prev) => ({ ...prev, inFlight: null }));
        },
        (err: unknown) => {
          setProposalSession((prev) => ({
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
    const barState = liveProposal
      ? currentProposalSession.inFlight === "allow" ||
        currentProposalSession.inFlight === "always" ||
        currentProposalSession.inFlight === "ten_minutes"
        ? "running"
        : "proposed"
      : "stopped";
    return (
      <div
        data-command-preview={barState}
        data-bot-proposal={liveProposal?.approvalEffectId}
        className="flex flex-wrap items-start justify-between gap-3 border-b border-sidebar-border px-3 py-2"
      >
        <div role="status" className="flex min-h-12 min-w-0 flex-1 flex-col justify-center">
          {liveProposal ? (
            <>
              <div className="text-label font-medium text-muted-foreground">
                {t`Proposed action`}
              </div>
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
          {error ? <Notice tone="error">{error}</Notice> : null}
        </div>
        {liveProposal && onAnswerProposal ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="xl"
              variant="default"
              data-command-action="confirm"
              disabled={currentProposalSession.inFlight !== null}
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
                disabled={currentProposalSession.inFlight !== null}
                onClick={() => answerProposal("ten_minutes")}
              >
                {temporaryLabel(liveProposal.temporaryTarget)}
              </Button>
            ) : null}
            {liveProposal.allowAlways ? (
              <Button
                type="button"
                size="xl"
                variant="secondary"
                data-command-action="always"
                disabled={currentProposalSession.inFlight !== null}
                onClick={() => answerProposal("always")}
              >
                {freefallAlwaysLabel(liveProposal.site)}
              </Button>
            ) : null}
            <Button
              type="button"
              size="xl"
              variant="secondary"
              data-command-action="stop"
              disabled={currentProposalSession.inFlight !== null}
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

  if (!visible) {
    return null;
  }

  const dispatch = (event: PreviewEvent) => {
    setSession((prev) => {
      const synced = syncCommandPreview(prev, { botId, computerId, frameKey, inControl, visible });
      const nextState = commandPreview(synced.state, event);
      return nextState === synced.state ? synced : { ...synced, state: nextState };
    });
  };
  const stop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setError(null);
    dispatch("stop");
  };
  const confirm = () => {
    if (!onConfirm || current.state !== "proposed") return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    dispatch("confirm");
    void onConfirm(controller.signal).then(
      () => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          dispatch("complete");
        }
      },
      (err: unknown) => {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (!controller.signal.aborted) {
            setError(errorText(err, t`Could not run command`));
          }
          dispatch("complete");
        }
      },
    );
  };
  const { state } = current;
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
          onClick={() => {
            setError(null);
            dispatch("propose");
          }}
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
