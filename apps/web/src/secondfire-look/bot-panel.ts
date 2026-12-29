import { useEffect } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import type { RightPanel } from "../pages/shell/use-right-panel";
import { newLookShown } from "./look-shown";

export const botPanelPath = (id: string, section: "computers" | "automations") =>
  `/app/${id}?${section}=${encodeURIComponent(id)}`;

/** Open the requested panel on the matching bot, even if its chat had a different panel saved. */
export function useRequestedBotPanel(
  botId: string | undefined,
  { setPanel }: RightPanel,
  params: URLSearchParams,
  setParams: SetURLSearchParams,
) {
  useEffect(() => {
    if (!newLookShown() || !botId || params.has("routine")) return;
    const target =
      params.get("computers") === botId
        ? "computers"
        : params.get("automations") === botId
          ? "automations"
          : null;
    if (!target) return;
    setPanel(target === "computers" ? "settings" : "routines");
    const next = new URLSearchParams(params);
    next.delete(target);
    setParams(next, { replace: true });
  }, [botId, setPanel, params, setParams]);
}
