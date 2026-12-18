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
import {
  THREAD_HEADER_PILL_BOTTOM_INSET,
  threadHeaderClearance,
} from "../../lib/thread/scroll/thread-edges";

const WORK_STATUS_LINE_HEIGHT = 22;

export function koalaHeaderClearance(headerHeight: number, direct: boolean) {
  const base = threadHeaderClearance(headerHeight);
  if (!direct || headerHeight <= 0) return base;
  const padding = base.padding + WORK_STATUS_LINE_HEIGHT;
  return { padding, anchor: base.anchor + WORK_STATUS_LINE_HEIGHT, minHeight: padding };
}

export function koalaWorkStatusTop(headerHeight: number): number {
  if (headerHeight <= 0) return 0;
  return headerHeight - THREAD_HEADER_PILL_BOTTOM_INSET;
}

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

/** One quiet line under the header of a direct chat. No motion. */
export function KoalaWorkStatusLine({
  botId,
  top,
  revision,
  threadId,
}: {
  botId: string;
  top: number;
  revision: string;
  threadId: string;
}) {
  const { t } = useLingui();
  const appearance = useSyncExternalStore(
    subscribeMobileAppearance,
    resolveMobileAppearance,
    resolveMobileAppearance,
  );
  const read = rpcQuery("scratchpad/list", { botId });
  const query = useScreenQuery(read);
  const { refetch } = query;
  useEffect(() => {
    void refetch();
  }, [revision, refetch]);
  useSpaceChanges("scratchpad", refetch, true);
  const status = pickWorkStatus(query.data ?? [], threadId);
  if (!status) return null;
  // Keep these templates in this function. A helper that receives `t` compiles to an empty string.
  const title = status.title;
  const name = status.phase === "waiting_bot" ? status.peer : "";
  const label =
    status.phase === "in_progress"
      ? status.stopReason
        ? t`Paused at limit: ${title}`
        : t`At work: ${title}`
      : status.phase === "waiting_user"
        ? t`Waiting for you`
        : name
          ? t`Waiting for ${name}`
          : t`Waiting for another agent`;
  const color = appearance === "dark" ? symbolColors.dark : symbolColors.light;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{
        position: "absolute",
        top,
        left: 0,
        right: 0,
        zIndex: 10,
        backgroundColor: mobileTokens().background,
        minHeight: WORK_STATUS_LINE_HEIGHT,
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
