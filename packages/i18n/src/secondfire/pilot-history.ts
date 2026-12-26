import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import type { PilotHistoryEntry } from "@rakazo/contracts";
import { pilotSite } from "@rakazo/contracts";

export function pilotHistoryTitle(count: number) {
  return plural(count, { one: "# Pilot action", other: "# Pilot actions" });
}

function did({ action, control }: PilotHistoryEntry) {
  const name =
    control ||
    t({ message: "Something without a readable name", context: "computer command preview" });
  switch (action) {
    case "job":
      return t({ message: "Work started", context: "Pilot history" });
    case "site":
      return t({ message: "Went on to another site", context: "Pilot history" });
    case "open":
      return t({ message: "Page opened", context: "Pilot history" });
    case "scroll":
      return t({ message: "Page scrolled", context: "Pilot history" });
    case "login":
      return t({ message: "Saved login", context: "computer command preview" });
    case "type":
      return t({ message: `Wrote in “${name}”`, context: "Pilot history" });
    case "press":
      return t({ message: `Key pressed in “${name}”`, context: "Pilot history" });
    default:
      return t({ message: `Pressed “${name}”`, context: "Pilot history" });
  }
}

const GESTURES: PilotHistoryEntry["action"][] = ["click", "press", "type", "scroll", "send"];

function ended({ action, result }: PilotHistoryEntry) {
  switch (result) {
    case "done":
      // The page got it. What it did with it is not known.
      if (GESTURES.includes(action))
        return t({ message: "Done on the page", context: "Pilot history" });
      return t({ message: "Done", context: "Pilot history" });
    case "uncertain":
      return t({ message: "Outcome uncertain", context: "Pilot history" });
    case "halfway":
      return t({
        message: "A first request left, the next one was stopped: outcome uncertain",
        context: "Pilot history",
      });
    case "sent":
      return t({
        message: "The message left once, and the site answered",
        context: "Pilot history",
      });
    case "answered":
      return t({
        message: "The request you approved left once, and the site answered",
        context: "Pilot history",
      });
    case "refused":
      return t({ message: "Refused", context: "Pilot history" });
    case "held":
      return t({ message: "Stopped before leaving", context: "Pilot history" });
    case "asked":
      return t({ message: "Asked before doing it", context: "Pilot history" });
    case "started":
      return t({ message: "In progress", context: "Pilot history" });
    case "allowed":
      if (action === "job" || action === "site")
        return t({ message: "Allowed", context: "Pilot history" });
      return t({ message: "Not done", context: "Pilot history" });
    case "skipped":
      return t({ message: "Not done", context: "Pilot history" });
  }
}

/** Whose answer an action had. One that went with the yes to the whole work has none of its own. */
function answer(entry: PilotHistoryEntry, time: string) {
  const name = entry.confirmedBy;
  if (entry.consent === "always")
    return name
      ? t({ message: `Always allowed by ${name}`, context: "Pilot history" })
      : t({ message: "Always allowed", context: "computer command preview" });
  if (entry.consent === "job" && entry.action !== "job" && entry.action !== "site") return;
  if (entry.result === "refused")
    return name
      ? t({ message: `No from ${name}, ${time}`, context: "Pilot history" })
      : t({ message: `No at ${time}`, context: "Pilot history" });
  return name
    ? t({ message: `Yes from ${name}, ${time}`, context: "Pilot history" })
    : t({ message: `Yes at ${time}`, context: "Pilot history" });
}

/** One line of what Pilot did, in the person's language and at their own time. */
export function pilotHistoryLine(entry: PilotHistoryEntry) {
  const clock = new Intl.DateTimeFormat(i18n.locale || "en", { timeStyle: "short" });
  return {
    time: clock.format(new Date(entry.at)),
    action: did(entry),
    site: pilotSite(entry.site),
    answer: answer(entry, clock.format(new Date(entry.confirmedAt))),
    result: ended(entry),
    uncertain: entry.result === "uncertain" || entry.result === "halfway",
  };
}
