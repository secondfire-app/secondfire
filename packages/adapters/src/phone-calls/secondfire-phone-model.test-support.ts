import { expect, vi } from "vitest";
import type { phoneCallFixture } from "./phone-call.test-support.js";
import type { PlaceCallRun } from "./phone-call-service.js";
import { PhoneModelError } from "./secondfire-phone-model.js";

export async function checkPhoneModelOutcome(
  connect: (beforeOpen: () => Promise<void>) => Promise<{
    run: PlaceCallRun;
    callId: string;
    start: () => void;
    socket: { closedWith?: number };
    bridge: { drain: () => Promise<void> };
  }>,
  card: ReturnType<typeof phoneCallFixture>["card"],
) {
  const reason = "The selected model can only be used in the app.";
  const { run, callId, start, socket, bridge } = await connect(async () => {
    throw new PhoneModelError(reason);
  });
  start();
  await vi.waitFor(() => expect(socket.closedWith).toBe(1000));
  await bridge.drain();
  expect((await card(run, callId))?.outcome).toBe(reason);
}

export async function checkLastWords(
  connect: () => Promise<{
    run: PlaceCallRun;
    callId: string;
    externalId: string;
    calls: import("./phone-call-service.js").PhoneCallService;
    started: () => Promise<{
      finishInput?: () => Promise<void>;
      emit: (event: import("@secondfire/adapter-kit").RealtimeVoiceEvent) => void;
    }>;
    socket: { receive: (event: unknown) => void };
    bridge: { drain: () => Promise<void> };
  }>,
  db: ReturnType<typeof phoneCallFixture>,
) {
  const { run, callId, calls, started, externalId, socket, bridge } = await connect();
  const session = await started();
  session.finishInput = async () => {
    session.emit({ type: "transcript", speaker: "party", text: "Non chiamatemi più" });
    session.emit({ type: "tool_call", callId: "last", name: "stop_callbacks", arguments: "{}" });
  };
  await calls.observe({ externalId, status: "completed" });
  socket.receive({ event: "stop" });
  await bridge.drain();
  expect(await db.place(calls, run)).toEqual({ error: "This number is blocked in this Space." });
  expect((await db.card(run, callId))?.outcome).toContain("blocked");
}

export async function checkReviewEnd(
  connect: (
    setup?: () => Promise<void>,
    review?: () => Promise<string>,
  ) => ReturnType<Parameters<typeof checkLastWords>[0]>,
  db: ReturnType<typeof phoneCallFixture>,
  handover: boolean,
) {
  const review = vi.fn(async () => "");
  const { run, callId, calls, started, externalId, socket, bridge } = await connect(
    undefined,
    review,
  );
  await db.fixture(() =>
    db.prisma.user.update({ where: { id: run.userId }, data: { locale: "it" } }),
  );
  const session = await started();
  session.emit({
    type: "transcript",
    speaker: "party",
    text: "Buongiorno, sì, il tavolo per due alle sette va bene. Arrivederci.",
  });
  if (!handover) {
    await calls.observe({ externalId, status: "completed" });
    socket.receive({ event: "stop" });
  }
  await bridge.drain();
  if (handover) {
    expect(review).not.toHaveBeenCalled();
    await calls.observe({ externalId, status: "completed" });
    expect((await db.card(run, callId))?.outcome).toContain("Rileggi la trascrizione");
    return;
  }
  expect(review).toHaveBeenCalledOnce();
  expect((await db.card(run, callId))?.outcome).toContain(
    "Non ho potuto controllare se ha chiesto di non essere richiamato. Rileggi la trascrizione.",
  );
  expect(
    await calls.checkBlocked(
      run.spaceId,
      (await import("./phone-call.test-support.js")).PHONE_CALL_INPUT.to,
    ),
  ).toEqual({ error: expect.stringContaining("has not been checked yet") });
}

export async function checkBookingHandover(
  connect: Parameters<typeof checkReviewEnd>[0],
  db: ReturnType<typeof phoneCallFixture>,
) {
  vi.stubEnv("SECONDFIRE_PHONE_CALLBACKS", "1");
  try {
    const review = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1150));
      return "withdraw";
    });
    const { run, callId, calls, started, bridge } = await connect(undefined, review);
    await db.fixture(() =>
      db.prisma.phoneCall.update({
        where: { id: callId },
        data: {
          facts: {
            facts: [],
            plan: { fields: [] },
            answers: [],
            human: false,
            optedOut: false,
            booking: { start: "2090-05-01T10:00:00Z", status: "booked" },
          },
        },
      }),
    );
    const session = await started();
    session.emit({ type: "transcript", speaker: "party", text: "Devo disdire" });
    await bridge.drain();
    expect(review).toHaveBeenCalledOnce();
    expect(await calls.readForBot(run, callId)).toMatchObject({
      callback: { booking: { status: "booked", changeRequested: true } },
    });
  } finally {
    vi.unstubAllEnvs();
  }
}
