import { flush } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../query/rpc.js";
import { endCall, getSnapshot, startCall } from "./call-session";
import { dictation } from "./dictation.js";
import { startLiveVoiceSession } from "./live-voice-client.js";
import { claimVoiceMicrophone } from "./meeting-microphone.js";
import { TinyAsrSpeechRecognition } from "./tinyasr-speech.js";

vi.mock("@secondfire/core", async (load) => ({
  ...(await load<typeof import("@secondfire/core")>()),
  runThreadSubscription: vi.fn(),
}));
vi.mock("./call-pickup.js", () => ({ pickUp: async () => undefined }));
vi.mock("./live-voice-client.js", () => ({
  startLiveVoiceSession: vi.fn(() => ({ close: vi.fn(), setMuted: vi.fn() })),
}));
vi.mock("./meeting-microphone.js", () => ({ claimVoiceMicrophone: vi.fn() }));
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

beforeEach(() => {
  vi.stubEnv("KOALA_PILOT", "1");
});

afterEach(() => {
  endCall();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function stubCallWindow(desktop: boolean, bridge: object, options: object) {
  vi.stubGlobal("window", {
    location: { href: "http://127.0.0.1:4173" },
    ...(desktop ? { rakazoDesktop: bridge } : {}),
    ...options,
  });
}

it.each([
  { desktop: false, incoming: false, restricted: true, support: false },
  { desktop: false, incoming: true, restricted: undefined, support: false },
  { desktop: true, incoming: false, restricted: true, support: false },
  { desktop: true, incoming: true, restricted: undefined, support: true },
  { desktop: true, incoming: true, restricted: undefined, support: false, offline: true },
  { desktop: false, incoming: false, restricted: true, support: true },
])("restricts the call microphone before it can record (%j)", async (test) => {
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
  stubCallWindow(test.desktop, { speech }, { SpeechRecognition: Recognition });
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

it.each([
  { desktop: false, incoming: false, level: "reserved" },
  { desktop: true, incoming: false, level: "unknown" },
  { desktop: false, incoming: true, level: "unavailable" },
  { desktop: true, incoming: true, level: "moved" },
  { desktop: false, incoming: true, level: "ordinary" },
  { desktop: true, incoming: false, level: "ordinary", accept: true },
])(
  "asks about live audio only for an ordinary chat (%j)",
  async ({ desktop, incoming, level, accept }) => {
    const confirm = vi.fn(() => accept === true);
    const settle = vi.fn();
    const socket = vi.fn();
    const recorder = vi.fn();
    const listen = vi
      .spyOn(TinyAsrSpeechRecognition.prototype, "start")
      .mockImplementation(() => {});
    vi.stubGlobal("localStorage", { getItem: () => "tinyasr" });
    stubCallWindow(desktop, { platform: "darwin" }, { confirm });
    vi.stubGlobal("navigator", { language: "en-US", mediaDevices: { getUserMedia: recorder } });
    vi.stubGlobal("Worker", class {});
    vi.stubGlobal("DecompressionStream", class {});
    vi.stubGlobal("WebSocket", socket);
    vi.mocked(rpc.threads.get).mockResolvedValue({
      threadId: level === "moved" ? "other" : "thread",
      voiceLocalOnly: level === "unknown" ? undefined : level === "reserved",
    } as Awaited<ReturnType<typeof rpc.threads.get>>);
    if (level === "unavailable")
      vi.mocked(rpc.threads.get).mockRejectedValueOnce(new Error("Chat level unavailable"));

    startCall({
      botId: "bot",
      botName: "Agent",
      threadId: "thread",
      realtime: true,
      realtimeOnly: true,
      transcribe: true,
      answered: incoming ? { callId: "call", opening: "", settle } : undefined,
    });
    await vi.dynamicImportSettled();
    await flush();

    expect(rpc.threads.get).toHaveBeenCalled();
    expect(socket).not.toHaveBeenCalled();
    expect(recorder).not.toHaveBeenCalled();
    if (level === "ordinary") {
      expect(confirm).toHaveBeenCalledOnce();
      expect(confirm.mock.invocationCallOrder[0]).toBeGreaterThan(
        vi.mocked(rpc.threads.get).mock.invocationCallOrder[0]!,
      );
      expect(listen).not.toHaveBeenCalled();
      if (accept) expect(startLiveVoiceSession).toHaveBeenCalledOnce();
      else {
        expect(claimVoiceMicrophone).not.toHaveBeenCalled();
        expect(settle).toHaveBeenCalledExactlyOnceWith(false);
        expect(getSnapshot()).toBeNull();
        expect(startLiveVoiceSession).not.toHaveBeenCalled();
      }
    } else {
      expect(confirm).not.toHaveBeenCalled();
      expect(startLiveVoiceSession).not.toHaveBeenCalled();
      expect(listen).toHaveBeenCalledOnce();
      expect(getSnapshot()?.phase).toBe("listening");
      if (incoming) expect(settle).toHaveBeenCalledExactlyOnceWith(true);
    }
    expect(rpc.threads.endCall).not.toHaveBeenCalled();
  },
);
