// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VoiceSettings from "../../app/(settings)/voice";
import { queryClient } from "../query/query";
import { saveDeviceVoiceEnabled } from "./device-voice";

const mocks = vi.hoisted(() => ({
  calls: vi.fn(),
  waiting: vi.fn(),
  greeting: vi.fn(),
  saveGreeting: vi.fn(),
  saveCalls: vi.fn(),
  saveWaiting: vi.fn(),
  callLanguage: null as string | null,
  cue: vi.fn(),
  focused: true,
  failStatus: false,
  loadDevice: vi.fn(),
  reads: [] as string[],
  rpc: null as null | ((method: string, input?: unknown) => Promise<unknown>),
  typed: {} as Record<string, (value: string) => void>,
  t: (text: string) => text,
}));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => {
    useEffect(() => {
      if (mocks.focused) callback();
    }, [callback, mocks.focused]);
  },
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("../calls/call-sounds", () => ({
  loadCallSoundsEnabled: mocks.calls,
  loadWaitSoundEnabled: mocks.waiting,
  loadCallGreetingEnabled: mocks.greeting,
  saveCallGreetingEnabled: mocks.saveGreeting,
  saveCallSoundsEnabled: mocks.saveCalls,
  saveWaitSoundEnabled: mocks.saveWaiting,
  playCallCue: mocks.cue,
}));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => mocks.callLanguage,
  setItemAsync: async (_key: string, value: string) => {
    mocks.callLanguage = value;
  },
  deleteItemAsync: async () => {
    mocks.callLanguage = null;
  },
}));
vi.mock("../api/api", () => ({
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async () => ({ apiBase: "https://app.example.test", headers: {} }),
  rpc: async (method: string, input?: unknown) => {
    if (mocks.rpc) return mocks.rpc(method, input);
    if (mocks.failStatus && method === "voice/status") throw new Error("offline");
    mocks.reads.push(method);
    if (method === "voice/catalog")
      return [
        {
          id: "elevenlabs",
          name: "ElevenLabs",
          description: "",
          transcribe: true,
          modelConnections: [{ id: "f".repeat(64), label: "Modello aziendale" }],
        },
      ];
    return method === "voice/status" ? { configured: false, ready: false, provider: null } : [];
  },
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("./device-voice", () => ({
  loadDeviceVoiceEnabled: mocks.loadDevice,
  saveDeviceVoiceEnabled: vi.fn(),
}));
vi.mock("./voice", () => ({ speakText: vi.fn() }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({ destructive: "red" }) }));
vi.mock("../native/native", () => ({
  native: {},
  useThemedStyles: (factory: () => unknown) => factory(),
}));
vi.mock("../../components/ui/row-accessories", () => ({
  Checkmark: () => null,
  Chevron: () => null,
}));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/ui/menu-picker", () => ({
  MenuPicker: ({
    choices,
    value,
    onChange,
    disabled,
  }: {
    disabled?: boolean;
    choices: { key: string; label: string }[];
    value: string;
    onChange: (key: string) => void;
  }) => (
    <div>
      {choices.map((choice) => (
        <button
          key={choice.key}
          type="button"
          disabled={disabled}
          aria-pressed={choice.key === value}
          onClick={() => onChange(choice.key)}
        >
          {choice.label}
          {choice.key === value ? <span data-testid="checkmark" /> : null}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("../../components/native/native-switch", () => ({
  NativeSwitch: (props: {
    accessibilityLabel: string;
    value: boolean;
    disabled?: boolean;
    onValueChange: (value: boolean) => void;
  }) => (
    <input
      type="checkbox"
      aria-label={props.accessibilityLabel}
      checked={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onValueChange(event.target.checked)}
    />
  ),
}));
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    ScrollView: View,
    Text: View,
    ActivityIndicator: () => null,
    TextInput: (props: {
      accessibilityLabel?: string;
      value?: string;
      onChangeText?: (value: string) => void;
    }) => {
      if (props.accessibilityLabel && props.onChangeText)
        mocks.typed[props.accessibilityLabel] = props.onChangeText;
      return (
        <input
          aria-label={props.accessibilityLabel}
          value={props.value ?? ""}
          onChange={(event) => props.onChangeText?.(event.target.value)}
        />
      );
    },
    Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) => (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ),
    StyleSheet: { create: (styles: unknown) => styles },
    useWindowDimensions: () => ({ fontScale: 1 }),
  };
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  queryClient.clear();
  mocks.focused = true;
  mocks.failStatus = false;
  mocks.loadDevice.mockReset().mockResolvedValue(false);
  mocks.reads.length = 0;
  mocks.rpc = null;
  mocks.calls.mockResolvedValue(true);
  mocks.waiting.mockResolvedValue(true);
  mocks.greeting.mockResolvedValue(true);
  mocks.saveGreeting.mockResolvedValue(undefined);
  mocks.saveCalls.mockResolvedValue(undefined);
  mocks.saveWaiting.mockResolvedValue(undefined);
  mocks.callLanguage = null;
  mocks.cue.mockResolvedValue(undefined);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
async function render() {
  await act(async () => root.render(<VoiceSettings />));
}
function toggle(label: string) {
  return container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
}

it.each([
  ["Call sounds", "calls", "Waiting sound"],
  ["Waiting sound", "waiting", "Call sounds"],
  ["Call greeting", "greeting", "Call sounds"],
] as const)("keeps %s off and disabled when its read fails", async (label, read, other) => {
  mocks[read].mockRejectedValue(new Error("Could not load voice settings"));
  await render();
  expect(toggle(label).checked).toBe(false);
  expect(toggle(label).disabled).toBe(true);
  expect(toggle(other).checked).toBe(true);
  expect(toggle(other).disabled).toBe(false);
  expect(container.textContent).toContain("Could not load voice settings");
});

it("disables a previously loaded switch after a subsequent read failure", async () => {
  await render();
  expect(toggle("Call sounds").checked).toBe(true);
  mocks.focused = false;
  await render();
  mocks.calls.mockRejectedValue(new Error("Could not load voice settings"));
  mocks.focused = true;
  await render();
  expect(toggle("Call sounds").checked).toBe(false);
  expect(toggle("Call sounds").disabled).toBe(true);
});

it("previews only when call sounds are turned on and saved", async () => {
  mocks.calls.mockResolvedValue(false);
  await render();
  await act(async () => toggle("Call sounds").click());
  expect(mocks.saveCalls).toHaveBeenCalledWith(true);
  expect(mocks.cue).toHaveBeenCalledWith("start");
  await act(async () => toggle("Call sounds").click());
  expect(mocks.saveCalls).toHaveBeenLastCalledWith(false);
  expect(mocks.cue).toHaveBeenCalledTimes(1);
});

it("saves the call greeting switch without a preview", async () => {
  await render();
  expect(toggle("Call greeting").checked).toBe(true);
  await act(async () => toggle("Call greeting").click());
  expect(mocks.saveGreeting).toHaveBeenCalledWith(false);
  expect(toggle("Call greeting").checked).toBe(false);
  await act(async () => toggle("Call greeting").click());
  expect(mocks.saveGreeting).toHaveBeenLastCalledWith(true);
  expect(mocks.cue).not.toHaveBeenCalled();
});

it("keeps automatic call language off by default and restores the choice on reopen", async () => {
  const label = "Detect call language automatically";
  await render();
  expect(toggle(label).checked).toBe(false);
  await act(async () => toggle(label).click());
  await act(async () => root.render(null));
  await render();
  expect(toggle(label).checked).toBe(true);
  await act(async () => toggle(label).click());
  await act(async () => root.render(null));
  await render();
  expect(toggle(label).checked).toBe(false);
});

it("rolls a failed save back without playing a preview", async () => {
  mocks.calls.mockResolvedValue(false);
  mocks.saveCalls.mockRejectedValue(new Error("write failed"));
  await render();
  await act(async () => toggle("Call sounds").click());
  expect(toggle("Call sounds").checked).toBe(false);
  expect(mocks.cue).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Could not save that preference");
});

it("offers a retry when the first load fails, then loads the providers again", async () => {
  mocks.failStatus = true;
  await render();
  const retry = () =>
    [...container.querySelectorAll("button")].find((node) => node.textContent === "Retry");
  expect(container.textContent).toContain("offline");
  expect(container.textContent).not.toContain("ElevenLabs");
  const statusReads = () => mocks.reads.filter((method) => method === "voice/status").length;
  expect(statusReads()).toBe(0);

  mocks.failStatus = false;
  await act(async () => retry()!.click());
  expect(statusReads()).toBe(1);
  expect(container.textContent).toContain("ElevenLabs");
  expect(container.textContent).not.toContain("offline");
  expect(retry()).toBeUndefined();
});

it("clears a failed refresh's banner once a provider choice succeeds", async () => {
  mocks.loadDevice.mockResolvedValue(true);
  await render();
  expect(container.textContent).toContain("ElevenLabs");
  mocks.focused = false;
  await render();
  mocks.failStatus = true;
  mocks.focused = true;
  await render();
  expect(container.textContent).toContain("offline");

  mocks.failStatus = false;
  const provider = [...container.querySelectorAll("button")].find((node) =>
    node.textContent?.includes("ElevenLabs"),
  );
  await act(async () => provider!.click());
  expect(container.textContent).not.toContain("offline");
});

it("keeps Retry when saving 'This device' fails before the first load succeeds", async () => {
  mocks.failStatus = true;
  await render();
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent?.includes(label));
  expect(button("Retry")).toBeDefined();

  vi.mocked(saveDeviceVoiceEnabled).mockRejectedValueOnce(new Error("write failed"));
  await act(async () => button("This device")!.click());
  expect(container.textContent).toContain("write failed");
  expect(button("Retry")).toBeDefined();

  mocks.failStatus = false;
  await act(async () => button("Retry")!.click());
  expect(container.textContent).toContain("ElevenLabs");
  expect(button("Retry")).toBeUndefined();
});

it("keeps Retry when saving 'This device' succeeds before the first load does", async () => {
  mocks.failStatus = true;
  await render();
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent?.includes(label));
  await act(async () => button("This device")!.click());
  expect(saveDeviceVoiceEnabled).toHaveBeenCalledWith(true);
  expect(button("Retry")).toBeDefined();

  mocks.failStatus = false;
  await act(async () => button("Retry")!.click());
  expect(container.textContent).toContain("ElevenLabs");
  expect(button("Retry")).toBeUndefined();
});

it("keeps a device-voice read error after Retry reloads the providers", async () => {
  mocks.failStatus = true;
  mocks.loadDevice.mockRejectedValueOnce(new Error("device read failed"));
  await render();
  const retry = () =>
    [...container.querySelectorAll("button")].find((node) => node.textContent === "Retry");
  expect(container.textContent).toContain("device read failed");

  mocks.failStatus = false;
  await act(async () => retry()!.click());
  expect(container.textContent).toContain("ElevenLabs");
  expect(container.textContent).toContain("device read failed");
});

it("removes a company's revoked speech model and its voices during an opening refresh", async () => {
  const grantA = { id: "a".repeat(64), label: "Modello A" };
  const grantB = { id: "b".repeat(64), label: "Modello B" };
  const catalog = (entry: "A" | "B") => [
    entry === "A"
      ? { id: "fish-audio", name: "Fish Audio", modelConnections: [grantA] }
      : { id: "elevenlabs", name: "ElevenLabs", modelConnections: [grantB] },
  ];
  let active: "A" | "B" = "A";
  let status: Promise<unknown> = Promise.resolve({ ready: true, provider: "fish-audio" });
  const calls: string[] = [];
  mocks.rpc = async (method, input) => {
    calls.push(method);
    if (method === "voice/catalog") return catalog(active);
    if (method === "voice/status") return status;
    if (method === "voice/credentials")
      return [
        { provider: "fish-audio", hasKey: false, voiceId: "prima", modelCredentialId: grantA.id },
        { provider: "elevenlabs", hasKey: false, voiceId: "seconda", modelCredentialId: grantB.id },
      ];
    if (method === "voice/voices")
      return (input as { provider: string }).provider === "fish-audio"
        ? [{ id: "prima", label: "Voce A" }]
        : [{ id: "seconda", label: "Voce B" }];
    return [];
  };
  await render();
  expect(container.textContent).toContain("Voce A");
  expect(container.textContent).not.toContain("Voce B");
  mocks.focused = false;
  await render();
  const refresh = deferred<unknown>();
  active = "B";
  status = refresh.promise;
  mocks.focused = true;
  await render();
  await act(async () => refresh.resolve({ ready: true, provider: "elevenlabs" }));
  expect(container.textContent).toContain("Voce B");
  expect(container.textContent).not.toContain("Voce A");
  expect(container.querySelector('input[aria-label="Speech model"]')).toBeNull();
  expect(calls).not.toContain("voice/setSpeechModel");
});

it("selects only the second named company model and loads that model’s voices", async () => {
  const grantA = { id: "a".repeat(64), label: "OpenAI TTS" };
  const grantB = { id: "b".repeat(64), label: "Voxtral" };
  const calls: Array<[string, unknown]> = [];
  let chosen = grantA;
  const credential = () => ({
    id: "voce",
    provider: "openrouter",
    hasKey: false,
    modelCredentialId: chosen.id,
    voiceId: chosen === grantA ? "alloy" : "en_paul",
  });
  mocks.rpc = async (method, input) => {
    calls.push([method, input]);
    if (method === "voice/catalog")
      return [{ id: "openrouter", name: "OpenRouter", modelConnections: [grantA, grantB] }];
    if (method === "voice/status")
      return {
        configured: true,
        ready: true,
        provider: "openrouter",
        voiceId: credential().voiceId,
      };
    if (method === "voice/credentials") return [credential()];
    if (method === "voice/voices")
      return [{ id: credential().voiceId, label: credential().voiceId }];
    if (method === "voice/connect") {
      expect(input).toMatchObject({
        scope: "account",
        provider: "openrouter",
        apiKey: "",
        modelCredentialId: grantB.id,
      });
      chosen = grantB;
      return credential();
    }
    return [];
  };
  await render();
  const button = (label: string) =>
    [...container.querySelectorAll("button")].find((node) => node.textContent?.startsWith(label));
  expect(button("Use OpenAI TTS")).toBeUndefined();
  expect(button("alloy")).toBeDefined();
  await act(async () => button("Use Voxtral")!.click());
  expect(button("en_paul")?.getAttribute("aria-pressed")).toBe("true");
  expect(button("alloy")).toBeUndefined();
  expect(button("Use OpenAI TTS")).toBeDefined();
  expect(calls.filter(([method]) => method === "voice/connect")).toHaveLength(1);
  expect(
    calls.some(([method]) => method === "voice/setSpeechModel" || method === "voice/setVoice"),
  ).toBe(false);
});
