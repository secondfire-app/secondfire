import { i18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import type { MessageBlock, PilotHistoryEntry } from "@secondfire/contracts";
import { pilotSite } from "@secondfire/contracts";

export function pilotHistoryTitle(count: number) {
  return plural(count, { one: "# Pilot action", other: "# Pilot actions" });
}

function did({ action, control, byPerson, yesEnded }: PilotHistoryEntry) {
  if (byPerson)
    return t({ message: "You used Pilot's browser yourself", context: "Pilot history" });
  if (yesEnded)
    return t({
      message:
        "“Always allow” has ended for this site: in two jobs in a row the sign-in could not be verified. You will be asked before the next sign-in.",
      context: "Pilot history",
    });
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
    case "closed":
      return t({
        message:
          "Pilot closed this page because it had stopped something that was about to leave. What was written on it may be lost.",
        context: "Pilot history",
      });
    case "dropped":
      return t({
        message:
          "This site had sends waiting from before this work. Closing the page deleted them, and they will not leave any more. If you wrote something while the network was down, check on the site and, if needed, send it again.",
        context: "Pilot history",
      });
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

function ended({ action, result, byPerson, slow, yesEnded }: PilotHistoryEntry) {
  // These lines say all of it by themselves.
  if (byPerson || yesEnded || ["closed", "dropped"].includes(action)) return "";
  const start = action === "job" || action === "site";
  switch (result) {
    case "done":
      if (start) return t({ message: "Allowed", context: "Pilot history" });
      if (slow)
        return t({
          message:
            "Page opened, but not fully loaded: the time ran out. Some parts may be missing.",
          context: "Pilot history",
        });
      // The page got it. What it did with it is not known.
      if (GESTURES.includes(action))
        return t({ message: "Done on the page", context: "Pilot history" });
      return t({ message: "Done", context: "Pilot history" });
    case "uncertain":
      return t({ message: "Outcome uncertain", context: "Pilot history" });
    case "halfway":
      return t({
        message: "The site answered. A later request was stopped.",
        context: "Pilot history",
      });
    case "stopped":
      if (action === "type" || action === "scroll" || action === "open")
        return t({
          message: "The page wanted to send something more and Pilot stopped it: outcome uncertain",
          context: "Pilot history",
        });
      return t({
        message:
          "Pressed. The page wanted to send something more and Pilot stopped it: outcome uncertain",
        context: "Pilot history",
      });
    case "opened":
      if (slow)
        return t({
          message:
            "Page opened, but not fully loaded: the time ran out. Some parts may be missing. Pilot also stopped data the page wanted to send by itself.",
          context: "Pilot history",
        });
      return t({
        message:
          "Page opened. Some parts may be missing: Pilot stopped what the page wanted to send by itself.",
        context: "Pilot history",
      });
    case "expired":
      return t({
        message: "Expired without an answer: it did not leave",
        context: "Pilot history",
      });
    case "moved":
      return t({
        message: "The page changed before the yes: it did not leave",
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
      if (start) return t({ message: "Allowed", context: "Pilot history" });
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
    uncertain: ["uncertain", "halfway", "stopped"].includes(entry.result),
  };
}

type Unsent = NonNullable<Extract<MessageBlock, { kind: "ask" }>["unsent"]>;

/** Why what a card asked about surely did not leave. */
export function pilotUnsent(why: Unsent) {
  return why === "expired"
    ? t({
        message:
          "Ten minutes went by without an answer. This request did not leave, and the page was closed. To try again, ask the bot again.",
        context: "Pilot history",
      })
    : t({
        message:
          "The page changed while I waited for your answer. The yes does not count any more, and this request did not leave.",
        context: "Pilot history",
      });
}
