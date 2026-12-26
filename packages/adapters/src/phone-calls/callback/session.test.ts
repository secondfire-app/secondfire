import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { preparePlaceCall } from "../../runs/tools/run-tools-phone-calls.js";
import { PHONE_CALL_INPUT } from "../phone-call.test-support.js";
import { canonicalPlaceCall } from "../phone-call-service.js";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess } from "./calendar.js";
import { CallbackPlan, callbackReport, initialFacts, PlanState, slotInfo } from "./plan.js";
import { CallbackSession } from "./session.js";
import type { Change } from "./store.js";
import { blockedCall, callbackStore } from "./store.js";

const calendar = { source: "connected" as const, accountId: "account", calendarId: "calendar" };
const start = "2030-01-03T09:00:00.000Z";
const schedule = {
  calendar,
  timeZone: "Europe/Rome",
  minutes: 30,
  starts: [start, "2030-01-04T09:00:00.000Z"],
};
const plan = { fields: [{ name: "Guests", type: "number" as const }], schedule };
const event = {
  calendar,
  id: "other",
  title: "Private meeting",
  start,
  end: "2030-01-03T09:30:00Z",
  allDay: false,
};
const quote = "Yes, 10:00";
const confirmation = { start, quote, affirmative: true };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function fixture() {
  const stop = new AbortController();
  const state = PlanState.parse(initialFacts({ facts: [], callback: plan }));
  const changes: Change[] = [];
  const save = async (change: Change) => {
    changes.push(change);
    return true;
  };
  const read = vi.fn(async () => ({ events: [] as (typeof event)[] }));
  const write = vi.fn(async () => ({ id: "saved", calendar }));
  const access: Access = async (op) => ({
    binding: "test",
    data: op.action === "create_calendar_event" ? await write() : await read(),
  });
  const session = new CallbackSession(state, access, save, stop.signal);
  const tool = (name: string, args = {}) => session.handle(name, args);
  async function ready(answer = quote) {
    await tool("available_times");
    const label = await tool("read_back", { start });
    session.played(label!);
    session.speaking();
    session.party(answer);
  }
  return { session, stop, read, write, ready, tool, changes, state, access, save };
}

it("returns only free slots and rechecks the exact interval before writing", async () => {
  const { read, tool, ready, write } = fixture();
  read.mockResolvedValueOnce({ events: [event] });
  const result = await tool("available_times");
  expect(JSON.parse(result!)).toEqual([slotInfo(schedule, schedule.starts[1]!)]);
  await ready();
  read.mockResolvedValueOnce({ events: [event] });
  expect(await tool("confirm_time", confirmation)).toBe("unavailable");
  expect(write).not.toHaveBeenCalled();
});
it("requires a played readback and an adjacent explicit reply repeating the time", async () => {
  const { session, tool, ready, write } = fixture();
  await tool("available_times");
  await tool("read_back", { start });
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("repeat_readback");
  await ready("Yes");
  expect(await tool("confirm_time", { ...confirmation, quote: "Yes" })).toBe("repeat_readback");
  await ready();
  vi.advanceTimersByTime(31000);
  expect(await tool("confirm_time", confirmation)).toBe("repeat_readback");
  await ready();
  session.speaking();
  session.party("Actually Friday");
  expect(await tool("confirm_time", confirmation)).toBe("repeat_readback");
  expect(write).not.toHaveBeenCalled();
});
it.each(["correction", "hangup"])("cancels the last read on %s", async (reason) => {
  const { session, stop, read, tool, ready, write } = fixture();
  await ready();
  read.mockImplementationOnce(async () => {
    if (reason === "hangup") stop.abort();
    else session.speaking();
    return { events: [] };
  });
  expect(await tool("confirm_time", confirmation)).toBe("stopped");
  expect(write).not.toHaveBeenCalled();
});
it("fails closed on an unavailable calendar and drops the stale offer", async () => {
  const { tool, read, ready, write } = fixture();
  await ready();
  read.mockRejectedValueOnce(new Error("timeout"));
  expect(await tool("available_times")).toBe("unavailable");
  expect(await tool("confirm_time", confirmation)).toBe("unavailable");
  expect(write).not.toHaveBeenCalled();
});
it("keeps the write uncertain after a lost response and across media handover", async () => {
  const { state, access, save, ready, tool, write, changes, stop } = fixture();
  await ready();
  write.mockRejectedValueOnce(new Error("lost reply"));
  expect(await tool("confirm_time", confirmation)).toBe("uncertain");
  expect(changes.map((c) => c.kind)).toEqual(["claim"]);
  expect(await tool("confirm_time", confirmation)).toBe("uncertain");
  const resumed = new CallbackSession(
    { ...state, booking: { start, status: "uncertain" } },
    access,
    save,
    stop.signal,
  );
  expect(await resumed.handle("confirm_time", confirmation)).toBe("uncertain");
  expect(write).toHaveBeenCalledTimes(1);
});
it("mutes a pending write and reports success only after durable confirmation", async () => {
  const { session, ready, tool, changes, write } = fixture();
  await ready();
  const pending = tool("confirm_time", confirmation);
  expect(session.silent).toBe(true);
  expect(await tool("confirm_time", confirmation)).toBe("stopped");
  expect(await pending).toBe("booked");
  expect(changes.map((c) => c.kind)).toEqual(["claim", "booked"]);
  expect(write).toHaveBeenCalledTimes(1);
  expect(session.silent).toBe(false);
});
it("disambiguates repeated clocks and rejects a nonexistent local time", () => {
  const repeated = {
    ...schedule,
    starts: ["2030-10-27T02:30:00+02:00", "2030-10-27T02:30:00+01:00"],
  };
  expect(CallbackPlan.safeParse({ ...plan, schedule: repeated }).success).toBe(true);
  const labels = repeated.starts.map((s) => slotInfo(repeated, s).label);
  expect(labels[0]).not.toEqual(labels[1]);
  expect(
    CallbackPlan.safeParse({
      ...plan,
      schedule: { ...schedule, starts: ["2030-03-31T02:30:00+01:00"] },
    }).success,
  ).toBe(false);
});
it("keeps missing answers null, validates approved fields and makes no implicit promise", async () => {
  const { tool, state, changes } = fixture();
  expect(callbackReport(state).callback?.answers[0]?.value).toBeNull();
  expect(await tool("save_answer", { field: "Guests", value: "two" })).toBe("invalid");
  expect(await tool("save_answer", { field: "Other", value: 2 })).toBe("invalid");
  await tool("save_answer", { field: "Guests", value: 2 });
  await tool("save_answer", { field: "Guests", value: null });
  expect(JSON.parse((await tool("request_person"))!)).toEqual({ recorded: true, promise: null });
  expect(await tool("available_times")).toBe("stopped");
  expect(changes.map((c) => c.kind)).toEqual(["answer", "answer", "human"]);
});

const owner = { id: "call", userId: "owner", spaceId: "space" };
function connector() {
  const account = {
    id: calendar.accountId,
    provider: "fake",
    connectorId: "test",
    providerRef: "original",
    displayName: "Example",
    status: "connected",
  };
  const invoke = vi.fn(async () => ({
    status: "ok",
    data: { calendars: [{ ...calendar, name: "Work", accountName: "Example", writable: true }] },
  }));
  const deps = {
    prisma: {
      space: { findFirst: async () => null },
      spacePolicy: { findUnique: async () => null },
      connection: { findMany: async () => [account] },
    },
    connectors: {
      managed: () => ({ calendarProvider: { supportsCalendar: () => true, calendar: invoke } }),
    },
  } as unknown as CalendarDeps;
  const context = { signal: new AbortController().signal, connectedConnections: [account] };
  return { deps, context, invoke, account };
}
it("defaults off and binds approval to the resolved calendar, owner, Space and account", async () => {
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "0");
  const args = { ...PHONE_CALL_INPUT, callback: plan };
  expect(canonicalPlaceCall(args)).toHaveProperty("error");
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
  const { deps, context, invoke, account } = connector();
  const prepared = await preparePlaceCall(
    {
      deps: {
        ...deps,
        phoneCalls: { needsLine: async () => false, limits: { maxCallMinutes: 5 } },
      },
      run: owner,
      bot: owner,
      source: { ownerStartedRun: true },
      thread: {},
      trust: { receivedOutsideMessage: async () => false },
      context,
    } as never,
    args,
  );
  if ("error" in prepared) throw new Error(prepared.error);
  expect(prepared.summary.onceOnly).toBe(true);
  expect(prepared.summary.lines.join(" ")).toContain("Example / Work");
  expect(prepared.summary.lines.join(" ")).toContain("Guests");
  for (const actor of [{ ...owner, userId: "other" }, { ...owner, spaceId: "other" }, owner]) {
    if (actor === owner) account.providerRef = "replacement";
    const access = calendarAccess(deps, actor, prepared.args.callback!, context.signal);
    await expect(
      access({
        action: "list_calendar_events",
        input: { calendar, window: { from: start, to: event.end } },
      }),
    ).rejects.toThrow();
  }
  expect(invoke).toHaveBeenCalledTimes(1);
});
it("persists an immediate opt-out across calls from the same owner", async () => {
  const { state, access, stop } = fixture();
  const keys = new Set<string>();
  const tx = {
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.join("").includes("phone_callback_blocks")
        ? keys.has(JSON.stringify(values))
          ? [{}]
          : []
        : [{}],
    $executeRaw: async (_: unknown, ...values: unknown[]) => keys.add(JSON.stringify(values)),
    phoneCall: {
      findUniqueOrThrow: async () => ({ ...owner, toNumber: PHONE_CALL_INPUT.to, facts: state }),
      update: async () => ({}),
    },
  };
  const save = callbackStore(
    { $transaction: (fn: (client: unknown) => unknown) => fn(tx) } as never,
    owner.id,
    {} as never,
  );
  const session = new CallbackSession(state, access, save, stop.signal);
  expect(await session.handle("stop_callbacks", {})).toBe("blocked");
  expect(await blockedCall(tx as never, owner.userId, PHONE_CALL_INPUT.to)).toHaveProperty("error");
  expect(await blockedCall(tx as never, "another", PHONE_CALL_INPUT.to)).toBeUndefined();
});

it("allows only an entire owner-written line as the human follow-up", async () => {
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
  const reply = "A person will contact you tomorrow.";
  const ctx = {
    deps: { phoneCalls: { needsLine: async () => false, limits: { maxCallMinutes: 5 } } },
    run: owner,
    bot: owner,
    source: { ownerStartedRun: true },
    thread: {},
    trust: {
      receivedOutsideMessage: async () => false,
      loadOwnerWords: async () => `Do not say ${reply}`,
    },
  };
  const args = { ...PHONE_CALL_INPUT, callback: { humanReply: reply, fields: [] } };
  expect(await preparePlaceCall(ctx as never, args)).toHaveProperty("error");
  ctx.trust.loadOwnerWords = async () => reply;
  const approved = await preparePlaceCall(ctx as never, args);
  if ("error" in approved) throw new Error(approved.error);
  const state = PlanState.parse(initialFacts(approved.args));
  const { access, save, stop } = fixture();
  const session = new CallbackSession(state, access, save, stop.signal);
  expect(JSON.parse((await session.handle("request_person", {}))!)).toEqual({
    recorded: true,
    promise: reply,
  });
});
