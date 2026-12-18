import type { WindowWatchProposal } from "@rakazo/contracts";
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

/** Italian for the Koala package, which ships only Italian and English. */
export const WINDOW_WATCH_ITALIAN = {
  "Let your phone watch {app}?": "Lasciare che il telefono veda {app}?",
  "Your phone sees only this window until you press Stop in Point and Ask. Anything it proposes waits for you here.":
    "Il telefono vede solo questa finestra finché non premi Stop in Indica e chiedi. Ogni sua proposta aspetta qui la tua conferma.",
  "Let phone watch": "Lascia vedere al telefono",
  "Your phone proposes a click in {app}.": "Il telefono propone un clic in {app}.",
  "Your phone proposes scrolling up in {app}.": "Il telefono propone di scorrere in alto in {app}.",
  "Your phone proposes scrolling down in {app}.":
    "Il telefono propone di scorrere in basso in {app}.",
  "Nothing happens unless you allow it.": "Non succede nulla senza il tuo consenso.",
  Decline: "Rifiuta",
  Allow: "Consenti",
};
