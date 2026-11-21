/**
 * Koala fork, progetti (21/11/2026), bozza di Leonardo `grafica/progetti`: how a project's dates
 * read. Pure functions on local calendar days; the screen passes today so tests stay stable.
 */
export type KoalaDueTone = "plain" | "late";
export type KoalaDueText = { text: string; tone: KoalaDueTone };
export type KoalaDueWords = {
  dueToday: string;
  /** «scade ven 28 nov» and «scade 1 dic». */
  dueOn: (when: string) => string;
  /** «scadeva il 20 nov»: a due date already past. */
  dueWas: (when: string) => string;
  /** «finito il 14 nov». */
  doneOn: (when: string) => string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The local calendar day of a moment, as a UTC midnight, so days subtract exactly. */
function dayOf(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}
/** A YYYY-MM-DD due date as the same kind of day. */
function dueDay(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}
/** Whole days from today to the due date: 0 today, 1 tomorrow, -1 yesterday. */
export function koalaDaysUntil(dueDate: string, now: Date) {
  return Math.round((dueDay(dueDate) - dayOf(now)) / DAY_MS);
}

function dueDateAsLocal(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

/** «28 nov», with the weekday («ven 28 nov») when the day is within a week. */
export function koalaShortDay(date: Date, locale: string, withWeekday: boolean) {
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" })
    .format(date)
    .replace(/\.$/, "");
  if (!withWeekday) return day;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" })
    .format(date)
    .replace(/\.$/, "");
  return `${weekday} ${day}`;
}

/**
 * The due line of a project: done projects say when they finished; a due date turns «late»
 * (red) only when it is today or past.
 */
export function koalaDueText(
  project: { stage: string; dueDate: string | null; doneAt: string | null },
  now: Date,
  locale: string,
  words: KoalaDueWords,
): KoalaDueText | null {
  if (project.stage === "done")
    return project.doneAt
      ? {
          text: words.doneOn(koalaShortDay(new Date(project.doneAt), locale, false)),
          tone: "plain",
        }
      : null;
  if (!project.dueDate) return null;
  const days = koalaDaysUntil(project.dueDate, now);
  const date = dueDateAsLocal(project.dueDate);
  if (days === 0) return { text: words.dueToday, tone: "late" };
  if (days < 0) return { text: words.dueWas(koalaShortDay(date, locale, false)), tone: "late" };
  return { text: words.dueOn(koalaShortDay(date, locale, days <= 7)), tone: "plain" };
}

/** «ven 28 novembre» on the project page. */
export function koalaLongDay(dueDate: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "long" })
    .format(dueDateAsLocal(dueDate))
    .replace(/\.(?= )/, "");
}

/** The time on a chat row: «12:37» today, «ieri», a weekday within a week, else «14 nov». */
export function koalaChatTime(
  iso: string,
  now: Date,
  locale: string,
  words: { yesterday: string },
) {
  const date = new Date(iso);
  const days = Math.round((dayOf(now) - dayOf(date)) / DAY_MS);
  if (days <= 0)
    return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(date);
  if (days === 1) return words.yesterday;
  if (days < 7)
    return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(date).replace(/\.$/, "");
  return koalaShortDay(date, locale, false);
}

/** The project's people for the agents' and teams' list: agents first, then teams. */
export function koalaSortAgents<T extends { kind: string; name: string }>(agents: readonly T[]) {
  return [...agents].sort(
    (a, b) =>
      Number(a.kind === "team") - Number(b.kind === "team") || a.name.localeCompare(b.name, "it"),
  );
}
