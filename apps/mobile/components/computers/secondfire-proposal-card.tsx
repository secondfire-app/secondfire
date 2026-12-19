import { useLingui } from "@lingui/react/macro";
import type { BotProposalSession } from "@rakazo/chat-ui/command-preview";
import { activeBotProposal, syncBotProposalSession } from "@rakazo/chat-ui/command-preview";
import type { ComputerProposal, ComputerStatus } from "@rakazo/contracts";
import { useState } from "react";
import { Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";

/** Inline Freefall bot proposal card rendered under the mobile Computer preview. */
export function SecondfireProposalCard({
  botId,
  computer,
  hasControl,
  hidden,
  onAnswerProposal,
}: {
  botId: string;
  computer: ComputerStatus | null;
  hasControl: boolean;
  hidden: boolean;
  onAnswerProposal: (proposal: ComputerProposal, answer: "allow" | "deny") => Promise<void>;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none");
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
  const allowed = !hidden && !inControl && !computer?.runsOnUserMachine;
  const liveProposal = allowed ? activeBotProposal(pendingProposal, current) : undefined;
  const stopped = !liveProposal && allowed && current.stoppedProposalId !== null;
  if (!liveProposal && !stopped) return null;

  const submit = (answer: "allow" | "deny") => {
    if (!liveProposal || current.inFlight !== null) return;
    setError(null);
    setSession({
      botId,
      computerId: computerId ?? current.computerId,
      stoppedProposalId:
        answer === "deny" ? liveProposal.approvalEffectId : current.stoppedProposalId,
      inFlight: answer,
    });
    void onAnswerProposal(liveProposal, answer).then(
      () => setSession((prev) => ({ ...prev, inFlight: null })),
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
    <View
      testID="computer-proposal-card"
      style={{
        marginTop: 14,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: tokens.border,
        backgroundColor: tokens.card,
        padding: 14,
        gap: 10,
      }}
    >
      <View style={{ gap: 2 }}>
        {liveProposal ? (
          <>
            <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
              {t`Proposed action`}
            </Text>
            <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: "500" }}>
              {liveProposal.text}
            </Text>
            {liveProposal.detail ? (
              <Text
                numberOfLines={2}
                style={{ color: tokens.mutedForeground, fontSize: 13, marginTop: 2 }}
              >
                {liveProposal.detail}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: "500" }}>
            {t`Proposal cancelled`}
          </Text>
        )}
        {error ? (
          <Text style={{ color: tokens.destructive, fontSize: 12, marginTop: 4 }}>{error}</Text>
        ) : null}
      </View>
      {liveProposal ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <NativeActionButton
            label={t({ message: "Confirm", context: "computer command preview" })}
            prominence="primary"
            fill={false}
            disabled={current.inFlight !== null}
            busy={current.inFlight === "allow"}
            onPress={() => submit("allow")}
          />
          <NativeActionButton
            label={t({ message: "Stop", context: "computer command preview" })}
            prominence="secondary"
            fill={false}
            disabled={current.inFlight !== null}
            busy={current.inFlight === "deny"}
            onPress={() => submit("deny")}
          />
        </View>
      ) : null}
    </View>
  );
}
