import { useLingui } from "@lingui/react/macro";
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
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";
import { SecondfireLoginSummary } from "./secondfire-login-summary";

const EXPANDABLE_DETAIL_CHARS = 240;
const EXPANDABLE_DETAIL_LINES = 4;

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
  onAnswerProposal: (proposal: ComputerProposal, answer: ComputerProposalAnswer) => Promise<void>;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const computerId = computer && computer.botId === botId ? (computer.computerId ?? null) : null;
  const engine = useEngineCard(computer, botId, freefallMessages);
  const inControl = hasControl || engine.blocked;
  const login = loginSummary(engine.proposal);
  const pendingProposal = engine.proposal && freefallPreview(engine.proposal);
  const [session, setSession] = useState<BotProposalSession>(() => ({
    botId,
    computerId,
    stoppedProposalId: null,
    inFlight: null,
  }));
  const [error, setError] = useState<string | null>(null);
  const [detailExpanded, setDetailExpanded] = useState(false);
  const current = syncBotProposalSession(session, {
    botId,
    computerId,
    inControl,
    proposalId: pendingProposal?.approvalEffectId ?? null,
  });
  if (current !== session) {
    setSession(current);
    if (error !== null) setError(null);
    if (detailExpanded) setDetailExpanded(false);
  }
  const allowed = !hidden && !inControl;
  if (allowed && engine.text)
    return (
      <Text
        accessibilityLiveRegion="polite"
        testID="computer-engine-status"
        style={{ marginTop: 14, color: tokens.foreground, fontSize: 15 }}
      >
        {engine.text}
      </Text>
    );
  const liveProposal = allowed ? activeBotProposal(pendingProposal, current) : undefined;
  const stopped = !liveProposal && allowed && current.stoppedProposalId !== null;
  if (!liveProposal && !stopped) return null;

  const longDetail = Boolean(
    liveProposal?.detail &&
      (liveProposal.detail.length > EXPANDABLE_DETAIL_CHARS ||
        liveProposal.detail.split("\n").length > EXPANDABLE_DETAIL_LINES),
  );

  const submit = (answer: ComputerProposalAnswer) => {
    if (!liveProposal || current.inFlight !== null) return;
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
      <View style={{ gap: 4 }}>
        {liveProposal && login ? (
          <SecondfireLoginSummary login={login} />
        ) : liveProposal ? (
          <>
            <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
              {t`Proposed action`}
            </Text>
            <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: "500" }}>
              {liveProposal.text}
            </Text>
            {liveProposal.detail ? (
              <View style={{ marginTop: 4, gap: 4 }}>
                <ScrollView
                  nestedScrollEnabled
                  style={{
                    maxHeight: detailExpanded ? 420 : 140,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    backgroundColor: tokens.background,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                  }}
                >
                  <Text
                    testID="computer-proposal-detail"
                    selectable
                    style={{
                      color: tokens.foreground,
                      fontSize: 13,
                      ...(liveProposal.detailFormat === "code" ? { fontFamily: "Menlo" } : {}),
                    }}
                  >
                    {liveProposal.detail}
                  </Text>
                </ScrollView>
                {longDetail ? (
                  <Pressable
                    accessibilityRole="button"
                    testID="computer-proposal-detail-toggle"
                    onPress={() => setDetailExpanded((prev) => !prev)}
                  >
                    <Text
                      style={{ color: tokens.mutedForeground, fontSize: 12, fontWeight: "500" }}
                    >
                      {detailExpanded ? t`Compact` : t`Show all`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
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
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <NativeActionButton
            label={login?.confirm ?? t({ message: "Confirm", context: "computer command preview" })}
            prominence="primary"
            fill={false}
            disabled={current.inFlight !== null}
            busy={current.inFlight === "allow"}
            onPress={() => submit("allow")}
          />
          {!login && liveProposal.temporaryTarget ? (
            <NativeActionButton
              label={temporaryLabel(liveProposal.temporaryTarget)}
              prominence="secondary"
              fill={false}
              disabled={current.inFlight !== null}
              busy={current.inFlight === "ten_minutes"}
              onPress={() => submit("ten_minutes")}
            />
          ) : null}
          {!login && liveProposal.allowAlways ? (
            <NativeActionButton
              label={freefallAlwaysLabel(liveProposal.site)}
              prominence="secondary"
              fill={false}
              disabled={current.inFlight !== null}
              busy={current.inFlight === "always"}
              onPress={() => submit("always")}
            />
          ) : null}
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
