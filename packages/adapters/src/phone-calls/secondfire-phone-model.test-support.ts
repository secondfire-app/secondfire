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
