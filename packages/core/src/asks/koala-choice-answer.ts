import { matchUiLocale } from "../locale/ui-locale.js";

/**
 * Koala fork: the answer a choice card puts into the agent's resumed turn. That text is also
 * the turn's title in the activity list, so it is the chosen option in words, in the language
 * of the run's person, and never the card's internal id (owner's photos, 19/11/2026: «Selected
 * choice choice-1: Riduc…»). A person without a language starts in Italian, like the agent's
 * reply; every language other than Italian falls back to English.
 */
export function koalaChoiceAnswer(label: string, locale: string | null | undefined): string {
  const italian = !locale || matchUiLocale(locale, ["it"] as const) === "it";
  return `${italian ? "Scelta" : "Choice"}: ${label}`;
}
