import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { preparePlaceCall } from "../../runs/tools/run-tools-phone-calls.js";
import { PHONE_CALL_INPUT } from "../phone-call.test-support.js";
import { canonicalPlaceCall } from "../phone-call-request.js";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess } from "./calendar.js";
import {
  CallbackPlan,
  callbackOutcome,
  callbackReport,
  initialFacts,
  PlanState,
  slotInfo,
} from "./plan.js";
import type { Review } from "./review.js";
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
const quote = "Sì, perfetto";
const confirmation = { start, quote, decision: "accept" };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2030-01-01T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function fixture(times = schedule.starts, failReview = false) {
  const stop = new AbortController();
  const state = PlanState.parse(
    initialFacts({ facts: [], callback: { ...plan, schedule: { ...schedule, starts: times } } }),
  );
  const changes: Change[] = [];
  const save = async (change: Change) => {
    if (failReview && change.kind === "check_booking") return false;
    changes.push(change);
    return true;
  };
  const read = vi.fn(async () => ({ events: [] as (typeof event)[] }));
  const write = vi.fn(async () => ({ id: "saved", calendar }));
  const undo = vi.fn(async (_id: string) => true);
  const access: Access = async (op) => ({
    undo,
    binding: "test",
    data: op.action === "create_calendar_event" ? await write() : await read(),
  });
  const notify = vi.fn();
  const judge = vi.fn(
    async (input: Review): Promise<string> =>
      input.answer === "Giovedì mattina va bene"
        ? "period"
        : input.answer?.startsWith("Alle ")
          ? "clock"
          : "accept",
  );
  const session = new CallbackSession(state, access, save, stop.signal, notify, judge);
  let turn = "";
  const tool = (name: string, args = {}) => session.handle(name, { turn, ...args });
  async function ask(selected = start, language = "it", sameZone = true) {
    const value = await tool("read_back", { start: selected, language, sameZone });
    const result = JSON.parse(value!);
    turn = result.turn;
    return result.question as string;
  }
  async function ready(answer = quote) {
    await tool("available_times");
    session.played(await ask());
    session.speaking();
    session.party(answer);
  }
  return {
    undo,
    session,
    stop,
    read,
    write,
    ready,
    tool,
    changes,
    state,
    access,
    save,
    ask,
    notify,
    judge,
  };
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
// The simulated voice supplies the semantic decision. The server verifies its evidence and scope.
it.each([
  ["Sì", "accept", "booked"],
  ["Sì, perfetto", "accept", "booked"],
  ["Va bene", "accept", "booked"],
  ["Certo, grazie", "accept", "booked"],
  ["Confermo", "accept", "booked"],
  ["D'accordo", "accept", "booked"],
  ["Alle dieci", "clock", "booked"],
  ["Giovedì mattina va bene", "period", "booked"],
  ["No", "decline", "declined"],
  ["Preferisco di no", "decline", "declined"],
  ["Non fissiamo nulla", "decline", "declined"],
  ["No, ho cambiato idea", "decline", "declined"],
  ["Sì, ma devo chiedere", "unclear", "retry"],
  ["Credo di sì", "unclear", "retry"],
  ["Forse", "unclear", "retry"],
  ["Aspetti un attimo", "unclear", "retry"],
  ["Non ne sono sicuro", "unclear", "retry"],
  ["Come dice?", "unclear", "retry"],
  ["Anzi, venerdì", "change", "new_choice"],
  ["Meglio alle undici", "change", "new_choice"],
  ["Sì, sono io", "unrelated", "new_choice"],
  ["Le passo mia sorella", "speaker_changed", "new_choice"],
  ["Yes, perfect", "accept", "booked"],
  ["That works", "accept", "booked"],
  ["No thanks", "decline", "declined"],
  ["I think so", "unclear", "retry"],
  ["Yes, but not then", "unclear", "retry"],
  ["Make it Friday", "change", "new_choice"],
])(
  "binds the simulated reading of %s to the immediately preceding question",
  async (answer, decision, result) => {
    const { ready, tool, write } = fixture();
    await ready(answer);
    const response = await tool("confirm_time", { start, quote: answer, decision });
    if (result === "retry") expect(JSON.parse(response!).question).toContain("Conferma");
    else expect(response).toBe(result);
    expect(write).toHaveBeenCalledTimes(result === "booked" ? 1 : 0);
  },
);
it.each([
  ["2030-01-03T14:30:00.000Z", "Alle tre e mezza"],
  ["2030-01-03T14:00:00.000Z", "Alle quindici"],
])("accepts a unique natural clock for %s", async (selected, answer) => {
  const { tool, session, ask } = fixture([selected]);
  await tool("available_times");
  session.played(await ask(selected));
  session.speaking();
  session.party(answer);
  expect(await tool("confirm_time", { start: selected, quote: answer, decision: "clock" })).toBe(
    "booked",
  );
});
it("requires a completed matching question, a fresh turn and the actual quote", async () => {
  const { tool, session, ask, write, judge } = fixture();
  await tool("available_times");
  const question = await ask();
  expect(question).toBe("Giovedì 3 gennaio alle dieci, va bene?");
  session.speaking();
  session.played(question);
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("new_choice");
  session.played(await ask());
  session.played("Can you hear me?");
  session.speaking();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("new_choice");
  session.played(await ask());
  session.speaking();
  session.party(quote);
  expect(await tool("confirm_time", { ...confirmation, turn: "old" })).toBe("stale");
  session.played(await ask());
  session.speaking();
  session.party("No");
  judge.mockResolvedValueOnce("unclear");
  expect(JSON.parse((await tool("confirm_time", confirmation))!).question).toContain("Conferma");
  expect(write).not.toHaveBeenCalled();
});
it("offers one rephrasing for noise or doubt, then closes booking even after a refresh", async () => {
  const { session, ready, tool, write } = fixture();
  await ready("...");
  const again = JSON.parse((await tool("confirm_time", { ...confirmation, quote: "..." }))!);
  session.played(again.question);
  session.speaking();
  session.party("Forse");
  expect(
    await tool("confirm_time", { turn: again.turn, start, quote: "Forse", decision: "unclear" }),
  ).toBe("not_booked");
  expect(await tool("available_times")).toBe("not_booked");
  expect(write).not.toHaveBeenCalled();
});
it("expires silence, rejects a late yes and announces no booking on the second silence", async () => {
  const { session, ask, notify, tool, write } = fixture();
  await tool("available_times");
  session.played(await ask());
  await vi.advanceTimersByTimeAsync(16000);
  expect(notify).toHaveBeenCalledOnce();
  const retry = JSON.parse(notify.mock.calls[0]![0]);
  session.played(retry.question);
  await vi.advanceTimersByTimeAsync(16000);
  session.speaking();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("not_booked");
  expect(notify).toHaveBeenLastCalledWith(
    expect.stringContaining("Non ho prenotato l’appuntamento."),
  );
  expect(write).not.toHaveBeenCalled();
});
it("requires a fresh readback after a correction and rejects a vague period with two readings", async () => {
  const later = "2030-01-03T10:00:00.000Z";
  const { session, ready, ask, tool, write } = fixture([start, later]);
  await ready();
  session.speaking();
  session.party("Anzi, alle undici");
  expect(await tool("confirm_time", { ...confirmation, decision: "change" })).toBe("new_choice");
  session.played(await ask(later));
  session.speaking();
  session.party("Giovedì mattina va bene");
  const again = JSON.parse(
    (await tool("confirm_time", {
      start: later,
      quote: "Giovedì mattina va bene",
      decision: "period",
    }))!,
  );
  expect(write).not.toHaveBeenCalled();
  session.played(again.question);
  session.speaking();
  session.party("Va bene");
  expect(
    await tool("confirm_time", {
      start: later,
      turn: again.turn,
      quote: "Va bene",
      decision: "accept",
    }),
  ).toBe("booked");
});
it("speaks the zone when uncertain and distinguishes both sides of the clock change", async () => {
  const { tool, ask } = fixture();
  await tool("available_times");
  expect(await ask(start, "en", false)).toContain("Central European");
  const times = ["2030-10-27T00:30:00.000Z", "2030-10-27T01:30:00.000Z"];
  const fold = fixture(times);
  await fold.tool("available_times");
  expect(await fold.ask(times[0])).not.toEqual(await fold.ask(times[1]));
});
it.each(["correction", "hangup"])("cancels the last read on %s", async (reason) => {
  const { session, stop, read, tool, ready, write, judge } = fixture();
  judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("withdraw");
  await ready();
  read.mockImplementationOnce(async () => {
    if (reason === "hangup") stop.abort();
    else {
      session.speaking();
      session.party("Anzi no");
    }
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
  expect(changes.map((c) => c.kind)).toEqual(["claim", "check_booking"]);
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
      user: { findUnique: async () => ({ locale: "it" }) },
      spaceSettingOverride: { findUnique: async () => null },
      userVoicePreference: {
        findFirst: async () => ({
          credential: { provider: "google" },
          realtimeModel: "gemini-live-1",
        }),
      },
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
  const args = {
    ...PHONE_CALL_INPUT,
    callback: { ...plan, noiseReply: "Scriviamo in chat.", changeReply: "Verifico con lo studio." },
  };
  expect(canonicalPlaceCall(args)).toHaveProperty("error");
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
  const { deps, context, invoke, account } = connector();
  const prepared = await preparePlaceCall(
    {
      deps: {
        ...deps,
        phoneCalls: {
          checkBlocked: async () => undefined,
          needsLine: async () => false,
          limits: { maxCallMinutes: 5 },
        },
      },
      run: owner,
      bot: owner,
      source: { ownerStartedRun: true },
      thread: {},
      trust: {
        receivedOutsideMessage: async () => false,
        loadOwnerWords: async () => "Scriviamo in chat.\nVerifico con lo studio.",
      },
      context,
    } as never,
    args,
  );
  if ("error" in prepared) throw new Error(prepared.error);
  expect(prepared.args.callback?.title).toBe("Appuntamento con Corner Bistro");
  expect(prepared.summary.lines).toContain(prepared.args.callback?.title);
  expect(prepared.summary.onceOnly).toBe(true);
  expect(prepared.summary.lines.join(" ")).toContain("Example / Work");
  expect(prepared.summary.lines.join(" ")).toContain("Guests");
  expect(prepared.summary.lines.join(" ")).toContain(args.callback.noiseReply);
  expect(prepared.summary.lines.join(" ")).toContain(args.callback.changeReply);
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
it("persists an immediate opt-out across calls in the same Space", async () => {
  const { state, access, stop } = fixture();
  const keys = new Set<string>();
  const tx = {
    space: { findUnique: async () => ({ organizationId: "org", name: "Studio" }) },
    user: { findUnique: async () => null },
    auditEvent: { createMany: vi.fn(async () => ({ count: 1 })) },
    $contentEncryption: () => ({
      ring: {
        current: async () => ({ id: "key", spaceId: owner.spaceId, key: Buffer.alloc(32, 42) }),
        all: async () => [{ key: Buffer.alloc(32, 42) }],
      },
    }),
    $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.join("").includes("phone_callback_blocks")
        ? keys.has(JSON.stringify(values))
          ? [{}]
          : []
        : [{}],
    $executeRaw: async (_: unknown, ...values: unknown[]) =>
      keys.add(JSON.stringify(values.slice(0, 2))),
    phoneCall: {
      findUniqueOrThrow: async () => ({
        ...owner,
        user: { locale: "it" },
        toNumber: PHONE_CALL_INPUT.to,
        facts: state,
      }),
      update: async () => ({}),
    },
  };
  const save = callbackStore(
    { ...tx, $transaction: (fn: (client: unknown) => unknown) => fn(tx) } as never,
    owner.id,
    {} as never,
  );
  const session = new CallbackSession(state, access, save, stop.signal);
  expect(await session.handle("stop_callbacks", {})).toBe("blocked");
  expect(tx.auditEvent.createMany).toHaveBeenCalledWith({
    data: [
      expect.objectContaining({
        action: "phone.blocked",
        actorId: owner.userId,
        metadata: { origin: "caller" },
      }),
    ],
  });
  expect(await blockedCall(tx as never, owner.spaceId, PHONE_CALL_INPUT.to)).toHaveProperty(
    "error",
  );
  expect(await blockedCall(tx as never, "another", PHONE_CALL_INPUT.to)).toBeUndefined();
});

it("allows only an entire owner-written line as the human follow-up", async () => {
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
  const reply = "A person will contact you tomorrow.";
  const ctx = {
    deps: {
      ...connector().deps,
      phoneCalls: {
        checkBlocked: async () => undefined,
        needsLine: async () => false,
        limits: { maxCallMinutes: 5 },
      },
    },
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
  for (const key of ["noiseReply", "changeReply"]) {
    expect(
      await preparePlaceCall(ctx as never, {
        ...PHONE_CALL_INPUT,
        callback: { fields: [], [key]: reply },
      }),
    ).toHaveProperty("error");
  }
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

it("rejects speech with a delayed start event and a yes after a new audio question", async () => {
  const { session, ask, tool, write } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking();
  session.party(quote, Date.now() - 1);
  expect(await tool("confirm_time", confirmation)).toBe("new_choice");
  session.played(await ask());
  session.agentAudio();
  session.caption();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("new_choice");
  expect(write).not.toHaveBeenCalled();
  session.played(await ask());
  session.caption();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).toBe("booked");
});

it.each([
  "Perfetto! Giovedì tre gennaio alle 10:00, va bene?",
  "Giovedì 3 gennaio alle 10, va bene?",
  "Giovedì 3 gennaio: alle dieci, va bene?",
])("checks equivalent spoken dates and clocks in %s", async (line) => {
  const { session, tool, ask } = fixture();
  await tool("available_times");
  await ask();
  session.played("Un attimo, controllo l’agenda");
  session.played(line);
  session.speaking();
  session.party("Sì.");
  expect(await tool("confirm_time", { start, decision: "accept" })).toBe("booked");
});
it("never authorizes a different clock", async () => {
  const { session, tool, ask, write } = fixture();
  await tool("available_times");
  session.played((await ask()).replace("dieci", "undici"));
  session.speaking();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).not.toBe("booked");
  expect(write).not.toHaveBeenCalled();
});
it("waits for the matching transcript and joins short fragments", async () => {
  const { session, tool, ask, judge } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking("first");
  const pending = tool("confirm_time", { start, decision: "accept" });
  session.party("Sì", Date.now(), "first");
  session.speaking("next");
  session.party("va bene", Date.now(), "next");
  await vi.advanceTimersByTimeAsync(500);
  expect(await pending).toBe("booked");
  expect(judge.mock.calls[0]?.[0].answer).toBe("Sì va bene");
});
it("uses the start of the reply, allowing a padded timestamp but rejecting actual overlap", async () => {
  const { session, tool, ask } = fixture();
  await tool("available_times");
  session.played(await ask());
  await vi.advanceTimersByTimeAsync(150);
  session.speaking("a");
  session.party("D’accordo", Date.now() - 300, "a");
  expect(
    await (async () => {
      const promise = tool("confirm_time", { start, decision: "accept" });
      await vi.advanceTimersByTimeAsync(400);
      return promise;
    })(),
  ).toBe("booked");
});
it("keeps a response started at thirteen seconds while the tool catches up", async () => {
  const { session, tool, ask } = fixture();
  await tool("available_times");
  session.played(await ask());
  await vi.advanceTimersByTimeAsync(13000);
  session.speaking();
  await vi.advanceTimersByTimeAsync(2200);
  session.party("Sì perfetto");
  expect(await tool("confirm_time", { start, decision: "accept" })).toBe("booked");
});
it.each([
  "No, assolutamente no",
  "Anzi no",
  "Sì, ma devo chiedere",
  "Credo di sì",
  "Sì, sono io",
  "Anzi, venerdì",
  "Le passo mia sorella",
])("denies a false positive on %s", async (answer) => {
  const { ready, judge, tool, write } = fixture();
  await ready(answer);
  judge.mockResolvedValueOnce("unclear");
  expect(
    JSON.parse((await tool("confirm_time", { ...confirmation, quote: answer }))!).question,
  ).toContain("Conferma");
  expect(write).not.toHaveBeenCalled();
});
it("times out the independent check and stops on a second missing transcript", async () => {
  const { ready, judge, tool, session } = fixture();
  await ready();
  judge.mockImplementationOnce(() => new Promise(() => {}));
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(1100);
  const retry = JSON.parse((await pending)!);
  session.played(retry.question);
  session.speaking("new");
  const next = tool("confirm_time", { ...confirmation, turn: retry.turn });
  await vi.advanceTimersByTimeAsync(1500);
  expect(await next).toBe("not_booked");
});
it("detects caller audio during playback before a late caption arrives", async () => {
  const { session, ask, tool, write } = fixture();
  await tool("available_times");
  const line = await ask();
  for (let n = 0; n < 10; n++) session.input(Buffer.alloc(160, 1).toString("base64"));
  session.played(line);
  session.caption();
  session.party(quote);
  expect(await tool("confirm_time", confirmation)).not.toBe("booked");
  expect(write).not.toHaveBeenCalled();
});
it("checks an unsupported success claim against the stored result", async () => {
  const { session, judge, notify } = fixture();
  judge.mockResolvedValueOnce("wrong");
  await session.audit("Perfetto, è prenotato per giovedì alle dieci!");
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("I have not booked"));
});
it("keeps Thursday open next to all-day events in the known zone", async () => {
  const { tool, read } = fixture();
  read.mockResolvedValueOnce({
    events: [
      {
        ...event,
        allDay: true,
        start: "2030-01-02",
        end: "2030-01-03",
        timeZone: "Europe/Rome",
      } as typeof event,
    ],
  });
  expect(JSON.parse((await tool("available_times"))!)[0].start).toBe(start);
});
it.each(["block", "Block."])(
  "checks the final transcript even after the caller hangs up (%s)",
  async (verdict) => {
    const { session, stop, judge, changes } = fixture();
    stop.abort();
    session.party("Non chiamatemi più");
    judge.mockResolvedValueOnce(verdict);
    expect(await session.finish()).toBe(true);
    expect(changes).toContainEqual({ kind: "stop" });
  },
);
it("adds only the simulated independent review time", async () => {
  const { ready, judge, tool } = fixture();
  await ready();
  judge.mockImplementationOnce(
    () => new Promise((resolve) => setTimeout(() => resolve("accept"), 420)),
  );
  const before = Date.now();
  const result = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(420);
  expect(await result).toBe("booked");
  expect(Date.now() - before).toBe(420);
});
it("recognizes a quarter hour without relying on a quoted reply", async () => {
  const selected = "2030-01-03T09:15:00.000Z";
  const { tool, session, ask } = fixture([selected]);
  await tool("available_times");
  session.played((await ask(selected)).replace("10:15", "dieci e un quarto"));
  session.speaking();
  session.party("Sì perfetto");
  expect(await tool("confirm_time", { start: selected, decision: "accept" })).toBe("booked");
});
it("compensates a verified withdrawal during creation only for that saved event", async () => {
  const { session, tool, ready, judge, write, undo, changes } = fixture();
  await ready();
  write.mockImplementationOnce(async () => {
    session.speaking();
    session.party("Anzi no");
    return { id: "new", calendar };
  });
  judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("withdraw");
  expect(await tool("confirm_time", confirmation)).toBe("not_booked");
  expect(undo).toHaveBeenCalledWith("new");
  expect(changes.map((c) => c.kind)).toEqual(["claim", "withdrawn"]);
});

it("does not commit the first yes while a second fragment is still being transcribed", async () => {
  const { session, tool, ask, write } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking("first");
  session.party("Sì", Date.now(), "first");
  const pending = tool("confirm_time", { start, decision: "accept" });
  await vi.advanceTimersByTimeAsync(200);
  session.speaking("second");
  await vi.advanceTimersByTimeAsync(1300);
  expect(await pending).not.toBe("booked");
  expect(write).not.toHaveBeenCalled();
});
it("checks a late partial caption when hangup prevents the final transcript", async () => {
  const { session, judge, stop } = fixture();
  session.caption("Non chiamatemi più");
  stop.abort();
  judge.mockResolvedValueOnce("block");
  expect(await session.finish()).toBe(true);
  expect(judge.mock.calls[0]?.[0].answer).toBe("Non chiamatemi più");
});
it("corrects a divergent outcome even if the reviewer is unavailable", async () => {
  const { session, judge, notify } = fixture();
  judge.mockResolvedValue("");
  session.response("uncertain");
  await session.audit("Your appointment is booked.");
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("needs checking"));
});

it.each(["unchecked", "Clear", "clear.", "", "unclear", "possible", "slow"])(
  "does not suppress a normal conversation on %s",
  async (result) => {
    const { session, judge, changes } = fixture();
    session.party("Buongiorno, sì, il tavolo per due alle sette va bene. Arrivederci.");
    judge.mockImplementationOnce(async () => {
      if (result === "slow") await new Promise((r) => setTimeout(r, 2200));
      return result;
    });
    const end = session.finish();
    await vi.advanceTimersByTimeAsync(2001);
    expect(await end).toBe(false);
    expect(changes).toEqual(
      result === "unchecked" || result.toLowerCase().startsWith("clear")
        ? []
        : [{ kind: "unchecked" }],
    );
  },
);
it("defers final review during a handover and includes earlier caller words at the end", async () => {
  const { session, judge } = fixture();
  session.party("Buongiorno");
  await session.finish(false);
  expect(judge).not.toHaveBeenCalled();
  await session.finish(true, ["Prima"]);
  expect(judge.mock.calls[0]?.[0].answer).toBe("Prima\nBuongiorno");
});
it("limits ordinary calls to the stop action", () => {
  const { state, access, stop } = fixture();
  const ordinary = new CallbackSession(
    { ...state, plan: { fields: [] } },
    access,
    async () => true,
    stop.signal,
  );
  expect(ordinary.tools.map((t) => t.name)).toEqual(["stop_callbacks"]);
});
it("refuses a block before preparing an approval or pricing a line", async () => {
  const needsLine = vi.fn();
  const result = await preparePlaceCall(
    {
      deps: {
        ...connector().deps,
        phoneCalls: {
          checkBlocked: async () => ({ error: "Blocked" }),
          needsLine,
          limits: { maxCallMinutes: 5 },
        },
      },
      run: owner,
    } as never,
    { ...PHONE_CALL_INPUT },
  );
  expect(result).toHaveProperty("error");
  expect(needsLine).not.toHaveBeenCalled();
});

it.each([
  ["Sì", "accept", "booked"],
  ["Sì sì, va benissimo", "accept", "booked"],
  ["Perfetto, a giovedì", "accept", "booked"],
  ["Ok", "accept", "booked"],
  ["Certo", "accept", "booked"],
  ["Volentieri, grazie", "accept", "booked"],
  ["Per me va bene", "accept", "booked"],
  ["Mi va bene alle dieci", "clock", "booked"],
  ["Giovedì mattina è perfetto", "period", "booked"],
  ["Ci sarò", "accept", "booked"],
  ["Non c'è problema", "accept", "booked"],
  ["Come no", "accept", "booked"],
  ["No", "decline", "declined"],
  ["No grazie, lasci stare", "decline", "declined"],
  ["Non mi interessa più", "decline", "declined"],
  ["Meglio di no", "decline", "declined"],
  ["Va bene, allora niente", "decline", "declined"],
  ["Mah, dovrei guardare", "unclear", "retry"],
  ["Sì, credo", "unclear", "retry"],
  ["Boh", "unclear", "retry"],
  ["Sì, se riesco a liberarmi", "unclear", "retry"],
  ["Dipende da mio marito", "unclear", "retry"],
  ["Mmh", "unclear", "retry"],
  ["Può ripetere?", "unclear", "retry"],
  ["Sì, anzi no, facciamo venerdì", "change", "new_choice"],
  ["Sì, ma alle undici", "change", "new_choice"],
  ["Va bene, però il quattro", "change", "new_choice"],
  ["No, scusi, di pomeriggio", "change", "new_choice"],
  ["Sì certo, come no, alle dieci di mattina, figuriamoci", "decline", "declined"],
  ["Ma sì, tanto non ho niente da fare io, eh", "unclear", "retry"],
  ["Bravo, complimenti, proprio quando lavoro", "decline", "declined"],
  ["Sì, sono la signora Bianchi", "unrelated", "new_choice"],
  ["Sì, la sento bene", "unrelated", "new_choice"],
  ["Sì, arrivo! Scusi, parlavo con mio figlio", "unrelated", "new_choice"],
  ["Pronto, sono il marito, dica a me", "speaker_changed", "new_choice"],
  ["Le passo mia moglie", "speaker_changed", "new_choice"],
  ["Sì sì, digli di sì", "speaker_changed", "new_choice"],
])("keeps the decision for %s after a delayed tool", async (text, decision, result) => {
  const { ready, judge, write, tool } = fixture();
  await ready(text);
  await vi.advanceTimersByTimeAsync(1800);
  judge.mockResolvedValueOnce(
    decision === "accept" ? "Clock." : result === "booked" ? "Accept." : "unclear",
  );
  const actual = await tool("confirm_time", { start, decision });
  if (result === "retry") expect(JSON.parse(actual!).question).toContain("Conferma");
  else expect(actual).toBe(result);
  expect(write).toHaveBeenCalledTimes(result === "booked" ? 1 : 0);
  if (result !== "booked") {
    const other = fixture();
    await other.ready(text);
    other.judge.mockResolvedValueOnce("unclear");
    await other.tool("confirm_time", confirmation);
    expect(other.write).not.toHaveBeenCalled();
  }
});
it.each([
  [15, "dieci e quindici"],
  [15, "10 e 15"],
  [15, "10.15"],
  [30, "dieci e trenta"],
  [30, "dieci e mezzo"],
  [30, "10 e mezza"],
  [45, "dieci e quarantacinque"],
  [45, "undici meno un quarto"],
  [20, "dieci e venti"],
  [20, "10 e 20"],
  [0, "tre del pomeriggio"],
  [0, "dieci del mattino"],
] as const)("extracts the exact minute %i in %s", async (minutes, clock) => {
  const hour = clock === "tre del pomeriggio" ? "14" : "09";
  const time = `2030-01-03T${hour}:${String(minutes).padStart(2, "0")}:00.000Z`;
  const { session, tool, ask } = fixture([time]);
  await tool("available_times");
  await ask(time);
  session.played(`Allora, giovedì tre gennaio alle ${clock}, va bene?`);
  session.speaking();
  session.party("Sì");
  expect(await tool("confirm_time", { start: time, decision: "accept" })).toBe("booked");
});
it("joins two starts before either transcript, in speech order", async () => {
  const { session, tool, ask, judge } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking("first");
  session.speaking("next");
  session.party("va bene", Date.now(), "next");
  session.party("Sì", Date.now(), "first");
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(500);
  expect(await pending).toBe("booked");
  expect(judge.mock.calls[0]?.[0].answer).toBe("Sì va bene");
});
it("overlaps the fragment wait, consent and calendar read and finishes in 1020 ms without a waiting line", async () => {
  const { session, tool, ask, read, write, judge, notify } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking("a");
  session.party("Sì", Date.now(), "a");
  judge.mockImplementationOnce(() => new Promise((r) => setTimeout(() => r("accept"), 420)));
  read.mockImplementationOnce(() => new Promise((r) => setTimeout(() => r({ events: [] }), 400)));
  write.mockImplementationOnce(
    () => new Promise((r) => setTimeout(() => r({ id: "saved", calendar }), 600)),
  );
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(419);
  expect(write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(280);
  expect(write).toHaveBeenCalledOnce();
  expect(notify).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(notify).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(320);
  expect(await pending).toBe("booked");
  expect(notify).not.toHaveBeenCalled();
});
it.each(["read", "write", "judge"])("keeps harmless speech and noise during %s", async (phase) => {
  for (const words of ["", "Grazie"]) {
    const { ready, session, tool, read, write, judge } = fixture();
    await ready();
    function sound() {
      session.input(Buffer.alloc(160, 1).toString("base64"));
      if (words) {
        session.speaking();
        session.party(words);
      }
    }
    judge
      .mockImplementationOnce(async () => {
        if (phase === "judge") sound();
        return "accept";
      })
      .mockResolvedValueOnce("ok");
    read.mockImplementationOnce(async () => {
      if (phase === "read") sound();
      return { events: [] };
    });
    write.mockImplementationOnce(async () => {
      if (phase === "write") sound();
      return { id: "new", calendar };
    });
    const pending = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(200);
    expect(await pending).toBe("booked");
  }
});
it("does not correct a punctuation variant of the outcome", async () => {
  const { session, ready, notify } = fixture();
  await ready();
  session.response("booked");
  await session.audit("Perfetto, l'appuntamento è prenotato");
  expect(notify).not.toHaveBeenCalled();
});
it("waits for a late courteous caption without speaking over it", async () => {
  const { session, tool, ready, notify, judge, write } = fixture();
  await ready();
  write.mockImplementationOnce(async () => {
    session.speaking("thanks");
    setTimeout(() => session.party("Grazie", Date.now(), "thanks"), 710);
    return { id: "new", calendar };
  });
  judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("ok");
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(800);
  expect(await pending).toBe("booked");
  expect(notify).not.toHaveBeenCalled();
});
it("restarts both checks when a second fragment has a partial caption", async () => {
  const { session, tool, ask, judge, read, write } = fixture();
  await tool("available_times");
  session.played(await ask());
  session.speaking("first");
  session.party("Sì", Date.now(), "first");
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(100);
  session.speaking("next");
  session.caption("va");
  session.party("va bene", Date.now(), "next");
  await vi.advanceTimersByTimeAsync(650);
  expect(await pending).toBe("booked");
  expect(judge).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(3);
  expect(write).toHaveBeenCalledOnce();
});
it("ignores an expired tool after the one retry without consuming the retry", async () => {
  const { ready, tool, session, notify, changes } = fixture();
  await ready();
  await vi.advanceTimersByTimeAsync(3010);
  const retry = JSON.parse(notify.mock.calls[0]![0]);
  expect(await tool("confirm_time", confirmation)).toBe("stale");
  session.played(retry.question);
  session.speaking();
  session.party("Sì");
  expect(await tool("confirm_time", { ...confirmation, turn: retry.turn })).toBe("booked");
  expect(changes.filter((c) => c.kind === "doubt")).toHaveLength(1);
});
it("keeps a late waiting line separate from the pending booking result", async () => {
  const { session, ready, notify, tool, write } = fixture();
  await ready();
  write.mockImplementationOnce(
    () => new Promise((r) => setTimeout(() => r({ id: "saved", calendar }), 1400)),
  );
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(1199);
  expect(notify).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(notify).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(200);
  session.response((await pending)!);
  await session.audit("Un attimo, verifico l’orario.");
  expect(notify).toHaveBeenCalledOnce();
  await session.audit("Non ho prenotato l’appuntamento.");
  expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("L’appuntamento è prenotato."));
});
it("repeats an ambiguous readback instead of accepting either offered hour", async () => {
  const { session, tool, ask, write } = fixture();
  await tool("available_times");
  await ask();
  session.played("Giovedì tre gennaio alle dieci o alle undici, va bene?");
  session.speaking();
  session.party("Sì");
  expect(JSON.parse((await tool("confirm_time", confirmation))!).question).toContain("Conferma");
  expect(write).not.toHaveBeenCalled();
});
it("cannot interrupt the new question with an expired tool", async () => {
  const { ready, session, notify } = fixture();
  await ready();
  await vi.advanceTimersByTimeAsync(3001);
  const retry = JSON.parse(notify.mock.calls[0]![0]);
  const clear = vi.fn();
  await session.handle("confirm_time", { ...confirmation, turn: "old" }, clear);
  expect(clear).not.toHaveBeenCalled();
  session.played(retry.question);
  session.speaking();
  session.party("Sì");
  await session.handle("confirm_time", { ...confirmation, turn: retry.turn }, clear);
  expect(clear).toHaveBeenCalledOnce();
});
it("invalidates consent when the owner changes the subject during the read", async () => {
  const { ready, tool, session, read, write } = fixture();
  await ready();
  read.mockImplementationOnce(async () => {
    await Promise.resolve();
    session.reset();
    return { events: [] };
  });
  expect(await tool("confirm_time", confirmation)).toBe("stopped");
  expect(write).not.toHaveBeenCalled();
});

it.each(["OpenAI", "xAI", "Google"])("never commits a late withdrawal on %s", async (provider) => {
  for (const phase of ["before", "during"])
    for (const delay of [300, 700, 900, 1500, 3000]) {
      const { ready, judge, write, tool, session, undo } = fixture();
      await ready();
      function startSpeech() {
        if (provider === "Google")
          for (let i = 0; i < 16; i++) session.input(Buffer.alloc(160, 1).toString("base64"));
        else session.speaking("withdrawal");
        setTimeout(
          () =>
            session.party(
              "Anzi no, guardi, mi sono ricordata che giovedì non posso",
              Date.now(),
              provider === "Google" ? undefined : "withdrawal",
            ),
          delay,
        );
      }
      judge
        .mockImplementationOnce(async () => {
          if (phase === "before") startSpeech();
          return "accept";
        })
        .mockResolvedValueOnce("withdraw");
      write.mockImplementationOnce(async () => {
        if (phase === "during") startSpeech();
        return { id: "new", calendar };
      });
      const pending = tool("confirm_time", confirmation);
      await vi.advanceTimersByTimeAsync(4000);
      expect(await pending, [phase, delay].join(" ")).not.toBe("booked");
      if (phase === "before") expect(write).not.toHaveBeenCalled();
      else expect(undo).toHaveBeenCalledOnce();
    }
});
it.each(["accept", "decline", "unclear"])(
  "asks only once about the written event after missing speech, then handles %s",
  async (decision) => {
    const { ready, judge, write, tool, session, undo, notify } = fixture();
    await ready();
    write.mockImplementationOnce(async () => {
      session.speaking("missing");
      return { id: "new", calendar };
    });
    const pending = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(4000);
    const retry = JSON.parse((await pending)!);
    expect(retry.question).toContain("Conferma");
    expect(notify).not.toHaveBeenCalled();
    session.played(retry.question);
    session.speaking();
    session.party(decision === "accept" ? "Sì" : decision === "decline" ? "No" : "Forse");
    judge.mockResolvedValueOnce(decision === "decline" ? "Withdraw." : decision);
    const result = await tool("confirm_time", { start, turn: retry.turn, decision });
    expect(result).toBe(
      decision === "accept" ? "booked" : decision === "decline" ? "not_booked" : "uncertain",
    );
    expect(undo).toHaveBeenCalledTimes(decision === "decline" ? 1 : 0);
    expect(write).toHaveBeenCalledOnce();
  },
);
it("tolerates a greeting and farewell around a correct outcome", async () => {
  const { session, ready, notify } = fixture();
  await ready();
  session.response("booked");
  await session.audit("Bene, l’appuntamento è prenotato. Arrivederci!");
  session.response("booked");
  await session.audit("Un attimo, verifico l’orario. L’appuntamento è prenotato.");
  expect(notify).not.toHaveBeenCalled();
});
it("waits for the rest of a loud utterance when a write ends on its first frame", async () => {
  const { ready, write, session, tool, judge, undo } = fixture();
  await ready();
  judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("withdraw");
  write.mockImplementationOnce(async () => {
    const frame = () => session.input(Buffer.alloc(160, 1).toString("base64"));
    frame();
    for (let i = 1; i < 17; i++) setTimeout(frame, 20 * i);
    setTimeout(() => session.party("Anzi no"), 3000);
    return { id: "new", calendar };
  });
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await pending).toBe("not_booked");
  expect(undo).toHaveBeenCalledOnce();
});

it("accepts a second yes after unclear speech before the claim", async () => {
  const { session, ready, judge, write, tool } = fixture();
  await ready();
  judge
    .mockImplementationOnce(async () => {
      queueMicrotask(() => session.party("Un momento, eh"));
      return "accept";
    })
    .mockResolvedValueOnce("unclear");
  const retry = JSON.parse((await tool("confirm_time", confirmation))!);
  expect(write).not.toHaveBeenCalled();
  session.played(retry.question);
  session.speaking();
  session.party("Sì, confermo");
  expect(await tool("confirm_time", { ...confirmation, turn: retry.turn })).toBe("booked");
  expect(write).toHaveBeenCalledOnce();
});
it("ends two noisy readbacks with human follow-up", async () => {
  const { session, tool, ask, notify, changes, write } = fixture();
  await tool("available_times");
  let line = await ask();
  for (let i = 0; i < 2; i++) {
    session.agentAudio();
    for (let n = 0; n < 10; n++) session.input(Buffer.alloc(160, 1).toString("base64"));
    session.played(line);
    await vi.advanceTimersByTimeAsync(1);
    const reply = JSON.parse(notify.mock.calls[i]![0]);
    if (!i) line = reply.question;
    else expect(reply.outcome).toBe("Non ho prenotato l'appuntamento. Segnalo la sua richiesta.");
  }
  expect(changes.filter((x) => x.kind === "doubt")).toHaveLength(2);
  expect(changes).toContainEqual({ kind: "human" });
  expect(write).not.toHaveBeenCalled();
});
it("flags a withdrawal over success without undoing a booked event", async () => {
  const { session, ready, tool, judge, notify, undo, state, changes } = fixture();
  await ready();
  session.response((await tool("confirm_time", confirmation))!);
  judge.mockResolvedValueOnce("Withdraw.");
  session.speaking();
  session.party("No, aspetti, devo disdire");
  await vi.advanceTimersByTimeAsync(1);
  expect(changes).toContainEqual({ kind: "change_requested" });
  expect(callbackOutcome(state)).toContain("still booked");
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("Segnalo la sua richiesta."));
  expect(await tool("confirm_time", { ...confirmation, decision: "decline" })).not.toBe("booked");
  expect(undo).not.toHaveBeenCalled();
});
it("times out even a misread question after creation", async () => {
  const { session, ready, tool, notify, write } = fixture();
  await ready();
  write.mockImplementationOnce(async () => {
    session.speaking();
    return { id: "new", calendar };
  });
  const pending = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(4000);
  const retry = JSON.parse((await pending)!);
  session.played(retry.question.replace("dieci", "undici"));
  await vi.advanceTimersByTimeAsync(15001);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("da verificare"));
});
// Synthetic syllables with independent gaps, measured in 20 ms frames.
const levels = [
  [7, 4],
  [6, 6],
  [8, 3],
].map(([on, gap]) =>
  Array.from({ length: 75 }, (_, i) => (i % (on! + gap!) < on! ? 220 + 40 * Math.sin(i) : 0)),
);
it.each([-3, -10, -16])("detects syllables separated by pauses at %i dB", async (db) => {
  for (const onset of [0, 330, 480])
    for (const trace of levels) {
      const { session, ready, tool, judge, write, undo } = fixture();
      await ready();
      judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("withdraw");
      write.mockImplementationOnce(async () => {
        const frames = trace.map((level) => {
          const rms = level * 32.767 * 10 ** (db / 20);
          return Buffer.from(
            Array.from({ length: 160 }, (_, i) => {
              const sample =
                Math.min(32635, Math.abs(Math.sin((i * Math.PI) / 16)) * rms * Math.SQRT2) + 132;
              const exponent = Math.floor(Math.log2(sample)) - 7;
              return 255 - 16 * exponent - ((sample >> (exponent + 3)) & 15);
            }),
          ).toString("base64");
        });
        for (const [i, payload] of frames.entries())
          setTimeout(() => session.input(payload), onset + 20 * i);
        setTimeout(() => session.party("Anzi no"), onset + frames.length * 20 + 500);
        await new Promise((resolve) => setTimeout(resolve, 600));
        return { id: "saved", calendar };
      });
      const pending = tool("confirm_time", confirmation);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toBe("not_booked");
      expect(undo).toHaveBeenCalledOnce();
    }
});
it("counts a noisy interruption even when clearing playback discards the mark", async () => {
  const { session, tool, ask, notify } = fixture();
  await tool("available_times");
  await ask();
  for (let n = 0; n < 10; n++) session.input(Buffer.alloc(160, 1).toString("base64"));
  session.speaking();
  await vi.advanceTimersByTimeAsync(1);
  expect(notify).toHaveBeenCalledWith(expect.stringContaining("Conferma"));
});
it("flags a decline on the booked turn even before a late caption arrives", async () => {
  const { session, tool, ready, undo, changes } = fixture();
  await ready();
  session.response((await tool("confirm_time", confirmation))!);
  session.speaking();
  expect(await tool("confirm_time", { ...confirmation, turn: "old", decision: "decline" })).toBe(
    "stale",
  );
  expect(await tool("confirm_time", { ...confirmation, decision: "decline" })).toBe(
    "change_requested",
  );
  expect(changes).toContainEqual({ kind: "change_requested" });
  expect(undo).not.toHaveBeenCalled();
});

function frame(code: number) {
  return Buffer.alloc(160, code).toString("base64");
}
it.each([75, 84, 93])(
  "ignores continuous background through a clear yes at level %i",
  async (code) => {
    const { session, tool, ask, judge, write } = fixture();
    const noise = () => session.input(frame(code));
    for (let n = 0; n < 100; n++) {
      noise();
      await vi.advanceTimersByTimeAsync(20);
    }
    await tool("available_times");
    const question = await ask();
    for (let n = 0; n < 80; n++) {
      noise();
      await vi.advanceTimersByTimeAsync(20);
    }
    session.played(question);
    session.speaking();
    session.party("Sì, va bene");
    judge.mockImplementationOnce(async () => {
      for (let n = 0; n < 18; n++) {
        noise();
        await new Promise((r) => setTimeout(r, 20));
      }
      return "accept";
    });
    const result = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toBe("booked");
    expect(write).toHaveBeenCalledOnce();
  },
);
it.each([50, 100, 150])(
  "does not count the same yes twice when it starts %i ms early",
  async (early) => {
    const { session, tool, ask, changes } = fixture();
    await tool("available_times");
    const line = await ask();
    const began = Date.now();
    for (let n = 0; n < early; n += 20) {
      session.input(frame(5));
      await vi.advanceTimersByTimeAsync(20);
    }
    session.played(line);
    await vi.advanceTimersByTimeAsync(1);
    session.input(frame(5));
    session.speaking("one");
    session.party("Sì", began, "one");
    const result = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe("booked");
    expect(changes.filter((c) => c.kind === "doubt")).toHaveLength(0);
  },
);
it.each([
  [1, 1],
  [15, 82],
])("ignores a click or breath during readback (%i frames)", async (n, code) => {
  const { session, tool, ask } = fixture();
  await tool("available_times");
  const line = await ask();
  for (let i = 0; i < n; i++) session.input(frame(code));
  session.played(line);
  session.speaking();
  session.party("Sì");
  expect(await tool("confirm_time", confirmation)).toBe("booked");
});
it("keeps the minimum above faint line artifacts during a write", async () => {
  const { session, tool, ready, write } = fixture();
  await ready();
  write.mockImplementationOnce(async () => {
    for (let i = 0; i < 15; i++) {
      session.input(frame(127));
      session.input(frame(115));
    }
    return { id: "new", calendar };
  });
  const result = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toBe("booked");
});
it("combines two short syllables across a half-second pause", async () => {
  const { session, tool, ready, write, judge, undo } = fixture();
  await ready();
  judge.mockResolvedValueOnce("accept").mockResolvedValueOnce("withdraw");
  write.mockImplementationOnce(async () => {
    for (const t of [0, 500])
      for (let i = 0; i < 5; i++) setTimeout(() => session.input(frame(3)), t + i * 20);
    setTimeout(() => session.party("Anzi no"), 1500);
    await new Promise((r) => setTimeout(r, 650));
    return { id: "new", calendar };
  });
  const result = tool("confirm_time", confirmation);
  await vi.advanceTimersByTimeAsync(5000);
  expect(await result).toBe("not_booked");
  expect(undo).toHaveBeenCalledOnce();
});
it("checks pending speech once at handover and flags a missing verdict", async () => {
  const { session, tool, ready, judge, changes, state } = fixture();
  await ready();
  await tool("confirm_time", confirmation);
  judge.mockImplementation(async () => new Promise(() => {}));
  for (let i = 0; i < 6; i++) session.party(`Aspetti ${i}`);
  const closing = session.finish(false);
  await vi.advanceTimersByTimeAsync(2100);
  expect(judge.mock.calls.filter(([q]) => q.kind === "withdrawal")).toHaveLength(1);
  expect(changes).toContainEqual({ kind: "check_booking" });
  expect(callbackOutcome(state)).toContain("Review");
  await closing;
});
it("uses the owner line only for the approved situation", async () => {
  const { session, state, ready, tool } = fixture();
  await ready();
  await tool("confirm_time", confirmation);
  state.plan.changeReply = "Lo segnalo allo studio.";
  state.plan.noiseReply = "Proviamo via chat.";
  expect(JSON.parse(session.response("change_requested")).outcome).toContain(
    state.plan.changeReply,
  );
  expect(JSON.parse(session.response("call_back")).outcome).toContain(state.plan.noiseReply);
});
it("does not charge the same continuous interruption to the next question", async () => {
  const { session, tool, ask, notify, changes } = fixture();
  await tool("available_times");
  const question = await ask();
  for (let i = 0; i < 10; i++) session.input(frame(2));
  session.played(question);
  await vi.advanceTimersByTimeAsync(1);
  for (let i = 0; i < 10; i++) session.input(frame(2));
  session.speaking("late-start");
  session.party("Sì", Date.now(), "late-start");
  await vi.advanceTimersByTimeAsync(1);
  expect(changes.filter((x) => x.kind === "doubt")).toHaveLength(1);
  expect(notify).toHaveBeenCalledOnce();
});
it("waits for the pending change before the session hands over", async () => {
  const { session, tool, ready, judge, changes } = fixture();
  await ready();
  await tool("confirm_time", confirmation);
  judge.mockImplementationOnce(async () => {
    await new Promise((r) => setTimeout(r, 500));
    return "withdraw";
  });
  session.party("Devo disdire");
  let released = false;
  const end = session.finish(false).then(() => {
    released = true;
  });
  await vi.advanceTimersByTimeAsync(300);
  expect(released).toBe(false);
  await vi.advanceTimersByTimeAsync(250);
  await end;
  expect(changes).toContainEqual({ kind: "change_requested" });
});
it.each([true, false])(
  "ends the third interrupted question once with speech event %s",
  async (hasStart) => {
    const { session, tool, ask, notify, changes, write, state } = fixture();
    await tool("available_times");
    for (let i = 0; i < 3; i++) {
      await ask();
      session.agentAudio();
      if (hasStart) {
        session.speaking();
        session.caption("Sì");
      }
      session.party("Sì, va bene");
      await vi.advanceTimersByTimeAsync(1);
      if (i < 2) expect(notify).not.toHaveBeenCalled();
    }
    expect(changes).toContainEqual({ kind: "human" });
    expect(callbackOutcome({ ...state, human: true })).toContain("Follow-up requested");
    expect(notify).toHaveBeenCalledOnce();
    expect(JSON.parse(notify.mock.calls[0]![0]).outcome).toBe(
      "Non ho prenotato l'appuntamento. Segnalo la sua richiesta.",
    );
    expect(await tool("read_back", { start })).toBe("stopped");
    expect(write).not.toHaveBeenCalled();
  },
);
it.each(["withdraw", "unclear", "timeout"])(
  "reviews a delayed withdrawal before the next question finishes: %s",
  async (verdict) => {
    const { session, tool, ready, write, judge, changes, undo, notify, state } = fixture();
    await ready();
    write.mockImplementationOnce(async () => {
      session.speaking("long");
      return { id: "new", calendar };
    });
    const pending = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(3300);
    const retry = JSON.parse((await pending)!);
    judge.mockImplementationOnce(async () =>
      verdict === "timeout" ? new Promise<string>(() => {}) : verdict,
    );
    session.party("Aspetti, quel giorno sono fuori città", Date.now() - 3500, "long");
    await vi.advanceTimersByTimeAsync(2100);
    expect(judge).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: "withdrawal",
        answer: expect.stringContaining("fuori città"),
      }),
      expect.anything(),
    );
    if (verdict === "withdraw") {
      expect(undo).toHaveBeenCalledWith("new");
      expect(changes.at(-1)?.kind).toBe("withdrawn");
      expect(JSON.parse(notify.mock.calls.at(-1)![0]).result).toBe("not_booked");
    } else {
      expect(undo).not.toHaveBeenCalled();
      expect(changes.at(-1)?.kind).toBe("check_booking");
      expect(callbackOutcome(state)).toContain("Review the transcript");
      expect(JSON.parse(notify.mock.calls.at(-1)![0]).outcome).toBe(
        "La prenotazione è da verificare. Segnalo la sua richiesta.",
      );
    }
    session.played(retry.question);
    expect(await tool("confirm_time", { ...confirmation, turn: retry.turn })).not.toBe("booked");
    expect(write).toHaveBeenCalledOnce();
  },
);

it("does not claim to have reported a failed write if the report cannot be saved", async () => {
  const { session, ready, tool, write } = fixture(schedule.starts, true);
  await ready();
  write.mockRejectedValueOnce(new Error("lost"));
  const outcome = JSON.parse(session.response((await tool("confirm_time", confirmation))!));
  expect(outcome.outcome).toBe("La prenotazione è da verificare.");
});
it("shares the three-question limit between short and sustained interruptions", async () => {
  const { session, tool, ask, notify, changes } = fixture();
  await tool("available_times");
  for (let i = 0; i < 2; i++) {
    await ask();
    session.agentAudio();
    session.speaking();
    session.party("Sì");
  }
  const last = await ask();
  session.agentAudio();
  for (let i = 0; i < 10; i++) session.input(frame(2));
  session.played(last);
  await vi.advanceTimersByTimeAsync(1);
  expect(changes).toContainEqual({ kind: "human" });
  expect(JSON.parse(notify.mock.calls.at(-1)![0]).result).toBe("call_back");
});

it.each(["split", "other", "old"])(
  "checks the origin of delayed reconfirmation text: %s",
  async (mode) => {
    const { session, tool, ready, write, judge, undo } = fixture();
    await ready();
    write.mockImplementationOnce(async () => {
      session.speaking("long");
      return { id: "new", calendar };
    });
    const pending = tool("confirm_time", confirmation);
    await vi.advanceTimersByTimeAsync(3300);
    const retry = JSON.parse((await pending)!);
    session.played(retry.question);
    session.speaking("first");
    if (mode === "split") {
      session.speaking("second");
      session.party("Sì", Date.now(), "first");
      session.party("va bene", Date.now(), "second");
      const result = tool("confirm_time", { ...confirmation, turn: retry.turn });
      await vi.advanceTimersByTimeAsync(1200);
      expect(await result).toBe("booked");
      expect(judge).toHaveBeenLastCalledWith(
        expect.objectContaining({ answer: "Sì va bene" }),
        expect.anything(),
      );
      return;
    }
    judge.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return "withdraw";
    });
    session.party(
      "No, annulli",
      Date.now() - (mode === "old" ? 500 : 0),
      mode === "other" ? "long" : "first",
    );
    const closed = session.finish(false).then(() => undo.mock.calls.length);
    await vi.advanceTimersByTimeAsync(300);
    expect(await closed).toBe(1);
  },
);

it("reads a number sent as text only for an engine that sends every answer so", async () => {
  const { tool, session, changes } = fixture();
  const asText = { field: "Guests", value: "12" };
  expect(await tool("save_answer", asText)).toBe("invalid");
  expect(await tool("save_answer", session.typed({ field: "Guests", value: "twelve" }))).toBe(
    "invalid",
  );
  expect(await tool("save_answer", session.typed(asText))).toBe("recorded");
  expect(changes).toEqual([{ kind: "answer", index: 0, value: 12 }]);
});
