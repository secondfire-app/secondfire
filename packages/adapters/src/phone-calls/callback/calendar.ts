import { createHash } from "node:crypto";
import type { ConnectedCalendarOperation } from "@secondfire/adapter-kit";
import { CalendarResults } from "@secondfire/contracts";
import { withAbort } from "@secondfire/core";
import { runAsSystem } from "@secondfire/db";
import type { FleetCardSummary } from "../../approvals/approval-ask.js";
import { approvalDetailLength } from "../../approvals/approval-ask.js";
import { connectedContextFor } from "../../integrations/connection-context.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import type { ExecutorDeps } from "../../runs/executor/executor-deps.js";
import { refusal } from "../../runs/turn/tool-refusal.js";
import type { PlaceCallInput } from "../phone-call-request.js";
import { destinationLabel } from "../secondfire-destinations.js";
import type { Plan, Schedule, Slot } from "./plan.js";
import { slotInfo } from "./plan.js";

type Owner = { userId: string; spaceId: string; id: string };
export type CalendarDeps = Pick<ExecutorDeps, "connectors" | "prisma">;
export function calendarAccess(deps: CalendarDeps, owner: Owner, plan: Plan, stop: AbortSignal) {
  const { userId, spaceId, id } = owner;
  return async (
    operation: ConnectedCalendarOperation,
    guard = () => true,
    undoId?: string,
  ): Promise<{ binding: string; data: unknown; undo?: (id: string) => Promise<boolean> }> => {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(6000)]);
    const target = plan.schedule?.calendar;
    if (
      !target ||
      ("calendar" in operation.input &&
        (operation.input.calendar.source !== "connected" ||
          operation.input.calendar.accountId !== target.accountId ||
          operation.input.calendar.calendarId !== target.calendarId)) ||
      ("accountId" in operation.input && operation.input.accountId !== target.accountId)
    )
      throw new Error("Missing calendar");
    const { connectedConnections } = await withAbort(
      runAsSystem("check the personal callback calendar", () =>
        connectedContextFor(deps.prisma, { userId, spaceId }),
      ),
      signal,
    );
    const account = connectedConnections?.find(
      (c) => c.id === target.accountId && !c.organizationId,
    );
    const provider = account && deps.connectors?.managed(account.connectorId)?.calendarProvider;
    if (!account || !provider?.supportsCalendar(account)) throw new Error("Unavailable calendar");
    const binding = createHash("sha256")
      .update(
        JSON.stringify([
          userId,
          spaceId,
          account.id,
          account.connectorId,
          account.providerRef,
          target.calendarId,
        ]),
      )
      .digest("hex");
    if ((operation.action !== "list_calendars" || plan.binding) && binding !== plan.binding)
      throw new Error("Changed calendar");
    signal.throwIfAborted();
    if (!guard()) throw new Error("Call changed");
    if (undoId) {
      if (operation.action !== "create_calendar_event" || !provider.rollbackAppointment)
        throw new Error("Cannot verify cancellation");
      const removed = await withAbort(
        provider.rollbackAppointment(account, target.calendarId, undoId, `callback:${id}`, {
          userId,
          spaceId,
          operationId: id,
          traceId: id,
          signal,
          connectedConnections: [account],
        }),
        signal,
      );
      return { binding, data: removed };
    }
    const result = await withAbort(
      provider.calendar(account, operation, `callback:${id}`, {
        userId,
        spaceId,
        operationId: id,
        traceId: id,
        signal,
        connectedConnections: [account],
      }),
      signal,
    );
    if (result.status !== "ok") throw new Error("Calendar did not confirm");
    return {
      binding,
      data: result.data,
      undo: async (eventId) =>
        (await calendarAccess(deps, owner, plan, stop)(operation, () => true, eventId)).data ===
        true,
    };
  };
}
export type Access = ReturnType<typeof calendarAccess>;

async function prepareCallback(
  ctx: RunContext,
  plan: Plan,
  name: string,
  italian: boolean,
): Promise<{ error: string } | { lines: string[] }> {
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.userId !== ctx.bot.userId ||
    ctx.thread.groupId ||
    ctx.thread.externalConversationId ||
    (await ctx.trust.receivedOutsideMessage())
  )
    return { error: "Callbacks require the owner's private chat." };
  const replies = [plan.humanReply, plan.noiseReply, plan.changeReply];
  if (replies.some(Boolean)) {
    const lines = (await ctx.trust.loadOwnerWords()).split("\n").map((line) => line.trim());
    if (replies.some((reply) => reply && !lines.includes(reply)))
      return { error: "Use the owner's exact standalone follow-up statement or omit it." };
  }
  const lines = [
    italian
      ? "Richiamo richiesto. Registra eventuali richieste di blocco o di parlare con una persona."
      : "Requested callback. Record any request to stop future calls or speak to a person.",
  ];
  const schedule = plan.schedule;
  if (schedule) {
    const accountId = schedule.calendar.accountId;
    const unavailable = {
      error: "Choose an available writable personal calendar in this Space and future times.",
    };
    if (
      !ctx.context.connectedConnections?.some((c) => c.id === accountId) ||
      schedule.starts.some((s) => Date.parse(s) <= Date.now())
    )
      return unavailable;
    try {
      const access = calendarAccess(
        ctx.deps,
        ctx.run,
        { ...plan, binding: undefined },
        ctx.context.signal,
      );
      const { binding, data } = await access({
        action: "list_calendars",
        input: { source: "connected", accountId },
      });
      const match = CalendarResults.list_calendars
        .parse(data)
        .calendars.find(
          (c) =>
            c.source === "connected" &&
            c.accountId === accountId &&
            c.calendarId === schedule.calendar.calendarId &&
            c.writable,
        );
      if (
        !match?.name.trim() ||
        !match.accountName.trim() ||
        /[\p{Cc}\p{Cf}]/u.test(match.name + match.accountName)
      )
        return unavailable;
      plan.binding = binding;
      plan.calendarZone = match.timeZone;
      plan.title = (italian ? "Appuntamento con " : "Appointment with ") + name;
      if (plan.title.length > 80 || /[\p{Cc}\p{Cf}]/u.test(plan.title)) return unavailable;
      lines.push(
        plan.title,
        italian
          ? "Annulla se ritira il consenso durante la scrittura."
          : "Undo if consent is withdrawn during creation.",
        italian
          ? `Controlla e prenota dopo conferma per ${schedule.minutes} minuti su ${match.accountName} / ${match.name}.`
          : `Check availability and book one ${schedule.minutes}-minute appointment after confirmation on ${match.accountName} / ${match.name}.`,
        ...schedule.starts.map((s) => slotInfo(schedule, s).label),
      );
    } catch {
      return unavailable;
    }
  }
  for (const field of plan.fields)
    lines.push(
      italian
        ? `Chiedi ${field.name} (${{ text: "testo", number: "numero", boolean: "sì/no" }[field.type]}, facoltativo).`
        : `Ask for ${field.name} (${field.type}, optional).`,
    );
  if (plan.humanReply)
    lines.push(
      italian
        ? `Se chiede una persona: ${plan.humanReply}`
        : `If they request a person: ${plan.humanReply}`,
    );
  if (plan.noiseReply)
    lines.push(
      italian
        ? `Se il rumore impedisce la conferma: ${plan.noiseReply}`
        : `If noise prevents confirmation: ${plan.noiseReply}`,
    );
  if (plan.changeReply)
    lines.push(
      italian
        ? `Se chiede modifiche dopo la conferma: ${plan.changeReply}`
        : `For changes after confirmation: ${plan.changeReply}`,
    );
  return { lines };
}

export async function freeSlots(
  access: Access,
  schedule: Schedule,
  starts = schedule.starts,
  calendarZone?: string,
) {
  const slots = starts
    .map((s) => slotInfo(schedule, s))
    .filter((s) => Date.parse(s.start) > Date.now());
  if (!slots.length) return [];
  const { calendar } = schedule;
  const { data } = await access({
    action: "list_calendar_events",
    input: { calendar, window: { from: slots[0]!.start, to: slots.at(-1)!.end } },
  });
  const page = CalendarResults.list_calendar_events.parse(data);
  if (
    page.truncated ||
    page.events.some(
      (e) =>
        e.calendar.source !== "connected" ||
        e.calendar.accountId !== calendar.accountId ||
        e.calendar.calendarId !== calendar.calendarId ||
        Date.parse(e.end) <= Date.parse(e.start),
    )
  )
    throw new Error("Incomplete availability");
  return slots.filter(
    (slot) =>
      !page.events.some((e) => {
        const zone = e.timeZone ?? calendarZone;
        if (e.allDay && zone) {
          const local = (instant: number) =>
            new Intl.DateTimeFormat("sv-SE", {
              timeZone: zone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit",
            }).format(instant);
          return (
            local(Date.parse(slot.start)) < e.end.slice(0, 10) &&
            local(Date.parse(slot.end) - 1) >= e.start.slice(0, 10)
          );
        }
        // A provider can omit the zone of an all-day event. Treat its entire possible UTC span as busy.
        const margin = e.allDay ? 14 * 3600000 : 0;
        return (
          Date.parse(e.start) - margin < Date.parse(slot.end) &&
          Date.parse(e.end) + margin > Date.parse(slot.start)
        );
      }),
  );
}

export async function createAppointment(
  access: Access,
  schedule: Schedule,
  slot: Slot,
  guard: () => boolean,
  title: string,
) {
  const { calendar, timeZone } = schedule;
  const { data, undo } = await access(
    {
      action: "create_calendar_event",
      input: {
        calendar,
        event: {
          title,
          timing: { start: slot.start, end: slot.end, allDay: false, timeZone },
        },
      },
    },
    guard,
  );
  const saved = CalendarResults.create_calendar_event.parse(data);
  return (
    saved.calendar.accountId === calendar.accountId &&
    saved.calendar.calendarId === calendar.calendarId &&
    saved.calendar.source === "connected" && { undo: () => undo?.(saved.id) }
  );
}

export async function callbackApproval(
  ctx: RunContext,
  args: PlaceCallInput,
  summary: FleetCardSummary,
) {
  const user = await ctx.deps.prisma.user.findUnique({
    where: { id: ctx.run.userId },
    select: { locale: true },
  });
  const italian = user?.locale?.split("-")[0] === "it";
  if (italian) {
    summary = {
      ...summary,
      title: `Chiamare ${args.name} al ${destinationLabel(args.to, args.to)}?`,
      lines: [
        `Obiettivo: ${args.goal}`,
        ...(args.language ? [`Lingua: ${args.language}`] : []),
        ...args.facts.map((f) => `Può dire ${f.label}: ${f.value}`),
        "Si presenta come assistente IA. La telefonata viene trascritta.",
        `Durata massima: ${ctx.deps.phoneCalls!.limits.maxCallMinutes} minuti.`,
        ...(summary.lines.length > 3 + args.facts.length + Number(!!args.language)
          ? ["Attiva un numero per le tue telefonate."]
          : []),
      ],
    };
  }
  args.callback!.italian = italian;
  const extra = await prepareCallback(ctx, args.callback!, args.name, italian);
  if ("error" in extra) return refusal("callback_invalid", extra.error);
  const lines = [...summary.lines, ...extra.lines];
  if (lines.join("\n").length > approvalDetailLength("place_call"))
    return refusal(
      "callback_invalid",
      "Shorten the callback so the entire plan fits on the approval card.",
    );
  return { args, summary: { ...summary, lines, onceOnly: true } };
}
