import { i18n } from "@lingui/core";
import { ph, t } from "@lingui/core/macro";
import { homeMidnight, partOfDay, sameDay, waitingFor } from "@secondfire/core/secondfire-home";

export * from "./home-first.js";
export * from "./home-words.js";

const locale = () => i18n.locale || "en";
const day = (at: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale(), { day: "numeric", ...options }).format(at);
export const minuteText = (minute: number) => clockText(new Date(2000, 0, 1, 0, minute));

/** "9:40" where the day has 24 hours, "9:40 AM" where it has 12. */
export function clockText(at: Date): string {
  return new Intl.DateTimeFormat(locale(), { hour: "numeric", minute: "2-digit" }).format(at);
}

/** A deadline uses the minutes only when they add information. */
export function dueTime(at: Date): string {
  return at.getMinutes()
    ? clockText(at)
    : new Intl.DateTimeFormat(locale(), { hour: "numeric" }).format(at);
}

/** Compact ticks omit zero minutes and keep the day period on a 12-hour clock. */
export function hourText(hour: number, style: "full" | "compact" = "full"): string {
  const at = new Date(2000, 0, 1, hour);
  const format = new Intl.DateTimeFormat(locale(), { hour: "numeric" });
  return style === "compact" || format.resolvedOptions().hour12 ? format.format(at) : clockText(at);
}

export function greetingText(now: Date, name: string): string {
  // In Italian it is «buongiorno» until after lunch.
  const part = partOfDay(now, locale().startsWith("it") ? 13 : 12);
  if (part === "morning") return name ? t`Good morning, ${ph({ name })}.` : t`Good morning.`;
  if (part === "afternoon") return name ? t`Good afternoon, ${ph({ name })}.` : t`Good afternoon.`;
  return name ? t`Good evening, ${ph({ name })}.` : t`Good evening.`;
}

/** "Tuesday, January 12." */
export function dateText(at: Date): string {
  const date = day(at, { weekday: "long", month: "long" });
  return `${date.charAt(0).toLocaleUpperCase(locale())}${date.slice(1)}.`;
}

/** When something ended: the time today, then the day. */
export function endedText(iso: string, now: Date): string {
  const at = new Date(iso);
  if (sameDay(at, now)) return clockText(at);
  if (sameDay(at, homeMidnight(now, -1)))
    return t({ message: "yesterday", context: "when a job ended" });
  return day(at, { weekday: "short", month: "short" });
}

/** When something starts: the time today and tomorrow, then the day too. */
export function startText(at: Date, now: Date): string {
  const time = clockText(at);
  if (sameDay(at, now)) return time;
  if (sameDay(at, homeMidnight(now, 1))) return t`tomorrow ${ph({ time })}`;
  return `${day(at, { weekday: "short", month: "short" })}, ${time}`;
}

/** How long something has waited: "now", "8 min", "1 h", "2 d". */
export function waitText(since: string, now: Date): string {
  const { unit, count } = waitingFor(since, now);
  if (count === 0) return t({ message: "now", context: "how long a request has waited" });
  if (unit === "minutes") return t`${ph({ count })} min`;
  return unit === "hours" ? t`${ph({ count })} h` : t`${ph({ count })} d`;
}

export function approvalDeadlineText(
  deadline: string,
  now: Date,
  expired = Date.parse(deadline) <= now.getTime(),
) {
  if (expired) return t({ message: "Expired", context: "an approval request" });
  const due = new Date(deadline);
  if (sameDay(due, now)) return t`Due ${ph({ time: dueTime(due) })}`;
  return t`Due on ${ph({ when: startText(due, now) })}`;
}

/** Wait for the first full minute of a measured job before saying how long it has taken. */
export function workDuration(started: string | undefined, now: Date) {
  return started && now.getTime() - Date.parse(started) >= 60_000 ? waitText(started, now) : null;
}
