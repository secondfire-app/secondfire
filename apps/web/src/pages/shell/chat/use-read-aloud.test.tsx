// @vitest-environment jsdom

import type { Bot, ThreadMessage, ThreadSnapshot } from "@rakazo/contracts";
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
vi.mock("@rakazo/ui-web", () => ({ toast: { error: toastError, dismiss: toastDismiss } }));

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

it("does not auto-speak a reply while a call with another bot is active", () => {
  const first = snapshot([message("m1", "first reply")]);
  renderRead({ snapshot: first });
  rerenderRead({
    snapshot: snapshot([message("m1", "first reply"), message("m2", "second reply")]),
    callBotId: "bot-a",
  });
  expect(speak).not.toHaveBeenCalled();
  // The reply that arrived during the call stays marked spoken, not queued.
  rerenderRead({
    snapshot: snapshot([message("m1", "first reply"), message("m2", "second reply")]),
  });
  expect(speak).not.toHaveBeenCalled();
});

it("auto-speaks a new reply when no call is active", () => {
  renderRead({ snapshot: snapshot([message("m1", "first reply")]) });
  rerenderRead({
    snapshot: snapshot([message("m1", "first reply"), message("m2", "second reply")]),
  });
  expect(speak).toHaveBeenCalledWith("second reply", { botId: "bot-b", messageId: "m2" });
});

it("does not start a manual read while a call is active", () => {
  renderRead({ snapshot: snapshot([message("m1", "first reply")]), callBotId: "bot-a" });
  act(() => latest.speakMessage(message("m2", "spoken words")));
  expect(speak).not.toHaveBeenCalled();
});

it("reads a message on request when no call is active", () => {
  renderRead({ snapshot: snapshot([message("m1", "first reply")]) });
  act(() => latest.speakMessage(message("m2", "spoken words")));
  expect(speak).toHaveBeenCalledWith("spoken words", { botId: "bot-b", messageId: "m2" });
});

type ToastOptions = { id: string; action?: { label: string; onClick: () => void } };

it("offers Voice settings from the toast when a manual read finds no voice connected", async () => {
  speak.mockResolvedValueOnce(NOT_READY as never);
  const openVoiceSettings = vi.fn();
  renderRead({ snapshot: snapshot([message("m1", "first reply")]), openVoiceSettings });
  act(() => latest.speakMessage(message("m2", "spoken words")));
  await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  const [text, options] = toastError.mock.calls[0] as [string, ToastOptions];
  expect(text).toBe(NOT_READY);
  expect(options.action?.label).toBe("Open Voice settings");
  options.action?.onClick();
  expect(openVoiceSettings).toHaveBeenCalledTimes(1);
});

it("offers Voice settings when an automatic read finds no voice connected", async () => {
  speak.mockResolvedValueOnce(NOT_READY as never);
  const openVoiceSettings = vi.fn();
  renderRead({ snapshot: snapshot([message("m1", "first reply")]), openVoiceSettings });
  rerenderRead({
    snapshot: snapshot([message("m1", "first reply"), message("m2", "second reply")]),
    openVoiceSettings,
  });
  await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  const [, options] = toastError.mock.calls[0] as [string, ToastOptions];
  options.action?.onClick();
  expect(openVoiceSettings).toHaveBeenCalledTimes(1);
});

it("opens Voice settings through the latest callback when the toast is clicked after a rerender", async () => {
  speak.mockResolvedValueOnce(NOT_READY as never);
  const stale = vi.fn();
  const latestCallback = vi.fn();
  renderRead({ snapshot: snapshot([message("m1", "first reply")]), openVoiceSettings: stale });
  act(() => latest.speakMessage(message("m2", "spoken words")));
  await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  rerenderRead({
    snapshot: snapshot([message("m1", "first reply")]),
    openVoiceSettings: latestCallback,
  });
  const [, options] = toastError.mock.calls[0] as [string, ToastOptions];
  options.action?.onClick();
  expect(stale).not.toHaveBeenCalled();
  expect(latestCallback).toHaveBeenCalledTimes(1);
});

it("keeps other read-aloud failures as a plain toast", async () => {
  speak.mockResolvedValueOnce("Could not play that clip." as never);
  renderRead({ snapshot: snapshot([message("m1", "first reply")]), openVoiceSettings: vi.fn() });
  act(() => latest.speakMessage(message("m2", "spoken words")));
  await vi.waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  const [text, options] = toastError.mock.calls[0] as [string, ToastOptions];
  expect(text).toBe("Could not play that clip.");
  // Set explicitly: the shared toast id keeps an earlier toast's action unless it is cleared.
  expect(options).toHaveProperty("action", undefined);
});

it("dismisses its toast when the shell unmounts", () => {
  renderRead({ snapshot: snapshot([message("m1", "first reply")]) });
  act(() => root?.unmount());
  root = null;
  expect(toastDismiss).toHaveBeenCalledWith("read-aloud-error");
});
