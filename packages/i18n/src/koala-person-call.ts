import { setupI18n } from "@lingui/core";

const i18n = setupI18n({ locale: "it", messages: { it: {} } });
/** Koala's person-call notice is Italian, including on devices outside the web client. */
export function personCallTitle(name: string, chat: string): string {
  return i18n._({
    id: "{name} ti ha chiamato in {chat}",
    message: "{name} ti ha chiamato in {chat}",
    values: { name, chat },
  });
}
