import type { ComputerProposal, ComputerProposalAnswer, ComputerStatus } from "@rakazo/contracts";
import { useEffect, useRef, useState } from "react";

export function hasEngineCard(computer: ComputerStatus | null, botId: string) {
  return Boolean(
    computer &&
      computer.botId === botId &&
      (computer.pendingProposal?.engineExpiresAt || computer.freefallStatus),
  );
}

// The server owns the result. A local answer can hide a stale card but cannot mark a click successful.
export function useEngineCard(computer: ComputerStatus | null, botId: string) {
  const match = computer?.botId === botId ? computer : null;
  const managed = hasEngineCard(match, botId);
  const ownLease =
    managed &&
    match?.controlHolder === "bot" &&
    (match.controlBotId === null || match.controlBotId === botId);
  const blocked = Boolean(
    match &&
      ((match.controlHolder !== "none" && !ownLease) ||
        (managed &&
          (match.controlledByOther || match.takeoverRequested || match.runsOnUserMachine))),
  );
  const proposal = match?.pendingProposal;
  const deadline = proposal?.engineExpiresAt;
  const id = deadline && proposal ? proposal.approvalEffectId : undefined;
  const [expired, setExpired] = useState<string>();
  const [answer, setAnswer] = useState<{ id: string; text: string }>();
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
    setAnswer({ id, text: action === "deny" ? "Invio Stop…" : "Invio conferma…" });
    try {
      await send(proposal, action);
      if (submitting.current === id)
        setAnswer({
          id,
          text: action === "deny" ? "Proposta annullata." : "Conferma inviata. Verifica in corso…",
        });
    } catch {
      if (submitting.current === id)
        setAnswer({ id, text: "Risposta non verificata. Controlla la chat prima di procedere." });
    }
  }

  const text =
    id && answer?.id === id
      ? answer.text
      : id && expired === id
        ? "Proposta scaduta."
        : match?.freefallStatus?.text;
  return { blocked, proposal: text ? undefined : proposal, text, respond };
}
