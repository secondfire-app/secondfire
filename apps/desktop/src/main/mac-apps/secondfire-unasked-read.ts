import type { MessageBoxOptions } from "electron";
import { t } from "../i18n.js";

/**
 * An older server sends a read of texts or email without asking the owner in the chat first. The
 * app refuses it and says why, once per run: the bot may try several reads in a row.
 */
export function unaskedReadNotice(show: (options: MessageBoxOptions) => Promise<unknown>) {
  let lastRun: string | undefined;
  return (runId: string) => {
    if (runId === lastRun) return;
    lastRun = runId;
    void show({
      type: "info",
      message: t("Secondfire did not read your messages or email"),
      detail: t(
        "This app reads them only after you say yes in the chat, and your Secondfire server is too old to ask. Update the server, then try again.",
      ),
    });
  };
}
