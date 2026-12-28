import { useLingui } from "@lingui/react/macro";
import { computerIdFor, useBotProposal, useEngineCard } from "@secondfire/chat-ui/command-preview";
import type {
  ComputerProposal,
  ComputerProposalAnswer,
  ComputerStatus,
} from "@secondfire/contracts";
import {
  cardSummary,
  freefallAlwaysLabel,
  freefallMessages,
  freefallPreview,
  temporaryLabel,
} from "@secondfire/i18n/secondfire-freefall-actions";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";
import { SecondfireCardSummary } from "./secondfire-card-summary";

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
  const engine = useEngineCard(computer, botId, freefallMessages);
  const inControl = hasControl || engine.blocked;
  const summary = cardSummary(engine.proposal);
  const [detailExpanded, setDetailExpanded] = useState(false);
  const allowed = !hidden && !inControl;
  const {
    session: current,
    liveProposal,
    stopped,
    error,
    answer,
  } = useBotProposal({
    botId,
    computerId: computerIdFor(computer, botId),
    inControl,
    proposal: engine.proposal && freefallPreview(engine.proposal),
    allowed,
    failure: (err) => errorText(err, t`Could not run command`),
    onReset: () => {
      if (detailExpanded) setDetailExpanded(false);
    },
  });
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
  if (!liveProposal && !stopped) return null;

  const longDetail = Boolean(
    liveProposal?.detail &&
      (liveProposal.detail.length > EXPANDABLE_DETAIL_CHARS ||
        liveProposal.detail.split("\n").length > EXPANDABLE_DETAIL_LINES),
  );

  const submit = (choice: ComputerProposalAnswer) => {
    if (!liveProposal || current.inFlight !== null) return;
    if (liveProposal.engineExpiresAt) return void engine.respond(choice, onAnswerProposal);
    answer(choice, onAnswerProposal);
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
        {liveProposal && summary ? (
          <SecondfireCardSummary summary={summary} />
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
            label={
              summary?.confirm ?? t({ message: "Confirm", context: "computer command preview" })
            }
            prominence="primary"
            fill={false}
            disabled={current.inFlight !== null}
            busy={current.inFlight === "allow"}
            onPress={() => submit("allow")}
          />
          {!summary && liveProposal.temporaryTarget ? (
            <NativeActionButton
              label={temporaryLabel(liveProposal.temporaryTarget)}
              prominence="secondary"
              fill={false}
              disabled={current.inFlight !== null}
              busy={current.inFlight === "ten_minutes"}
              onPress={() => submit("ten_minutes")}
            />
          ) : null}
          {!summary && liveProposal.allowAlways ? (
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
