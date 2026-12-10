import { i18n } from "../locale/i18n";

export function koalaBrowserNotice(payload: Record<string, unknown>) {
  if (payload.koalaGenericNotice !== true) return undefined;
  return {
    title: i18n._({ id: "zyvUyw", message: "Chat update" }),
    body: i18n._({ id: "aNCLm7", message: "Open the chat to see the update." }),
  };
}
