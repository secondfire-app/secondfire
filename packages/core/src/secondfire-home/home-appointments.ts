import type { CalendarEntry } from "@secondfire/contracts";
import { homeMidnight } from "./home-time.js";

export function appointmentRange(now: Date, includeTomorrow = false) {
  const start = homeMidnight(now);
  return {
    from: start.toISOString(),
    to: homeMidnight(start, includeTomorrow ? 2 : 1).toISOString(),
  };
}

export type HomeAppointment = {
  id: string;
  source: CalendarEntry["source"];
  title: string;
  note?: string;
  done: boolean;
  /** The end has passed. It does not mean someone attended. */
  elapsed: boolean;
  /** A date without a time belongs in the list, never at an invented hour. */
  from: number | null;
  /** The right edge of the mark, clipped to this local day. */
  until: number | null;
  /** A timed event that reaches the next day needs its true end in the schedule. */
  laterEnd?: { at: Date; distant: boolean };
  continues: boolean;
};

const minute = (date: Date) => date.getHours() * 60 + date.getMinutes();

/** Calendar uses an exclusive end. Compare instants first, then draw on the local clock. */
export function homeAppointments(entries: readonly CalendarEntry[], now: Date) {
  const start = homeMidnight(now);
  const end = homeMidnight(start, 1);
  const appointments: HomeAppointment[] = [];
  for (const entry of entries) {
    if (entry.source === "routine" || entry.status === "cancelled") continue;
    const begins = new Date(entry.startsAt);
    const ends = entry.endsAt ? new Date(entry.endsAt) : null;
    if (begins >= end || (begins < start && (!ends || ends <= start))) continue;
    const continues = begins < start;
    const from = entry.allDay ? null : continues ? 0 : minute(begins);
    const until = !ends ? null : ends >= end ? 1440 : minute(ends);
    // A one-line calendar note can accompany the title. Leave meeting links and long notes in Calendar.
    const note = entry.source === "collection" ? entry.notes?.trim() : undefined;
    appointments.push({
      id: entry.id,
      source: entry.source,
      title: entry.title,
      elapsed: ends !== null && ends <= now,
      done: entry.status === "done",
      note:
        note && note.length <= 120 && !note.includes("://") && !note.includes("\n")
          ? note
          : undefined,
      from,
      // After a daylight-saving rollback a later instant can have an earlier clock time.
      until: from !== null && until !== null && until > from ? until : null,
      laterEnd:
        !entry.allDay && ends && ends >= end
          ? { at: ends, distant: ends >= homeMidnight(start, 7) }
          : undefined,
      continues,
    });
  }
  return appointments.sort((a, b) => (a.from ?? -1) - (b.from ?? -1));
}

/** At a day boundary, keep a half-day or longer span from absorbing shorter visits. */
export function coversDay({ from, until }: HomeAppointment) {
  return (
    from === null || (until !== null && (from === 0 || until === 1440) && until - from >= 12 * 60)
  );
}

/** Adjacent tiny marks share a single target that opens the complete list. */
export function appointmentSlots(
  appointments: readonly HomeAppointment[],
  labelMinutes: number,
  end: number,
) {
  const slots: {
    from: number;
    until: number;
    first: HomeAppointment;
    laterEnd: HomeAppointment["laterEnd"];
    count: number;
    past: boolean;
  }[] = [];
  for (const item of appointments) {
    if (item.from === null || coversDay(item)) continue;
    const previous = slots.at(-1);
    const until = item.until ?? item.from;
    const past = item.done || item.elapsed;
    // A short mark against the right edge needs its label on the left. Both labels
    // must fit in that gap, or the two entries need a shared target.
    const needsLeft = end - until < labelMinutes && until - item.from < labelMinutes;
    const clearance = needsLeft ? labelMinutes * 2 : labelMinutes;
    if (previous && item.from < previous.until + clearance) {
      previous.until = Math.max(previous.until, until);
      if (item.laterEnd && (!previous.laterEnd || item.laterEnd.at > previous.laterEnd.at))
        previous.laterEnd = item.laterEnd;
      previous.past &&= past;
      previous.count++;
    } else {
      slots.push({ from: item.from, until, first: item, laterEnd: item.laterEnd, count: 1, past });
    }
  }
  return slots;
}
