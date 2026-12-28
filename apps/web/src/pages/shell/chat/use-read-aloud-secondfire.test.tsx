// @vitest-environment jsdom

import type { Bot, ThreadMessage, ThreadSnapshot } from "@secondfire/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { useReadAloud } from "./use-read-aloud";

const speakerMock = vi.hoisted(() => ({
  speak: vi.fn(async () => undefined),
  stop: vi.fn(),
  subscribe: (listener: (snapshot: { status: string }) => void) => {
    listener({ status: "idle" });
    return () => {};
  },
  isSpeaking: () => false,
}));
const speak = speakerMock.speak;

const NOT_READY = "Add a voice provider key and pick a voice in Voice settings.";
vi.mock("../../../lib/calls/tts", () => ({
  speaker: speakerMock,
  voiceNotReadyText: () => NOT_READY,
}));
const toastError = vi.hoisted(() => vi.fn());
const toastDismiss = vi.hoisted(() => vi.fn());
vi.mock("@secondfire/ui-web", () => ({ toast: { error: toastError, dismiss: toastDismiss } }));

const speaking: Bot = { id: "bot-b", autoSpeak: true } as unknown as Bot;

function message(id: string, text: string): ThreadMessage {
  return { id, role: "bot", blocks: [{ kind: "text", text }] } as unknown as ThreadMessage;
}

function snapshot(messages: ThreadMessage[]): ThreadSnapshot {
  return { botId: "bot-b", messages } as unknown as ThreadSnapshot;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let latest: ReturnType<typeof useReadAloud>;

type ReadProps = {
  snapshot: ThreadSnapshot;
  callBotId?: string;
  openVoiceSettings?: () => void;
  serverVoiceReady?: boolean;
  loadVoiceThread?: () => Promise<ThreadSnapshot>;
};

function renderRead(props: ReadProps) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  rerenderRead(props);
}

function rerenderRead({
  snapshot,
  callBotId,
  openVoiceSettings = () => {},
  serverVoiceReady,
  loadVoiceThread,
}: ReadProps) {
  act(() => {
    root?.render(
      <ReadHarness
        active={speaking}
        snapshot={snapshot}
        callBotId={callBotId}
        openVoiceSettings={openVoiceSettings}
        serverVoiceReady={serverVoiceReady}
        loadVoiceThread={loadVoiceThread}
      />,
    );
  });
}

function ReadHarness({
  active,
  snapshot,
  callBotId,
  openVoiceSettings,
  serverVoiceReady,
  loadVoiceThread,
}: ReadProps & { active: Bot; openVoiceSettings: () => void }) {
  latest = useReadAloud({
    active,
    snapshot,
    callBotId,
    activeBotId: { current: active.id },
    sentRunIds: { current: new Set() },
    pendingSendBotId: undefined,
    openVoiceSettings,
    serverVoiceReady,
    loadVoiceThread,
  });
  return null;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  { pilot: true, server: false, restricted: true, local: true, available: true },
  { pilot: true, server: false, restricted: true, local: false, available: false },
  { pilot: true, server: false, restricted: undefined, local: false, available: false },
  { pilot: true, server: false, restricted: false, local: false, available: true },
  {
    pilot: true,
    server: false,
    restricted: false,
    local: false,
    available: true,
    reclassified: true,
  },
  { pilot: true, server: true, restricted: false, local: false, available: false },
  { pilot: false, server: false, restricted: false, local: true, available: false },
])(
  "offers a browser voice only when allowed (%j)",
  async ({ pilot, server, restricted, local, available, reclassified }) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    if (pilot) vi.stubEnv("KOALA_PILOT", "1");
    const remote = { lang: "en-US", localService: false, default: true };
    const device = { lang: "en-GB", localService: true, default: false };
    const synthesis = Object.assign(new EventTarget(), {
      getVoices: () => (local ? [remote, device] : [remote]),
      speak: vi.fn(),
      cancel: vi.fn(),
    });
    vi.stubGlobal("speechSynthesis", synthesis);
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(readonly text: string) {}
      },
    );
    const reply = message("m1", "first reply");
    const thread = { ...snapshot([reply]), threadId: "thread", voiceLocalOnly: restricted };
    renderRead({
      snapshot: thread,
      serverVoiceReady: server,
      loadVoiceThread: async () => (reclassified ? { ...thread, voiceLocalOnly: true } : thread),
    });
    expect(latest.browserVoiceReady).toBe(available);
    if (available) {
      await act(async () => latest.speakMessage(reply));
      if (reclassified) {
        expect(synthesis.speak).not.toHaveBeenCalled();
        expect(speak).not.toHaveBeenCalled();
        expect(latest.speakingMessageId).toBeNull();
        expect(toastError).toHaveBeenCalledWith(
          "In questa chat serve una voce disponibile sul dispositivo.",
          expect.anything(),
        );
        return;
      }
      const voice = restricted ? device : remote;
      expect(synthesis.speak).toHaveBeenCalledWith(
        expect.objectContaining({ text: "first reply", voice, lang: voice.lang }),
      );
      expect(speak).not.toHaveBeenCalled();
      expect(latest.speakingMessageId).toBe(reply.id);
      act(() => latest.speakMessage(reply));
      expect(synthesis.cancel).toHaveBeenCalledOnce();
      expect(latest.speakingMessageId).toBeNull();
    } else if (server) {
      act(() => latest.speakMessage(reply));
      expect(speak).toHaveBeenCalledOnce();
      expect(synthesis.speak).not.toHaveBeenCalled();
    }
  },
);
