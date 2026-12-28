import type {
  ComputerProposal,
  ComputerProposalAnswer,
  ComputerStatus,
  SecondfireFreefallAllowRule,
} from "@secondfire/contracts";
import { useEffect, useRef, useState } from "react";
import { useNow } from "./hooks.js";
import type { PreviewEvent, PreviewSession } from "./secondfire-command-preview.js";
import { commandPreview, syncCommandPreview } from "./secondfire-command-preview.js";
import type { BotProposalSession } from "./secondfire-computer-proposal.js";
import { activeBotProposal, syncBotProposalSession } from "./secondfire-computer-proposal.js";

type SendAnswer = (proposal: ComputerProposal, answer: ComputerProposalAnswer) => Promise<void>;

export function computerIdFor(computer: ComputerStatus | null, botId: string) {
  return computer && computer.botId === botId ? (computer.computerId ?? null) : null;
}

/**
 * A bot's proposal on a computer view and a person's answer to it, the same on web and phone.
 * Stop hides the proposal at once; a failed stop shows it again with the error.
 */
export function useBotProposal({
  botId,
  computerId,
  inControl,
  proposal,
  allowed,
  failure,
  onReset,
}: {
  botId: string;
  computerId: string | null;
  inControl: boolean;
  proposal: ComputerProposal | undefined;
  allowed: boolean;
  failure: (error: unknown) => string;
  onReset?: () => void;
}) {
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
    proposalId: proposal?.approvalEffectId ?? null,
  });
  if (current !== session) {
    setSession(current);
    if (error !== null) setError(null);
    onReset?.();
  }
  const liveProposal = allowed ? activeBotProposal(proposal, current) : undefined;
  const stopped = !liveProposal && allowed && current.stoppedProposalId !== null;
  const answer = (choice: ComputerProposalAnswer, send: SendAnswer) => {
    if (!liveProposal || current.inFlight !== null) return;
    setError(null);
    setSession({
      botId,
      computerId: computerId ?? current.computerId,
      stoppedProposalId:
        choice === "deny" ? liveProposal.approvalEffectId : current.stoppedProposalId,
      inFlight: choice,
    });
    void send(liveProposal, choice).then(
      () => setSession((prev) => ({ ...prev, inFlight: null })),
      (err: unknown) => {
        setSession((prev) => ({
          ...prev,
          inFlight: null,
          stoppedProposalId:
            choice === "deny" && prev.stoppedProposalId === liveProposal.approvalEffectId
              ? null
              : prev.stoppedProposalId,
        }));
        setError(failure(err));
      },
    );
  };
  const running =
    current.inFlight === "allow" ||
    current.inFlight === "always" ||
    current.inFlight === "ten_minutes";
  return { session: current, liveProposal, stopped, running, error, answer };
}

/** The manual scroll test on a read-only computer screen: propose, confirm or stop. */
export function useCommandPreview({
  active,
  computer,
  botId,
  frameKey,
  inControl,
  viewOnly,
  onConfirm,
  failure,
}: {
  active: boolean;
  computer: ComputerStatus | null;
  botId: string;
  frameKey?: string;
  inControl: boolean;
  viewOnly: boolean;
  onConfirm?: (signal: AbortSignal) => Promise<void>;
  failure: (error: unknown) => string;
}) {
  const computerId = computerIdFor(computer, botId);
  const visible =
    active &&
    Boolean(computer?.commandPreviewLab) &&
    Boolean(computerId) &&
    computer?.controlHolder === "none" &&
    !computer.busyBotName &&
    !computer.takeoverRequested &&
    viewOnly;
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

  const dispatch = (event: PreviewEvent) => {
    setSession((prev) => {
      const synced = syncCommandPreview(prev, { botId, computerId, frameKey, inControl, visible });
      const nextState = commandPreview(synced.state, event);
      return nextState === synced.state ? synced : { ...synced, state: nextState };
    });
  };
  const propose = () => {
    setError(null);
    dispatch("propose");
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
          if (!controller.signal.aborted) setError(failure(err));
          dispatch("complete");
        }
      },
    );
  };
  return { computerId, visible, state: current.state, error, propose, stop, confirm };
}

/** Standing approvals still in force, and the time they were checked against: each second while a temporary one runs. */
export function useCurrentFreefallRules(rules: readonly SecondfireFreefallAllowRule[]) {
  const now = useNow(
    rules.some((rule) => rule.expiresAt && Date.parse(rule.expiresAt) > Date.now()) ? 1000 : null,
  );
  return {
    now,
    rules: rules.filter((rule) => !rule.expiresAt || Date.parse(rule.expiresAt) > now),
  };
}

/** The list without the rule a person just removed. */
export function withoutFreefallRule(
  rules: readonly SecondfireFreefallAllowRule[] | undefined,
  removed: SecondfireFreefallAllowRule,
): SecondfireFreefallAllowRule[] {
  return (rules ?? []).filter(
    (rule) =>
      !(
        rule.botId === removed.botId &&
        rule.actionKind === removed.actionKind &&
        rule.grantId === removed.grantId &&
        rule.site === removed.site
      ),
  );
}
