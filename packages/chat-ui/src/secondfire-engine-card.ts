import type {
  ComputerProposal,
  ComputerProposalAnswer,
  ComputerStatus,
} from "@secondfire/contracts";
import { useEffect, useRef, useState } from "react";

export function hasEngineCard(computer: ComputerStatus | null, botId: string) {
  return Boolean(
    computer &&
      computer.botId === botId &&
      (computer.pendingProposal?.engineExpiresAt ||
        computer.freefallStatus ||
        computer.freefallUnavailable),
  );
}

type AnswerState = "stopping" | "confirming" | "cancelled" | "sent" | "lost";
type Labels = Record<
  AnswerState | "expired" | NonNullable<ComputerStatus["freefallUnavailable"]>,
  () => string
> &
  Record<
    NonNullable<ComputerStatus["freefallStatus"]>["state"],
    (record: string, company: string) => string
  >;

// The server owns the result. A local answer can hide a stale card but cannot mark a click successful.
export function useEngineCard(computer: ComputerStatus | null, botId: string, labels: Labels) {
  const match = computer?.botId === botId ? computer : null;
  const managed = hasEngineCard(match, botId);
  const ownLease =
    managed &&
    match?.controlHolder === "bot" &&
    (match.controlBotId === null || match.controlBotId === botId);
  // A configuration warning contains no screen data. Show it even when a different bot has the lease.
  const unavailable = match?.freefallUnavailable;
  const blocked = Boolean(
    match &&
      !unavailable &&
      ((match.controlHolder !== "none" && !ownLease) ||
        (managed &&
          (match.controlledByOther || match.takeoverRequested || match.runsOnUserMachine))),
  );
  const proposal = unavailable ? undefined : match?.pendingProposal;
  const deadline = proposal?.engineExpiresAt;
  const id = deadline && proposal ? proposal.approvalEffectId : undefined;
  const [expired, setExpired] = useState<string>();
  const [answer, setAnswer] = useState<{ id: string; state: AnswerState }>();
  const submitting = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!deadline || !id) return;
    const timeout = setTimeout(() => setExpired(id), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timeout);
  }, [deadline, id]);

  async function respond(
    action: ComputerProposalAnswer,
    send: (proposal: ComputerProposal, answer: ComputerProposalAnswer) => Promise<void>,
  ) {
    if (!proposal || blocked || !id || !deadline || submitting.current === id) return;
    if (Date.now() >= deadline) {
      setExpired(id);
      return;
    }
    submitting.current = id;
    setAnswer({ id, state: action === "deny" ? "stopping" : "confirming" });
    try {
      await send(proposal, action);
      if (submitting.current === id)
        setAnswer({
          id,
          state: action === "deny" ? "cancelled" : "sent",
        });
    } catch {
      if (submitting.current === id) setAnswer({ id, state: "lost" });
    }
  }

  const status = match?.freefallStatus;
  const state =
    unavailable ??
    (id && answer?.id === id ? answer.state : id && expired === id ? "expired" : undefined);
  const text = state
    ? labels[state]()
    : status
      ? labels[status.state](status.record, status.company)
      : undefined;
  return { blocked, proposal: text ? undefined : proposal, text, respond };
}
