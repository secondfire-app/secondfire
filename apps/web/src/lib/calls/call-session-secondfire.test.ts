import { flush } from "@secondfire/core/test-async";
import { afterEach, expect, it, vi } from "vitest";
import { rpc } from "../query/rpc.js";
import { endCall, getSnapshot, startCall } from "./call-session";
import { dictation } from "./dictation.js";

vi.mock("@secondfire/core", async (load) => ({
  ...(await load<typeof import("@secondfire/core")>()),
  runThreadSubscription: vi.fn(),
}));
vi.mock("./call-pickup.js", () => ({ pickUp: async () => undefined }));
vi.mock("./tts.js", () => ({
  speaker: {
    subscribe: () => () => undefined,
    isSpeaking: () => false,
    stop: vi.fn(),
    unlock: vi.fn(),
    speak: async () => {
      throw new Error("Opening was refused");
    },
  },
}));
vi.mock("../query/rpc.js", () => {
  const client = { threads: { endCall: vi.fn(async () => ({})), get: vi.fn() } };
  return { selectedSpaceId: () => "space", rpc: client, createSpaceRpc: () => client };
});

afterEach(() => {
  endCall();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  { desktop: false, incoming: false, restricted: true, support: false },
  { desktop: false, incoming: true, restricted: undefined, support: false },
  { desktop: true, incoming: false, restricted: true, support: false },
  { desktop: true, incoming: true, restricted: undefined, support: true },
  { desktop: true, incoming: true, restricted: undefined, support: false, offline: true },
  { desktop: false, incoming: false, restricted: true, support: true },
])("restricts the call microphone before it can record (%j)", async (test) => {
  vi.stubEnv("KOALA_PILOT", "1");
  const remote = vi.fn();
  const local = vi.fn();
  const recorder = vi.fn();
  class Recognition {
    static available = async () =>
      test.support ? "available" : test.incoming ? "downloading" : "downloadable";
    processLocally = false;
    start() {
      (this.processLocally ? local : remote)();
    }
    abort() {}
  }
  const speech = {
    start: remote,
    startOnDevice: test.support ? local.mockResolvedValue(false) : undefined,
    onEvent: () => () => undefined,
    abort: vi.fn(),
  };
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal("window", {
    location: { href: "http://127.0.0.1:4173" },
    SpeechRecognition: Recognition,
    ...(test.desktop ? { rakazoDesktop: { speech } } : {}),
  });
  vi.stubGlobal("navigator", {
    language: "en-US",
    mediaDevices: { getUserMedia: recorder },
  });
  vi.mocked(rpc.threads.get).mockResolvedValue({
    threadId: "thread",
    voiceLocalOnly: test.restricted,
  } as Awaited<ReturnType<typeof rpc.threads.get>>);
  if (test.offline) vi.mocked(rpc.threads.get).mockRejectedValueOnce(new Error("Offline"));
  startCall({
    botId: "bot",
    botName: "Agent",
    threadId: "thread",
    autoLanguage: test.incoming,
    transcribe: !test.desktop,
    answered: test.incoming ? { callId: "call", opening: "Hello" } : undefined,
  });
  await flush();

  expect(rpc.threads.get).toHaveBeenCalledWith({ botId: "bot" }, expect.anything());
  expect(remote).not.toHaveBeenCalled();
  expect(recorder).not.toHaveBeenCalled();
  expect(local).toHaveBeenCalledTimes(test.support ? 1 : 0);
  if (!test.support || test.desktop) {
    expect(dictation.state.status).toBe("idle");
    expect(getSnapshot()?.caption).toContain("solo sul dispositivo");
    if (!test.desktop) {
      expect(getSnapshot()?.caption).toContain(
        test.incoming ? "download della lingua" : "Scarica la lingua",
      );
    }
    expect(getSnapshot()?.muted).toBe(true);
  }
});

it("falls back before opening live audio when the bot moved to another thread", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const socket = vi.fn();
  vi.stubGlobal("WebSocket", socket);
  vi.stubGlobal("navigator", { language: "en-US" });
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.stubGlobal("window", { location: { href: "http://127.0.0.1:4173" } });
  vi.mocked(rpc.threads.get).mockResolvedValue({
    threadId: "other",
    voiceLocalOnly: false,
  } as Awaited<ReturnType<typeof rpc.threads.get>>);
  startCall({ botId: "bot", botName: "Agent", threadId: "thread", realtime: true });
  await vi.dynamicImportSettled();
  await flush();
  expect(rpc.threads.get).toHaveBeenCalled();
  expect(socket).not.toHaveBeenCalled();
  expect(getSnapshot()?.muted).toBe(true);
});
