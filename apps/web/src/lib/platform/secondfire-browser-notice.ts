import { i18n } from "../locale/i18n";
import { hasComputerProposal } from "./secondfire-proposal-notice";

export function secondfireBrowserNotice(payload: Record<string, unknown>) {
  if (payload.koalaGenericNotice !== true && !hasComputerProposal(payload)) return undefined;
  return {
    title: i18n._({ id: "zyvUyw", message: "Chat update" }),
    body: i18n._({ id: "aNCLm7", message: "Open the chat to see the update." }),
  };
}
