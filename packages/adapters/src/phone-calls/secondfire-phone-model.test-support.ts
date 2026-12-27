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
      emit: (event: import("@rakazo/adapter-kit").RealtimeVoiceEvent) => void;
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
