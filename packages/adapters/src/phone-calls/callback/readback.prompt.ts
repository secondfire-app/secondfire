import type { Slot } from "./plan.js";

const hours =
  "mezzanotte una due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove venti ventuno ventidue ventitré".split(
    " ",
  );

export function questionFor(
  slot: Slot,
  timeZone: string,
  italian: boolean,
  sameZone: boolean,
  retry: boolean,
) {
  const date = new Date(slot.start);
  const locale = italian ? "it-IT" : "en-GB";
  const day = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
  const local = new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
  });
  const repeated = [-60, -30, 30, 60].some(
    (minutes) => local.format(date.getTime() + minutes * 60000) === local.format(date),
  );
  const zone =
    sameZone && !repeated
      ? ""
      : ", " +
        new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "long" })
          .formatToParts(date)
          .find((p) => p.type === "timeZoneName")?.value;
  if (!italian) {
    const clock = new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
    return retry
      ? `Shall I book ${day} at ${clock}${zone}?`
      : `Does ${day} at ${clock}${zone} work for you?`;
  }
  const hour = Number(slot.time.slice(0, 2));
  const minute = slot.time.slice(3);
  const clock =
    minute === "00" || minute === "30"
      ? (hour === 0 ? "a " : hour === 1 ? "all’" : "alle ") +
        hours[hour] +
        (minute === "30" ? " e mezza" : "")
      : "alle " + slot.time;
  const when = `${day} ${clock}${zone}`;
  return retry
    ? `Conferma l’appuntamento per ${when}?`
    : `${when[0]!.toUpperCase()}${when.slice(1)}, va bene?`;
}

export function silenceInstruction(result: string) {
  return result === "not_booked"
    ? "Tell them no appointment was made. Stop scheduling."
    : `No clear answer. Speak only the new question and wait. Use its turn for confirm_time: ${result}`;
}
