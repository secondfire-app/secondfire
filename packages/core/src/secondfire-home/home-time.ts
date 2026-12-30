/** Both on the same calendar day, by this device's clock. */
export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** The start of a Home day by the device clock, including days with 23 or 25 hours. */
export function homeMidnight(now: Date, days = 0): Date {
  const date = new Date(now);
  date.setDate(now.getDate() + days);
  date.setHours(0, 0, 0, 0);
  return date;
}

type PartOfDay = "morning" | "afternoon" | "evening";

/** A language that says «good morning» past noon gives its own hour for the afternoon. */
export function partOfDay(now: Date, afternoonFrom = 12): PartOfDay {
  const hour = now.getHours();
  if (hour < 5 || hour >= 18) return "evening";
  return hour < afternoonFrom ? "morning" : "afternoon";
}

/** How long something has waited, in the largest whole unit. */
export function waitingFor(
  since: string,
  now: Date,
): { unit: "minutes" | "hours" | "days"; count: number } {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
  if (minutes < 60) return { unit: "minutes", count: minutes };
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? { unit: "hours", count: hours }
    : { unit: "days", count: Math.floor(hours / 24) };
}

/** The person's first name as they wrote it, or nothing when their name is only an address. */
export function firstName(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first.includes("@") ? "" : first;
}

/** "MR" for Marta Righi, for a picture that is missing. Nothing when the name is only an address. */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((word) => word && !word.includes("@"));
  return [words[0], words.length > 1 ? words.at(-1) : undefined]
    .map((word) => [...(word ?? "")][0] ?? "")
    .join("")
    .toLocaleUpperCase();
}
