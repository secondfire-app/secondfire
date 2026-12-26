import { createHash } from "node:crypto";
import type { ConnectedCalendarOperation } from "@rakazo/adapter-kit";
import { CalendarResults } from "@rakazo/contracts";
import { withAbort } from "@rakazo/core";
import { runAsSystem } from "@rakazo/db";
import type { FleetCardSummary } from "../../approvals/approval-ask.js";
import { approvalDetailLength } from "../../approvals/approval-ask.js";
import { connectedContextFor } from "../../integrations/connection-context.js";
import type { RunContext } from "../../runs/assembly/run-context.js";
import type { ExecutorDeps } from "../../runs/executor/executor-deps.js";
import { refusal } from "../../runs/turn/tool-refusal.js";
import type { PlaceCallInput } from "../phone-call-service.js";
import type { Plan, Schedule, Slot } from "./plan.js";
import { slotInfo } from "./plan.js";

type Owner = { userId: string; spaceId: string; id: string };
export type CalendarDeps = Pick<ExecutorDeps, "connectors" | "prisma">;
export function calendarAccess(deps: CalendarDeps, owner: Owner, plan: Plan, stop: AbortSignal) {
  const { userId, spaceId, id } = owner;
  return async (operation: ConnectedCalendarOperation, guard = () => true) => {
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
    return { binding, data: result.data };
  };
}
export type Access = ReturnType<typeof calendarAccess>;

async function prepareCallback(
  ctx: RunContext,
  plan: Plan,
): Promise<{ error: string } | { lines: string[] }> {
  if (
    !ctx.source.ownerStartedRun ||
    ctx.run.userId !== ctx.bot.userId ||
    ctx.thread.groupId ||
    ctx.thread.externalConversationId ||
    (await ctx.trust.receivedOutsideMessage())
  )
    return { error: "Callbacks require the owner's private chat." };
  if (
    plan.humanReply &&
    !(await ctx.trust.loadOwnerWords()).split("\n").some((line) => line.trim() === plan.humanReply)
  )
    return { error: "Use the owner's exact standalone follow-up statement or omit it." };
  const lines = [
    "Requested callback. Record any request to stop future calls or speak to a person.",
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
      lines.push(
        `Check availability and book one ${schedule.minutes}-minute appointment after confirmation on ${match.accountName} / ${match.name}.`,
        ...schedule.starts.map((s) => slotInfo(schedule, s).label),
      );
    } catch {
      return unavailable;
    }
  }
  for (const field of plan.fields) lines.push(`Ask for ${field.name} (${field.type}, optional).`);
  if (plan.humanReply) lines.push(`If they request a person: ${plan.humanReply}`);
  return { lines };
}

export async function freeSlots(access: Access, schedule: Schedule, starts = schedule.starts) {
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
) {
  const { calendar, timeZone } = schedule;
  const { data } = await access(
    {
      action: "create_calendar_event",
      input: {
        calendar,
        event: {
          title: "Phone appointment",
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
    saved.calendar.source === "connected"
  );
}

export async function callbackApproval(
  ctx: RunContext,
  args: PlaceCallInput,
  summary: FleetCardSummary,
) {
  const extra = await prepareCallback(ctx, args.callback!);
  if ("error" in extra) return refusal("callback_invalid", extra.error);
  const lines = [...summary.lines, ...extra.lines];
  if (lines.join("\n").length > approvalDetailLength("place_call"))
    return refusal(
      "callback_invalid",
      "Shorten the callback so the entire plan fits on the approval card.",
    );
  return { args, summary: { ...summary, lines, onceOnly: true } };
}
