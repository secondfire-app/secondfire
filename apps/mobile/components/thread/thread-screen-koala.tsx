import { useLingui } from "@lingui/react/macro";
import { pickWorkStatus, type WorkStatus } from "@rakazo/koala-brand/work-continuity";
import { symbolColors } from "@rakazo/koala-brand/symbol";
import { useEffect, type ReactNode } from "react";
import { Text, View } from "react-native";
import { resolveMobileAppearance } from "../../lib/appearance/appearance";
import { rpcQuery } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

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

function workStatusLabel(status: WorkStatus, t: ReturnType<typeof useLingui>["t"]): string {
  if (status.phase === "in_progress") {
    const title = status.title;
    return t`At work: ${title}`;
  }
  if (status.phase === "waiting_user") return t`Waiting for you`;
  if (status.peer) {
    const name = status.peer;
    return t`Waiting for ${name}`;
  }
  return t`Waiting for another agent`;
}

/** One quiet line under the header of a direct chat. No motion. */
export function KoalaWorkStatusLine({
  botId,
  top,
  messageCount,
}: {
  botId: string;
  top: number;
  messageCount: number;
}) {
  const { t } = useLingui();
  const read = rpcQuery("scratchpad/list", { botId });
  const query = useScreenQuery(read);
  const { refetch } = query;
  useEffect(() => {
    void refetch();
  }, [messageCount, refetch]);
  const status = pickWorkStatus(query.data ?? []);
  if (!status) return null;
  const color =
    resolveMobileAppearance() === "dark" ? symbolColors.dark : symbolColors.light;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{ position: "absolute", top, left: 0, right: 0, zIndex: 10 }}
    >
      <Text
        numberOfLines={1}
        style={{ color, fontSize: 12, fontWeight: "500", paddingHorizontal: 56, textAlign: "center" }}
      >
        {workStatusLabel(status, t)}
      </Text>
    </View>
  );
}
