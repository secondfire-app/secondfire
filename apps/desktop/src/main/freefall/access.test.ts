import type { FreefallDesktopRequest } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { localFreefall, pairedFreefall } from "./access.js";

const request: FreefallDesktopRequest = {
  method: "screenFreefall",
  intent: "open",
  userId: "person",
  botId: "bot",
  botName: "Ada",
  spaceId: "space",
  deviceId: "first",
  runId: "run",
  company: "Officina Luna",
  site: "https://records.example.test",
};

describe("Freefall personal window admission", () => {
  it("keeps local and paired targets separate before loading Electron", async () => {
    const signal = new AbortController().signal;
    const local = { ...request, deviceId: "this-computer" };
    const handler = pairedFreefall("https://server.example.test", signal, () => local);
    await expect(localFreefall(request, signal)).resolves.toEqual({ status: "stopped" });
    await expect(handler(local, signal)).resolves.toEqual({ status: "stopped" });
  });

  it("rechecks the person, the device and both lifetimes before reading a window", async () => {
    const session = new AbortController();
    const call = new AbortController();
    let current: Pick<FreefallDesktopRequest, "userId" | "deviceId"> | undefined;
    const handler = pairedFreefall("https://server.example.test", session.signal, () => current);
    const stopped = (signal = call.signal) =>
      expect(handler(request, signal)).resolves.toEqual({ status: "stopped" });
    await stopped();
    current = { ...request, userId: "other" };
    await stopped();
    current = { ...request, deviceId: "second" };
    await stopped();
    current = request;
    call.abort();
    await stopped();
    session.abort();
    await stopped(new AbortController().signal);
  });
});
