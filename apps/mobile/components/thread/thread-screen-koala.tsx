import { useLingui } from "@lingui/react/macro";
import { symbolColors } from "@rakazo/koala-brand/symbol";
import { pickWorkStatus } from "@rakazo/koala-brand/work-continuity";
import type { ReactNode } from "react";
import { useEffect, useSyncExternalStore } from "react";
import { Appearance, Text, View } from "react-native";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import {
  mobileTokens,
  resolveMobileAppearance,
  subscribeAppearance,
} from "../../lib/appearance/appearance";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
function subscribeMobileAppearance(listener: () => void): () => void {
  const unsubscribe = subscribeAppearance(listener);
  const native = Appearance.addChangeListener(listener);
  return () => {
    unsubscribe();
    native.remove();
  };
}

export function KoalaThreadNotice({
  children,
  showReview,
  color,
}: {
  children: ReactNode;
  showReview: boolean;
  color: string;
}) {
  const { t } = useLingui();
  return (
    <>
      {showReview && (
        <Text accessibilityLiveRegion="polite" style={{ color, marginVertical: 8 }}>
          {t`Johnny può leggere questa chat per la revisione sperimentale.`}
        </Text>
      )}
      {children}
    </>
  );
}

export function useKoalaWorkStatus(
  botId: string | undefined,
  threadId: string,
  revision: string,
): string | null {
  const { t } = useLingui();
  const enabled = Boolean(botId);
  const read = rpcQuery("scratchpad/list", { botId: botId ?? "" });
  const query = useScreenQuery(read, { enabled });
  const { refetch } = query;
  useEffect(() => {
    if (enabled) void refetch();
  }, [enabled, revision, refetch]);
  useSpaceChanges("scratchpad", refetch, enabled);
  const status = enabled ? pickWorkStatus(query.data ?? [], threadId) : null;
  if (!status) return null;
  // Keep these templates in this function. A helper that receives `t` compiles to an empty string.
  const title = status.title;
  const name = status.phase === "waiting_bot" ? status.peer : "";
  return status.phase === "in_progress"
    ? t`At work: ${title}`
    : status.phase === "waiting_user"
      ? t`Waiting for you`
      : name
        ? t`Waiting for ${name}`
        : t`Waiting for another agent`;
}

/** The status row sits outside the scrolling message list. */
export function KoalaWorkStatusLine({
  label,
  headerHeight,
}: {
  label: string;
  headerHeight: number;
}) {
  const appearance = useSyncExternalStore(
    subscribeMobileAppearance,
    resolveMobileAppearance,
    resolveMobileAppearance,
  );
  const color = appearance === "dark" ? symbolColors.dark : symbolColors.light;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{
        paddingTop: headerHeight,
        paddingBottom: 6,
        backgroundColor: mobileTokens().background,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          color,
          fontSize: 12,
          fontWeight: "500",
          paddingHorizontal: 56,
          textAlign: "center",
        }}
      >
        {label}
      </Text>
    </View>
  );
}
