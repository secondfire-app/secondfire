import type { WindowWatchProposal } from "@secondfire/contracts";
import type { MessageBoxOptions } from "electron";
import { t } from "../i18n.js";

const ALLOW = 1;

/** The two confirmations: one to start watching, one for every proposal. */
export function windowWatchQuestions(
  show: (options: MessageBoxOptions & { signal: AbortSignal }) => Promise<number>,
) {
  return {
    confirmWatch: async (app: string, signal: AbortSignal) =>
      (await show({
        signal,
        type: "question",
        message: t("Let your phone watch {app}?", { app }),
        detail: t(
          "Your phone sees only this window until you press Stop in Point and Ask. Anything it proposes waits for you here.",
        ),
        buttons: [t("Cancel"), t("Let phone watch")],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
      })) === ALLOW,
    confirmProposal: async (app: string, proposal: WindowWatchProposal, signal: AbortSignal) =>
      (await show({
        signal,
        type: "question",
        message:
          proposal.kind === "click"
            ? t("Your phone proposes a click in {app}.", { app })
            : proposal.direction === "up"
              ? t("Your phone proposes scrolling up in {app}.", { app })
              : t("Your phone proposes scrolling down in {app}.", { app }),
        detail: t("Nothing happens unless you allow it."),
        buttons: [t("Decline"), t("Allow")],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
      })) === ALLOW,
  };
}
