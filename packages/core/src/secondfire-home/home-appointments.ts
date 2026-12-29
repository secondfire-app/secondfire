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
  title: string;
  note?: string;
  done: boolean;
  /** A date without a time belongs in the list, never at an invented hour. */
  from: number | null;
  until: number | null;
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
      title: entry.title,
      done: entry.status === "done",
      note:
        note && note.length <= 120 && !note.includes("://") && !note.includes("\n")
          ? note
          : undefined,
      from,
      // After a daylight-saving rollback a later instant can have an earlier clock time.
      until: from !== null && until !== null && until > from ? until : null,
      continues,
    });
  }
  return appointments.sort((a, b) => (a.from ?? -1) - (b.from ?? -1));
}

/** Adjacent tiny marks share a single target that opens the complete list. */
export function appointmentSlots(appointments: readonly HomeAppointment[], minimumMinutes: number) {
  const slots: {
    from: number;
    until: number;
    first: HomeAppointment;
    count: number;
    done: boolean;
  }[] = [];
  for (const item of appointments) {
    if (item.from === null) continue;
    const previous = slots.at(-1);
    const until = item.until ?? item.from;
    if (previous && item.from < Math.max(previous.until, previous.from + minimumMinutes)) {
      previous.until = Math.max(previous.until, until);
      previous.done &&= item.done;
      previous.count++;
    } else {
      slots.push({ from: item.from, until, first: item, count: 1, done: item.done });
    }
  }
  return slots;
}
