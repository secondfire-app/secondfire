import { CalendarRef, PhoneCallFact } from "@secondfire/contracts";
import { z } from "zod";

export const callbacksEnabled = () => process.env.SECONDFIRE_PHONE_CALLBACKS === "1";
const label = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const field = z.strictObject({ name: label, type: z.enum(["text", "number", "boolean"]) });
const schedule = z
  .strictObject({
    calendar: CalendarRef.extend({ source: z.literal("connected") }),
    timeZone: label,
    minutes: z.int().min(5).max(120),
    starts: z
      .array(z.iso.datetime({ offset: true }))
      .min(1)
      .max(6),
  })
  .refine(({ timeZone, starts }) => {
    try {
      const times = starts.map(Date.parse);
      const zone = new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "longOffset" });
      return (
        !/^[+-]/.test(timeZone) &&
        starts.every((start, i) => {
          const offset = zone.formatToParts(times[i]).find((p) => p.type === "timeZoneName")?.value;
          return (
            times[i]! % 60000 === 0 &&
            (i === 0 || times[i]! > times[i - 1]!) &&
            (start.endsWith("Z") ||
              start.endsWith(offset === "GMT" ? "+00:00" : String(offset?.slice(3))))
          );
        }) &&
        times.at(-1)! - times[0]! < 30 * 86400000
      );
    } catch {
      return false;
    }
  });

export const CallbackPlan = z.strictObject({
  fields: z
    .array(field)
    .max(5)
    .refine((fields) => new Set(fields.map((f) => f.name)).size === fields.length),
  humanReply: label.optional(),
  noiseReply: label.optional(),
  changeReply: label.optional(),
  schedule: schedule.optional(),
  italian: z.boolean().optional(),
  title: label.optional(),
  calendarZone: label.optional(),
  binding: z.string().length(64).optional(),
});
export type Plan = z.infer<typeof CallbackPlan>;
export type Schedule = NonNullable<Plan["schedule"]>;
export const PlanState = z.object({
  facts: z.array(PhoneCallFact),
  plan: CallbackPlan,
  answers: z.array(z.union([z.string().max(200), z.number(), z.boolean(), z.null()])),
  doubts: z.number().int().min(0).max(2).optional(),
  human: z.boolean(),
  handledAt: z.iso.datetime().optional(),
  optedOut: z.boolean(),
  unchecked: z.boolean().optional(),
  booking: z
    .object({
      start: z.string(),
      changeRequested: z.boolean().optional(),
      needsReview: z.boolean().optional(),
      status: z.enum(["uncertain", "booked"]),
    })
    .optional(),
});
export type State = z.infer<typeof PlanState>;

export function initialFacts(input: { facts: z.infer<typeof PhoneCallFact>[]; callback?: Plan }) {
  const plan = input.callback;
  return plan
    ? {
        facts: input.facts,
        plan,
        answers: plan.fields.map(() => null),
        human: false,
        optedOut: false,
      }
    : input.facts;
}

export function callbackReport(facts: unknown) {
  if (Array.isArray(facts)) return {};
  const data = PlanState.safeParse(facts).data;
  if (!data) return {};
  return {
    callback: {
      answers: data.plan.fields.map((field, i) => ({ ...field, value: data.answers[i] })),
      humanRequested: data.human,
      doNotCall: data.optedOut,
      booking: data.booking,
    },
  };
}

export function slotInfo(schedule: Schedule, start: string) {
  const { timeZone, minutes } = schedule;
  const date = new Date(start);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  const time = `${part("hour")}:${part("minute")}`;
  return {
    start: date.toISOString(),
    end: new Date(date.getTime() + minutes * 60000).toISOString(),
    time,
    label: `${part("year")}-${part("month")}-${part("day")} ${time} ${timeZone} (${part("timeZoneName")})`,
  };
}
export type Slot = ReturnType<typeof slotInfo>;

export function callbackOutcome(facts: unknown, fallback?: string) {
  const state = PlanState.safeParse(facts).data;
  if (!state) return fallback;
  const it = state.plan.italian;
  const lines: string[] = [];
  if (state.optedOut)
    lines.push(it ? "Numero bloccato per tutto lo Space." : "Number blocked across this Space.");
  else if (state.unchecked)
    lines.push(
      it
        ? "Non ho potuto controllare se ha chiesto di non essere richiamato. Rileggi la trascrizione."
        : "I couldn't check whether they asked not to be called again. Review the transcript.",
    );
  if (state.plan.schedule) {
    const booking = state.booking;
    if (booking?.changeRequested)
      lines.push(
        it
          ? "Richiesta di modifica o disdetta. L’appuntamento è ancora in agenda."
          : "Change or cancellation requested. The appointment is still booked.",
      );
    else if (booking?.needsReview)
      lines.push(
        it
          ? "Verifica nella trascrizione se è stata chiesta una modifica o una disdetta."
          : "Review the transcript for a possible change or cancellation.",
      );
    if (booking?.status === "booked")
      lines.push(
        (it ? "Prenotato: " : "Booked: ") + slotInfo(state.plan.schedule, booking.start).label,
      );
    else if (booking)
      lines.push(
        it
          ? "Esito incerto. Verifica l’agenda prima di confermare."
          : "Booking uncertain. Check the calendar before confirming.",
      );
    else lines.push(it ? "Nessun appuntamento prenotato." : "No appointment booked.");
    if (state.human && !booking?.changeRequested && !state.optedOut && !state.unchecked)
      lines.push(it ? "Richiesta da gestire." : "Follow-up requested.");
  } else if (fallback) lines.push(fallback);
  return lines.join(" ").slice(0, 2000) || fallback;
}
