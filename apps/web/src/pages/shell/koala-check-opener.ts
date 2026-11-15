import { useCallback } from "react";
import { rightPanelStorageKey } from "../../lib/right-panel-state";
import type { RightPanel } from "./use-right-panel";

/** Koala fork: opens an agent's Checks tab, in its own chat when the reply came from elsewhere. */
export function useKoalaCheckOpener({
  rightPanel,
  userId,
  spaceId,
  activeBotId,
  inGroup,
  navigate,
}: {
  rightPanel: Pick<RightPanel, "setPanel" | "openPanelInChat">;
  userId: string | null | undefined;
  spaceId: string | null | undefined;
  activeBotId: string | undefined;
  inGroup: boolean;
  navigate: (to: string) => void;
}) {
  return useCallback(
    (botId: string) => {
      if (!inGroup && activeBotId === botId) {
        rightPanel.setPanel("checks");
        return;
      }
      const destKey =
        userId && spaceId ? rightPanelStorageKey(userId, spaceId, "bot", botId) : null;
      rightPanel.openPanelInChat(destKey, "checks", () => navigate(`/app/${botId}`));
    },
    [rightPanel, userId, spaceId, activeBotId, inGroup, navigate],
  );
}
