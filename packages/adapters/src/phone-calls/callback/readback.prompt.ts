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
      : `alle ${slot.time}`;
  const when = `${day} ${clock}${zone}`;
  return retry
    ? `Conferma l’appuntamento per ${when}?`
    : `${when[0]!.toUpperCase()}${when.slice(1)}, va bene?`;
}

/** A line that only fills the wait for a tool still running. */
export function isWaiting(result: string) {
  return result.startsWith('{"waiting":');
}

export function silenceInstruction(result: string) {
  if (result.startsWith("Correct ")) return result;
  const { outcome, waiting } = JSON.parse(result);
  if (outcome) return `Speak only this result: ${outcome}`;
  if (waiting) return `Say only this short sentence once, then wait silently: ${waiting}`;
  return `No clear answer. Speak only the new question and wait. Use its turn for confirm_time: ${result}`;
}

const days =
  "zero uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici quindici sedici diciassette diciotto diciannove venti ventuno ventidue ventitré ventiquattro venticinque ventisei ventisette ventotto ventinove trenta trentuno".split(
    " ",
  );
// Parse the server's own readback, never the caller's intent. Keep the weekday,
// month, time zone and question intact so a second question cannot slip through.
function words(text: string) {
  return text
    .toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1:")
    .replace(/:(?!\d)|[.,!?]/g, " ")
    .replace(/[’']/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(perfetto|allora|bene) /, "");
}
export function sameOutcome(expected: string, spoken: string) {
  const actual = words(spoken).replace(/ arrivederci$/, "");
  return [
    actual,
    ...[true, false].map((it) =>
      actual.startsWith(`${words(waitingLine(it))} `)
        ? actual.slice(words(waitingLine(it)).length + 1)
        : actual,
    ),
  ].includes(words(expected));
}
function numberOf(word: string) {
  if (/^\d{1,2}$/.test(word)) return Number(word);
  if (word === "ventitre") return 23;
  if (word === "una") return 1;
  if (word === "mezzanotte") return 0;
  for (const [i, tens] of ["trenta", "quaranta", "cinquanta"].entries()) {
    for (let n = 0; n < 10; n++) {
      const prefix = n === 1 || n === 8 ? tens.slice(0, -1) : tens;
      if (word.replace(/é$/, "e") === prefix + (n ? days[n] : "")) return 30 + 10 * i + n;
    }
  }
  return days.indexOf(word);
}
function parsed(text: string) {
  const line = words(text)
    .replace(" alluna ", " alle una ")
    .replace(" a mezzanotte ", " alle mezzanotte ")
    .replace(" alle ore ", " alle ")
    .replace(" primo ", " 1 ");
  const match =
    /^(.*?) (\S+) (\p{L}+) alle ([\p{L}\d]+)(?::(\d\d)| e (un quarto|[\p{L}\d]+)| (meno un quarto))?(?: (?:del|di) (pomeriggio|mattino|mattina|sera))?(.*)$/u.exec(
      line,
    );
  if (!match) return;
  const [, prefix, day, month, h, digits, part, quarter, period, tail] = match;
  let hour = numberOf(h!);
  const minute = digits
    ? Number(digits)
    : quarter
      ? 45
      : part === "un quarto"
        ? 15
        : part === "mezzo" || part === "mezza"
          ? 30
          : part
            ? numberOf(part)
            : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || numberOf(day!) < 1) return;
  if (period) {
    if (hour < 1 || hour > 12) return;
    hour = (hour % 12) + (period === "pomeriggio" || period === "sera" ? 12 : 0);
  }
  if (quarter) hour = (hour + 23) % 24;
  return { day: numberOf(day!), hour, minute, context: JSON.stringify([prefix, month, tail]) };
}
export function matchesQuestion(question: string, spoken: string, slot: Slot, italian: boolean) {
  if (words(question) === words(spoken)) return true;
  if (!italian) return false;
  const expected = parsed(question),
    actual = parsed(spoken);
  return (
    !!expected &&
    !!actual &&
    actual.context === expected.context &&
    actual.day === Number(slot.label.slice(8, 10)) &&
    actual.hour === Number(slot.time.slice(0, 2)) &&
    actual.minute === Number(slot.time.slice(3))
  );
}

export function waitingLine(italian: boolean) {
  return italian ? "Un attimo, verifico l'orario." : "One moment, I’m checking the time.";
}
export function outcomeLine(status: string, italian: boolean, approved?: string) {
  if (status === "call_back" || status === "change_requested") {
    const fact =
      status === "call_back"
        ? italian
          ? "Non ho prenotato l'appuntamento."
          : "I have not booked the appointment."
        : italian
          ? "L’appuntamento è ancora in agenda."
          : "The appointment is still booked.";
    return `${fact} ${approved ?? (italian ? "Segnalo la sua richiesta." : "I’m flagging your request.")}`;
  }
  if (status === "booked")
    return italian ? "L’appuntamento è prenotato." : "Your appointment is booked.";
  if (status === "unreported")
    return italian ? "La prenotazione è da verificare." : "The booking needs checking.";
  if (status === "uncertain")
    return italian
      ? "La prenotazione è da verificare. Segnalo la sua richiesta."
      : "The booking needs checking. I’m flagging your request.";
  return italian ? "Non ho prenotato l’appuntamento." : "I have not booked the appointment.";
}
export function correction(line: string) {
  return `Correct the preceding statement immediately. Speak exactly this sentence: ${line}`;
}
