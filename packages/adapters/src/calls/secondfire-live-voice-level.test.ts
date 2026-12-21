import { deferred, flush } from "@rakazo/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { liveVoiceLevelGuard } from "./secondfire-live-voice-level.js";

afterEach(() => vi.unstubAllEnvs());

function setup(refusal: () => Promise<string | undefined>) {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  const listeners: Array<(payload: string) => void> = [];
  const realtime = {
    subscribe: vi.fn(async (_topic: string, listener: (payload: string) => void) => {
      listeners.push(listener);
      return async () => undefined;
    }),
  };
  const refused = vi.fn();
  const sent: string[] = [];
  const guard = liveVoiceLevelGuard({
    realtime,
    spaceId: "space",
    threadId: "thread",
    refusal,
    refused,
    signal: new AbortController().signal,
  });
  const send = guard((payload) => sent.push(payload));
  return { change: () => listeners[0]!(""), refused, send, sent };
}

it("holds audio while a chat change is rechecked and sends it once the call may go on", async () => {
  const answer = deferred<string | undefined>();
  const call = setup(() => answer.promise);
  call.send("a");
  call.change();
  call.send("b");
  expect(call.sent).toEqual(["a"]);
  answer.resolve(undefined);
  await vi.waitFor(() => expect(call.sent).toEqual(["a", "b"]));
  expect(call.refused).not.toHaveBeenCalled();
});

it("drops held audio and ends the call once the chat became Reserved", async () => {
  const answer = deferred<string | undefined>();
  const call = setup(() => answer.promise);
  call.change();
  call.send("secret");
  answer.resolve("Reserved chat");
  await vi.waitFor(() => expect(call.refused).toHaveBeenCalledWith("Reserved chat"));
  call.send("later");
  expect(call.sent).toEqual([]);
});

function watched(refusal: () => Promise<string | undefined>) {
  vi.stubEnv("SECONDFIRE_PILOT", "1");
  let watcher: (connected: boolean) => void = () => {};
  const realtime = {
    subscribe: vi.fn(async () => async () => undefined),
    watchConnection: (listener: (connected: boolean) => void) => {
      watcher = listener;
      listener(true);
      return () => {};
    },
  };
  const refused = vi.fn();
  const sent: string[] = [];
  const guard = liveVoiceLevelGuard({
    realtime,
    spaceId: "space",
    threadId: "thread",
    refusal,
    refused,
    signal: new AbortController().signal,
  });
  const send = guard((payload) => sent.push(payload));
  return { connection: (connected: boolean) => watcher(connected), refused, send, sent };
}

it("sends no audio while the server cannot hear level changes, and checks again first", async () => {
  let reserved = false;
  const call = watched(async () => (reserved ? "Reserved chat" : undefined));
  await flush();
  call.send("a");
  expect(call.sent).toEqual(["a"]);
  call.connection(false);
  call.send("unheard");
  reserved = true;
  call.connection(true);
  call.send("after");
  await vi.waitFor(() => expect(call.refused).toHaveBeenCalledWith("Reserved chat"));
  call.send("later");
  expect(call.sent).toEqual(["a"]);
});

it("resumes audio after the signal is back and the chat may still be heard", async () => {
  const call = watched(async () => undefined);
  call.connection(false);
  call.send("dropped");
  call.connection(true);
  call.send("held");
  await vi.waitFor(() => expect(call.sent).toEqual(["held"]));
  expect(call.refused).not.toHaveBeenCalled();
});
