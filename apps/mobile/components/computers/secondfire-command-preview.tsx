import { useLingui } from "@lingui/react/macro";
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
import { freefallAlwaysLabel, temporaryLabel } from "@secondfire/i18n/secondfire-freefall-actions";
import { Text, View } from "react-native";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens } from "../../lib/native/native";
import { NativeActionButton } from "../native/native-action-button";
import { SecondfireProposalCard } from "./secondfire-proposal-card"; // SECONDFIRE: freefall-engine

function isReadOnlyScreenUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, "https://app.local");
    if (parsed.pathname.startsWith("/novnc/session/control/")) return false;
    if (parsed.pathname.startsWith("/novnc/session/view/")) return true;
    return parsed.searchParams.get("view_only") !== "false";
  } catch {
    return false;
  }
}

function isControlScreenUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, "https://app.local");
    return (
      parsed.pathname.startsWith("/novnc/session/control/") ||
      parsed.searchParams.get("view_only") === "false"
    );
  } catch {
    return false;
  }
}

// This component has no reference to the WebView, control takeover or raw input transport.
export function MobileCommandPreview({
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
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const failure = (err: unknown) => errorText(err, t`Could not run command`);
  const inControl =
    hasControl ||
    Boolean(computer && computer.botId === botId && computer.controlHolder !== "none") ||
    isControlScreenUrl(url);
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
    viewOnly: !computer?.runsOnUserMachine && isReadOnlyScreenUrl(url),
    onConfirm,
    failure,
  });
  const { liveProposal } = proposal;

  // SECONDFIRE: freefall-engine
  if (hasEngineCard(computer, botId))
    return botProposalAllowed && onAnswerProposal ? (
      <SecondfireProposalCard
        botId={botId}
        computer={computer}
        hasControl={hasControl}
        hidden={isControlScreenUrl(url)}
        onAnswerProposal={onAnswerProposal}
      />
    ) : null;
  if (liveProposal || proposal.stopped) {
    const answerProposal = (answer: ComputerProposalAnswer) => {
      if (onAnswerProposal) proposal.answer(answer, onAnswerProposal);
    };
    return (
      <View
        testID="command-preview-bar"
        style={{
          flexDirection: liveProposal?.allowAlways ? "column" : "row",
          alignItems: liveProposal?.allowAlways ? "stretch" : "center",
          justifyContent: "space-between",
          gap: 12,
          borderBottomWidth: 1,
          borderBottomColor: tokens.border,
          paddingHorizontal: 14,
          paddingVertical: 8,
        }}
      >
        <View
          style={{
            flex: liveProposal?.allowAlways ? undefined : 1,
            minWidth: 0,
          }}
        >
          {liveProposal ? (
            <>
              <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
                {t`Proposed action`}
              </Text>
              <Text
                numberOfLines={2}
                style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}
              >
                {liveProposal.text}
              </Text>
              {liveProposal.detail ? (
                <Text
                  numberOfLines={1}
                  style={{ color: tokens.mutedForeground, fontSize: 12, marginTop: 2 }}
                >
                  {liveProposal.detail}
                </Text>
              ) : null}
            </>
          ) : (
            <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
              {t`Proposal cancelled`}
            </Text>
          )}
          {proposal.error ? (
            <Text style={{ color: tokens.destructive, fontSize: 12, marginTop: 2 }}>
              {proposal.error}
            </Text>
          ) : null}
        </View>
        {liveProposal && onAnswerProposal ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <NativeActionButton
              label={t({ message: "Confirm", context: "computer command preview" })}
              prominence="primary"
              fill={false}
              disabled={proposal.session.inFlight !== null}
              busy={proposal.session.inFlight === "allow"}
              onPress={() => answerProposal("allow")}
            />
            {liveProposal.temporaryTarget ? (
              <NativeActionButton
                label={temporaryLabel(liveProposal.temporaryTarget)}
                prominence="secondary"
                fill={false}
                disabled={proposal.session.inFlight !== null}
                busy={proposal.session.inFlight === "ten_minutes"}
                onPress={() => answerProposal("ten_minutes")}
              />
            ) : null}
            {liveProposal.allowAlways ? (
              <NativeActionButton
                label={freefallAlwaysLabel(liveProposal.site)}
                prominence="secondary"
                fill={false}
                disabled={proposal.session.inFlight !== null}
                busy={proposal.session.inFlight === "always"}
                onPress={() => answerProposal("always")}
              />
            ) : null}
            <NativeActionButton
              label={t({ message: "Stop", context: "computer command preview" })}
              prominence="secondary"
              fill={false}
              disabled={proposal.session.inFlight !== null}
              busy={proposal.session.inFlight === "deny"}
              onPress={() => answerProposal("deny")}
            />
          </View>
        ) : null}
      </View>
    );
  }

  if (!preview.visible) {
    return null;
  }

  const { state, error, propose, stop, confirm } = preview;
  return (
    <View
      testID="command-preview-bar"
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        borderBottomWidth: 1,
        borderBottomColor: tokens.border,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        {state === "proposed" || state === "running" ? (
          <>
            <Text style={{ color: tokens.mutedForeground, fontSize: 12 }}>
              {t`Proposed action`}
            </Text>
            <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
              {t`Scroll down one screen`}
            </Text>
          </>
        ) : state === "stopped" ? (
          <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
            {t`Proposal cancelled`}
          </Text>
        ) : (
          <Text style={{ color: tokens.foreground, fontSize: 14, fontWeight: "500" }}>
            {t`Test command`}
          </Text>
        )}
        {error ? (
          <Text style={{ color: tokens.destructive, fontSize: 12, marginTop: 2 }}>{error}</Text>
        ) : null}
      </View>
      {state === "ready" ? (
        <NativeActionButton
          label={t`Scroll down`}
          prominence="secondary"
          fill={false}
          onPress={propose}
        />
      ) : state === "proposed" || state === "running" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {state === "proposed" && onConfirm ? (
            <NativeActionButton
              label={t({ message: "Confirm", context: "computer command preview" })}
              prominence="primary"
              fill={false}
              onPress={confirm}
            />
          ) : null}
          <NativeActionButton
            label={t({ message: "Stop", context: "computer command preview" })}
            prominence="secondary"
            fill={false}
            onPress={stop}
          />
        </View>
      ) : null}
    </View>
  );
}
