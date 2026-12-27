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
  if (result.startsWith("Correct ")) return result;
  const { outcome } = JSON.parse(result);
  return outcome
    ? `Stop scheduling. Speak only this sentence: ${outcome}`
    : `No clear answer. Speak only the new question and wait. Use its turn for confirm_time: ${result}`;
}

const days =
  "zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove venti ventuno ventidue ventitré ventiquattro venticinque ventisei ventisette ventotto ventinove trenta trentuno".split(
    " ",
  );
export function matchesQuestion(question: string, spoken: string, slot: Slot, italian: boolean) {
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/:(?!\d)/g, "")
      .replace(/[.,!?’'\s]/gu, "");
  const variants = [question];
  if (italian) {
    const day = Number(slot.label.slice(8, 10));
    const hour = Number(slot.time.slice(0, 2));
    const minute = slot.time.slice(3);
    const word = hours[hour]!;
    const clocks =
      minute === "00"
        ? [word, slot.time, String(hour)]
        : minute === "15"
          ? [slot.time, word + " e un quarto"]
          : minute === "30"
            ? [slot.time, word + " e mezza"]
            : [slot.time];
    const clock = clocks.find(
      (value) =>
        question.includes("alle " + value + ",") || question.includes("alle " + value + "?"),
    );
    for (const value of clocks) {
      const version = clock ? question.replace("alle " + clock, "alle " + value) : question;
      variants.push(version, version.replace(" " + day + " ", " " + days[day] + " "));
    }
  }
  return variants.some(
    (value) =>
      normalize(spoken) === normalize(value) ||
      normalize(spoken) === normalize("Perfetto! " + value),
  );
}

export function outcomeLine(status: string, italian: boolean) {
  if (status === "booked")
    return italian ? "L’appuntamento è prenotato." : "Your appointment is booked.";
  if (status === "uncertain")
    return italian
      ? "La prenotazione è da verificare. Seguirà una conferma."
      : "The booking needs checking. Confirmation will follow.";
  return italian ? "Non ho prenotato l’appuntamento." : "I have not booked the appointment.";
}
export function correction(line: string) {
  return `Correct the preceding statement immediately. Speak exactly this sentence: ${line}`;
}
