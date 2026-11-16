import type { KoalaCheck, KoalaCheckOutcome, ThreadMessage } from "@rakazo/contracts";

/** Koala fork: pure helpers behind the Checks screens. */

/** A reply the menu can turn into a check: an agent's own message in a chat or a group. */
export function isCorrectableReply(message: ThreadMessage): message is ThreadMessage & {
  botId: string;
} {
  return (
    message.role === "bot" &&
    Boolean(message.botId) &&
    !message.id.startsWith("progress:") &&
    !message.id.startsWith("subagent:") &&
    !message.id.startsWith("optimistic:")
  );
}

export type KoalaCheckRowStatus =
  | "running"
  | "queued"
  | "try-failed"
  | "failed"
  | "passed"
  | "never";

/**
 * What the row shows: a try in progress first, then a try that could not run, then the verdict.
 * `startFailedAt` is when the screen could not start a try; a later result replaces it.
 */
export function rowStatus(check: KoalaCheck, startFailedAt?: string): KoalaCheckRowStatus {
  if (check.state === "running") return "running";
  if (check.state === "queued") return "queued";
  const newest = [check.latest?.createdAt, check.lastVerdict?.createdAt]
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);
  if (startFailedAt && (!newest || newest < startFailedAt)) return "try-failed";
  const latest = check.latest;
  const verdict = check.lastVerdict;
  if (latest?.verdict === "error" && (!verdict || latest.createdAt >= verdict.createdAt))
    return "try-failed";
  if (verdict?.verdict === "failed") return "failed";
  if (verdict?.verdict === "passed") return "passed";
  return "never";
}

/** When the shown result finished: the try that failed to run, or the verdict. */
export function shownOutcome(check: KoalaCheck): KoalaCheckOutcome | null {
  const status = rowStatus(check);
  if (status === "try-failed") return check.latest;
  return check.lastVerdict;
}

export function koalaCheckCount(checks: readonly KoalaCheck[]) {
  return {
    total: checks.length,
    passed: checks.filter((check) => check.lastVerdict?.verdict === "passed").length,
    tried: checks.filter((check) => check.lastVerdict).length,
    failed: checks.some((check) => check.lastVerdict?.verdict === "failed"),
  };
}

/**
 * While anything waits or runs, rows keep the places they had when the tries began; the list
 * takes the server's order again once everything is at rest.
 */
export function displayOrder(
  checks: readonly KoalaCheck[],
  frozen: readonly string[] | null,
): KoalaCheck[] {
  if (!frozen) return [...checks];
  const place = new Map(frozen.map((id, index) => [id, index]));
  return [...checks].sort(
    (left, right) =>
      (place.get(left.id) ?? Number.MAX_SAFE_INTEGER) -
      (place.get(right.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

export type WhenParts =
  | { kind: "now" }
  | { kind: "today"; time: string }
  | { kind: "yesterday"; time: string }
  | { kind: "date"; date: string };

const sameDay = (left: Date, right: Date) =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate();

/** "now", "today 9:12", "yesterday 9:12" or "12 Nov", in the reader's language. */
export function whenParts(iso: string, now: Date, locale: string, withTime = true): WhenParts {
  const date = new Date(iso);
  if (withTime && now.getTime() - date.getTime() < 60_000) return { kind: "now" };
  const time = date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  if (sameDay(date, now)) return { kind: "today", time };
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (withTime && sameDay(date, yesterday)) return { kind: "yesterday", time };
  return {
    kind: "date",
    date: date.toLocaleDateString(locale, { day: "numeric", month: "short" }).replace(/\.$/, ""),
  };
}
