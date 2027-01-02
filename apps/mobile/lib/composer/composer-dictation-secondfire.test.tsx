// @vitest-environment jsdom

import type { ThreadSnapshot } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { Alert } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rpc } from "../api/api";
import * as dictation from "../voice/dictation";

const app = vi.hoisted(() => ({
  appState: new Set<(state: string) => void>(),
  blur: undefined as undefined | (() => void),
}));

const voice = vi.hoisted(() => ({
  microphonePermission: vi.fn(async () => ({ granted: true })),
  recordClip: vi.fn(),
  transcribeClip: vi.fn(),
}));

const keepAwake = vi.hoisted(() => ({
  activateKeepAwakeAsync: vi.fn(async () => undefined),
  deactivateKeepAwake: vi.fn(async () => undefined),
}));

vi.mock("expo-keep-awake", () => keepAwake);

vi.mock("expo-router", () => ({
  useNavigation: () => ({
    addListener: (event: string, listener: () => void) => {
      if (event === "blur") app.blur = listener;
      return () => {
        if (event === "blur" && app.blur === listener) app.blur = undefined;
      };
    },
  }),
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("react-native", () => ({
  Alert: { alert: vi.fn() },
  AppState: {
    addEventListener: (_type: string, listener: (state: string) => void) => {
      app.appState.add(listener);
      return { remove: () => app.appState.delete(listener) };
    },
  },
}));

vi.mock("../api/api", () => ({
  captureApiRequestContext: vi.fn(async () => ({
    apiBase: "https://api.test",
    sessionGeneration: 1,
    headers: {},
  })),
  rpc: vi.fn(),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("../voice/voice", () => ({ ensureVoiceConsent: vi.fn(async () => undefined) }));
vi.mock("../voice/voice-clip", () => ({
  microphonePermission: voice.microphonePermission,
  recordClip: voice.recordClip,
  transcribeClip: voice.transcribeClip,
}));
vi.mock("../voice/device-voice", () => ({ loadDeviceVoiceEnabled: vi.fn(async () => false) }));
vi.mock("../voice/dictation", () => ({
  available: vi.fn(async () => false),
  listen: vi.fn(),
  finishListening: vi.fn(),
}));
vi.mock("../i18n/i18n", () => ({
  deviceLanguage: vi.fn(async () => "en"),
  getActiveUiLocale: () => "en",
}));
vi.mock("../api/user-error", () => ({
  errorText: (_error: unknown, fallback: string) => fallback,
}));
vi.mock("../calls/voice-call-entry", () => ({
  resolveVoiceCallPlan: vi.fn(async () => ({
    kind: "provider",
    transcribe: true,
    threadRequired: true,
  })),
}));

import { useComposerDictation } from "./composer-dictation";

let root: Root;
let toggle: () => void;

function Harness({ groupId, threadId }: { groupId: string; threadId?: string }) {
  toggle = useComposerDictation({
    disabled: false,
    threadId,
    target: { groupId },
    onWords: () => undefined,
  }).toggle;
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.recordClip.mockImplementation(async (_cancel: AbortSignal, until: AbortSignal) => {
    if (!until.aborted) {
      await new Promise<void>((resolve) =>
        until.addEventListener("abort", () => resolve(), { once: true }),
      );
    }
    return { base64: "clip", mimeType: "audio/m4a" };
  });
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it.each([true, undefined])(
  "never records a provider clip when voice classification is %s",
  async (voiceLocalOnly) => {
    vi.stubEnv("EXPO_PUBLIC_KOALA_PILOT", "1");
    vi.mocked(rpc).mockResolvedValueOnce({
      threadId: "thread-1",
      voiceLocalOnly,
      cursor: 0,
      messages: [],
      olderCursor: null,
      run: null,
    });
    vi.mocked(dictation.listen).mockImplementationOnce(async ({ onLocalUnavailable }) => {
      onLocalUnavailable?.();
    });
    act(() => root.render(<Harness groupId="group-1" threadId="thread-1" />));
    await act(async () => toggle());

    expect(dictation.listen).toHaveBeenCalledWith(expect.objectContaining({ localOnly: true }));
    expect(Alert.alert).toHaveBeenCalledWith(
      "Could not dictate",
      "In questa chat la dettatura funziona solo sul dispositivo, e questo dispositivo non lo supporta",
    );
    expect(voice.microphonePermission).not.toHaveBeenCalled();
    expect(voice.recordClip).not.toHaveBeenCalled();
    expect(voice.transcribeClip).not.toHaveBeenCalled();
  },
);

it("loads the group thread before recording a clip for the provider", async () => {
  const snapshot = deferred<ThreadSnapshot>();
  vi.mocked(rpc).mockReturnValueOnce(snapshot.promise);
  act(() => root.render(<Harness groupId="group-1" />));
  await act(async () => toggle());

  expect(rpc).toHaveBeenCalledWith(
    "threads/get",
    { groupId: "group-1" },
    expect.objectContaining({ requestContext: expect.anything() }),
  );
  expect(voice.recordClip).not.toHaveBeenCalled();
  await act(async () =>
    snapshot.resolve({
      threadId: "thread-1",
      cursor: 0,
      messages: [],
      olderCursor: null,
      run: null,
    }),
  );
  await vi.waitFor(() => expect(voice.recordClip).toHaveBeenCalled());
  voice.transcribeClip.mockResolvedValueOnce("Example");
  await act(async () => toggle());
  expect(voice.transcribeClip).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    expect.anything(),
    { threadId: "thread-1" },
  );
});
