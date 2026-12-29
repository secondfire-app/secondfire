import { useEffect } from "react";
import type { RightPanel } from "../pages/shell/use-right-panel";
import { newLookShown } from "./look-shown";

export const botPanelPath = (id: string, section: "computers" | "automations") =>
  `/app/${id}?${section}=${encodeURIComponent(id)}`;

/** Open the requested panel on the matching bot, even if its chat had a different panel saved. */
export function useRequestedBotPanel(
  chatId: string | undefined,
  { setPanel, setSearchParams }: RightPanel,
  params: URLSearchParams,
  inGroup: boolean,
) {
  // The chat list asks for a chat's settings or a new group from any page.
  useEffect(() => {
    const asked = params.get("open");
    if (!newLookShown() || !chatId || !asked) return;
    if (asked === "create-group") setPanel("create-group");
    else if (asked === "settings") setPanel(inGroup ? "group-settings" : "settings");
    const next = new URLSearchParams(params);
    next.delete("open");
    setSearchParams(next, { replace: true });
  }, [chatId, inGroup, setPanel, params, setSearchParams]);
  const botId = inGroup ? undefined : chatId;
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
    setSearchParams(next, { replace: true });
  }, [botId, setPanel, params, setSearchParams]);
}
