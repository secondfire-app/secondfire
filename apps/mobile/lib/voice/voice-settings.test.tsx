// @vitest-environment jsdom
import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act, useEffect } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VoiceSettings from "../../app/(settings)/voice";
import { queryClient } from "../query/query";

const state = vi.hoisted(() => ({
  rpc: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  params: {} as { spaceId?: string },
  held: null as Promise<void> | null,
  push: vi.fn(),
}));
vi.mock("../layout/side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
  useLocalSearchParams: () => state.params,
  useRouter: () => ({ push: state.push }),
}));
vi.mock("../api/api", () => ({
  rpc: state.rpc,
  currentApiBase: () => "https://app.example.test",
  selectedSpaceId: () => "space-fixture",
  captureApiRequestContext: async (spaceId?: string) => ({
    apiBase: "https://app.example.test",
    headers: spaceId ? { "x-rakazo-space-id": spaceId } : {},
  }),
}));
vi.mock("../api/session", () => ({ currentSessionGeneration: () => 1 }));
vi.mock("./device-voice", () => ({
  loadDeviceVoiceEnabled: state.load,
  saveDeviceVoiceEnabled: state.save,
}));
vi.mock("expo-secure-store", () => ({ getItemAsync: async () => null }));
vi.mock("../calls/call-sounds", () => ({
  loadCallGreetingEnabled: async () => true,
  loadCallSoundsEnabled: async () => true,
  loadWaitSoundEnabled: async () => true,
  saveCallSoundsEnabled: vi.fn(),
  saveWaitSoundEnabled: vi.fn(),
  playCallCue: vi.fn(),
}));
vi.mock("./voice", () => ({ speakText: vi.fn() }));
vi.mock("../appearance/appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("../native/native", () => ({
  native: {},
  useThemedStyles: (factory: () => unknown) => factory(),
}));
vi.mock("../../components/ui/row-accessories", () => ({
  Checkmark: () => <span data-testid="checkmark" />,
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
vi.mock("../../components/native/native-switch", () => ({ NativeSwitch: () => null }));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/native/native-action-button", () => ({
  NativeActionButton: ({ label, onPress, disabled }: ButtonProps & { label: string }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/models/model-connection-fields", () => ({
  DisclosureRow: ({
    label,
    expanded,
    onPress,
  }: {
    label: string;
    expanded: boolean;
    onPress: () => void;
  }) => (
    <button type="button" aria-expanded={expanded} onClick={onPress}>
      {label}
    </button>
  ),
}));
type ButtonProps = {
  children?: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  accessibilityState?: { selected: boolean };
};
vi.mock("react-native", () => {
  const View = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    View,
    ScrollView: View,
    Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
    ActivityIndicator: () => <span>Loading</span>,
    StyleSheet: { create: (styles: unknown) => styles },
    Pressable: ({ children, onPress, disabled, accessibilityState }: ButtonProps) => (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={accessibilityState?.selected}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
      onBlur,
      placeholder,
    }: {
      accessibilityLabel: string;
      value: string;
      onChangeText?: (value: string) => void;
      onBlur?: () => void;
      placeholder?: string;
    }) => (
      <input
        aria-label={accessibilityLabel}
        value={value}
        onChange={(event) => onChangeText?.(event.currentTarget.value)}
        onBlur={onBlur}
        placeholder={placeholder}
      />
    ),
  };
});

const companyFish = { id: "1".repeat(64), label: "Voce aziendale" };
const secondFish = { id: "2".repeat(64), label: "Seconda voce" };
const companyOther = { id: "3".repeat(64), label: "Altra voce" };
const catalog = [
  {
    id: "fish-audio",
    name: "Fish Audio",
    transcribe: true,
    modelConnections: [companyFish, secondFish],
  },
  { id: "other", name: "Other provider", transcribe: false, modelConnections: [companyOther] },
  {
    id: "new",
    name: "New provider",
    transcribe: false,
    modelConnections: [{ id: "4".repeat(64), label: "Voce nuova" }],
  },
];
const credentials = [
  {
    id: "fish",
    provider: "fish-audio",
    voiceId: "fish-voice",
    speechModel: "speech-model",
    hasKey: false,
    modelCredentialId: companyFish.id,
  },
  {
    id: "other",
    provider: "other",
    voiceId: "other-voice",
    hasKey: false,
    modelCredentialId: companyOther.id,
  },
];
let activeProvider: string;
let root: Root;
let container: HTMLDivElement;
function button(label: string) {
  const found = [...container.querySelectorAll("button")].find((item) =>
    item.textContent?.startsWith(label),
  );
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
}
function selected(label: string) {
  expect(button(label).getAttribute("aria-pressed")).toBe("true");
  expect(button(label).querySelector('[data-testid="checkmark"]')).not.toBeNull();
}
function unselected(label: string) {
  expect(button(label).getAttribute("aria-pressed")).toBe("false");
  expect(button(label).querySelector('[data-testid="checkmark"]')).toBeNull();
}
async function render() {
  await act(async () => root.render(<VoiceSettings />));
}
async function click(label: string) {
  await act(async () => button(label).click());
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.params = {};
  queryClient.clear();
  activeProvider = "fish-audio";
  state.load.mockReset().mockResolvedValue(true);
  state.save.mockReset().mockResolvedValue(undefined);
  state.held = null;
  state.push.mockReset();
  state.rpc.mockReset().mockImplementation(async (proc: string, args?: { provider: string }) => {
    if (state.held) await state.held;
    if (proc === "voice/catalog") return catalog;
    if (proc === "voice/credentials") return credentials;
    if (proc === "voice/setVoice") activeProvider = args!.provider;
    if (proc === "voice/status" || proc === "voice/setVoice") {
      return { configured: true, ready: true, provider: activeProvider, voiceId: "saved-voice" };
    }
    if (proc === "voice/voices")
      return [{ id: `${args!.provider}-voice`, label: `${args!.provider} voice` }];
    throw new Error(`Unexpected RPC: ${proc}`);
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("selects only This device and hides provider controls until a provider is chosen", async () => {
  await render();
  selected("This device");
  for (const entry of catalog) unselected(entry.name);
  expect(container.querySelector("input")).toBeNull();
  expect(container.textContent).not.toContain("Replace key");
  expect(container.textContent).not.toContain("Disconnect");
  expect(container.textContent).not.toContain("Speech model");
  expect(container.textContent).not.toContain("fish-audio voice");
  await click("Fish Audio");
  selected("Fish Audio");
  unselected("This device");
  expect(container.querySelector('input[aria-label="API key"]')).toBeNull();
  expect(container.querySelector('input[aria-label="Speech model"]')).toBeNull();
  expect(container.textContent).not.toContain("Replace key");
  expect(button("Use Seconda voce")).toBeDefined();
  expect(container.textContent).toContain("Disconnect");
  expect(container.textContent).toContain("fish-audio voice");
});

it.each([true, false])("ignores reselecting the current provider (device: %s)", async (device) => {
  state.load.mockResolvedValue(device);
  await render();
  const label = device ? "This device" : "Fish Audio";
  selected(label);
  state.rpc.mockClear();

  await click(label);

  expect(state.save).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
  selected(label);
});

it("falls back to an available provider when the saved provider is hidden", async () => {
  state.load.mockResolvedValue(false);
  activeProvider = "openai-compatible";
  const original = state.rpc.getMockImplementation()!;
  let connected = true;
  state.rpc.mockImplementation((proc: string, args?: { provider: string }) => {
    if (proc === "voice/credentials" && connected)
      return [{ id: "self-hosted", provider: "openai-compatible", voiceId: "voice" }];
    if (proc === "voice/disconnect") {
      connected = false;
      return undefined;
    }
    return original(proc, args);
  });
  await render();
  selected("Fish Audio");
  expect(container.querySelector('input[aria-label="Server URL"]')).toBeNull();
  expect(state.rpc).not.toHaveBeenCalledWith("voice/voices", {
    provider: "openai-compatible",
  });
  expect(container.textContent).not.toContain("Disconnect Self-hosted");
  expect(state.rpc.mock.calls.some(([method]) => method === "voice/disconnect")).toBe(false);
});

it("keeps the granted voice available alongside a legacy hidden server without sending its credentials", async () => {
  state.load.mockResolvedValue(false);
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((method, args) =>
    method === "voice/credentials"
      ? [
          ...credentials,
          { id: "hidden", provider: "openai-compatible", voiceId: "privata", hasKey: true },
        ]
      : original(method, args),
  );
  await render();
  expect(container.textContent).toContain("fish-audio voice");
  expect(container.textContent).not.toContain("Disconnect Self-hosted");
  expect(container.textContent).not.toContain("privata");
  await click("fish-audio voice");
  expect(state.rpc).toHaveBeenCalledWith("voice/setVoice", {
    provider: "fish-audio",
    voiceId: "fish-audio-voice",
    scope: "account",
  });
  expect(
    state.rpc.mock.calls.filter(
      ([method]) => method === "voice/connect" || method === "voice/disconnect",
    ),
  ).toEqual([]);
});

it("disables provider rows until the saved device preference has loaded", async () => {
  const finish = deferred<boolean>();
  state.load.mockReturnValue(finish.promise);
  await render();
  for (const entry of catalog) expect(button(entry.name).disabled).toBe(true);
  await click("Other provider");
  expect(state.save).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalledWith("voice/setVoice", expect.anything());
  await act(async () => finish.resolve(true));
  expect(button("Other provider").disabled).toBe(false);
  selected("This device");
});

it("saves device voice off before activating a connected provider's saved voice", async () => {
  await render();
  const finish = deferred();
  state.save.mockReturnValue(finish.promise);
  await click("Other provider");
  expect(state.save).toHaveBeenCalledWith(false);
  expect(state.rpc).not.toHaveBeenCalledWith("voice/setVoice", expect.anything());
  expect(button("Fish Audio").disabled).toBe(true);
  await act(async () => finish.resolve());
  expect(state.rpc).toHaveBeenCalledWith("voice/setVoice", {
    provider: "other",
    voiceId: "other-voice",
    scope: "account",
  });
  selected("Other provider");
  unselected("This device");
  unselected("Fish Audio");
  expect(container.textContent).toContain("other voice");
});

it("keeps the device selected if saving its preference fails", async () => {
  await render();
  state.save.mockRejectedValueOnce(new Error("Could not save that preference"));
  await click("Other provider");
  selected("This device");
  unselected("Other provider");
  expect(container.querySelector("input")).toBeNull();
  expect(state.rpc).not.toHaveBeenCalledWith("voice/setVoice", expect.anything());
  expect(container.textContent).toContain("Could not save that preference");
  await click("Fish Audio");
  selected("Fish Audio");
});

it.each([true, false])(
  "restores the previous provider and device preference after activation fails (device: %s)",
  async (device) => {
    state.load.mockResolvedValue(device);
    await render();
    const original = state.rpc.getMockImplementation()!;
    state.rpc.mockImplementation((proc: string, args?: { provider: string }) =>
      proc === "voice/setVoice"
        ? Promise.reject(new Error("Could not save that voice"))
        : original(proc, args),
    );
    await click("Other provider");
    unselected("Other provider");
    expect(container.textContent).toContain("Could not save that voice");
    if (device) {
      selected("This device");
      expect(state.save.mock.calls).toEqual([[false], [true]]);
      await click("Fish Audio");
    } else {
      expect(state.save.mock.calls).toEqual([[false]]);
    }
    selected("Fish Audio");
  },
);

it.each(["Fish Audio", "New provider"])(
  "selects %s without activating an already active or unconnected provider",
  async (name) => {
    await render();
    await click(name);
    selected(name);
    unselected("This device");
    expect(state.rpc).not.toHaveBeenCalledWith("voice/setVoice", expect.anything());
    if (name === "New provider") expect(button("Use Voce nuova")).toBeDefined();
  },
);

it("clears stale voices if the refresh fails after activating a provider", async () => {
  state.load.mockResolvedValue(false);
  await render();
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((proc: string, args?: { provider: string }) =>
    proc === "voice/catalog"
      ? Promise.reject(new Error("Could not load voice settings"))
      : original(proc, args),
  );
  await click("Other provider");
  selected("Other provider");
  expect(container.textContent).not.toContain("fish-audio voice");
  expect(container.textContent).toContain("Could not load voice settings");
  expect(state.save.mock.calls).toEqual([[false]]);
});

it("keeps a disconnect when the read after it fails", async () => {
  state.load.mockResolvedValue(false);
  await render();
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((proc: string, args?: { provider: string }) => {
    if (proc === "voice/disconnect") return undefined;
    // A body without a message, so the text shown is the caller's own fallback.
    if (proc === "voice/catalog") return Promise.reject({});
    return original(proc, args);
  });
  expect(container.textContent).toContain("fish-audio voice");
  await click("Disconnect");
  expect(state.rpc).toHaveBeenCalledWith("voice/disconnect", { provider: "fish-audio" });
  // Its voices go with the key: picking one would only fail on the server.
  expect(container.textContent).not.toContain("fish-audio voice");
  expect(container.textContent).toContain("Could not load voice settings");
  expect(container.textContent).not.toContain("Could not disconnect");
  expect(container.textContent).not.toContain("Disconnect");
  expect(button("Use Voce aziendale")).toBeDefined();
});

it("edits a Space's override in that Space, leaving this device's voice and sounds out", async () => {
  state.params = { spaceId: "space-other" };
  await render();
  const spaceContext = {
    requestContext: {
      apiBase: "https://app.example.test",
      headers: { "x-rakazo-space-id": "space-other" },
    },
  };
  // Reads also carry an abort signal.
  const spaceRead = expect.objectContaining(spaceContext);
  expect(state.rpc).toHaveBeenCalledWith("voice/status", { scope: "space" }, spaceRead);
  expect(state.rpc).toHaveBeenCalledWith("voice/credentials", { scope: "space" }, spaceRead);
  expect(state.load).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain("This device");
  expect(container.textContent).not.toContain("Call sounds");
  selected("Fish Audio");
  await click("Other provider");
  expect(state.rpc).toHaveBeenCalledWith(
    "voice/setVoice",
    { provider: "other", voiceId: "other-voice", scope: "space" },
    spaceContext,
  );
  selected("Other provider");
});

async function revisit() {
  await act(async () => root.unmount());
  root = createRoot(container);
  const release = deferred();
  state.held = release.promise;
  await render();
  return async () => {
    await act(async () => release.resolve());
  };
}

it("paints a revisit from cache without a spinner and refreshes behind it", async () => {
  state.load.mockResolvedValue(false);
  await render();
  expect(container.textContent).toContain("fish-audio voice");
  const calls = state.rpc.mock.calls.length;
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((proc: string, args?: { provider: string }) =>
    proc === "voice/voices"
      ? Promise.resolve([{ id: "fish-new", label: "Refreshed voice" }])
      : original(proc, args),
  );

  const release = await revisit();
  expect(container.textContent).not.toContain("Loading");
  expect(container.textContent).toContain("fish-audio voice");
  expect(state.rpc.mock.calls.length).toBeGreaterThan(calls);

  await release();
  expect(container.textContent).toContain("Refreshed voice");
});

it.each([
  ["API key", { hasKey: true, modelCredentialId: "personal" }],
  ["Server URL", { endpoint: "https://prima.invalid" }],
  ["Transcription server URL", { sttEndpoint: "https://stt.invalid" }],
  ["Transcription API key", { sttEndpoint: "https://stt.invalid", hasSttKey: true }],
  ["Transcription vocabulary", { transcriptionVocabulary: "privata" }],
  ["Speech model", { speechModel: "modello-ritirato" }],
  ["Transcription model", { sttModel: "modello-privato" }],
] as const)(
  "never restores the old %s control during an opening refresh or sends a personal value",
  async (label, oldValues) => {
    state.load.mockResolvedValue(false);
    const original = state.rpc.getMockImplementation()!;
    let old: Record<string, unknown> = oldValues;
    state.rpc.mockImplementation((method, args) =>
      method === "voice/credentials"
        ? [...credentials, { id: "personale", provider: "openai-compatible", ...old }]
        : original(method, args),
    );
    await render();
    expect(container.querySelector(`input[aria-label="${label}"]`)).toBeNull();
    expect(container.textContent).not.toContain("privata");
    const release = await revisit();
    expect(container.querySelector(`input[aria-label="${label}"]`)).toBeNull();
    old = { ...oldValues, endpoint: "https://seconda.invalid" };
    await release();
    expect(container.querySelector(`input[aria-label="${label}"]`)).toBeNull();
    expect(container.textContent).not.toContain("seconda.invalid");
    expect(
      state.rpc.mock.calls.some(([method]) =>
        ["voice/connect", "voice/setSpeechModel", "models/beginOAuth"].includes(method),
      ),
    ).toBe(false);
  },
);

it("keeps a saved voice and its exact company model after an older opening read", async () => {
  state.load.mockResolvedValue(false);
  let picked = "fish-voice";
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation(async (method, args) => {
    if (method === "voice/voices")
      return [
        { id: "fish-voice", label: "Prima" },
        { id: "seconda", label: "Seconda" },
      ];
    if (method === "voice/setVoice") {
      picked = args.voiceId;
      return { ready: true, provider: "fish-audio", voiceId: picked };
    }
    if (method === "voice/credentials") return [{ ...credentials[0], voiceId: picked }];
    return original(method, args);
  });
  await render();
  const release = await revisit();
  await click("Seconda");
  await release();
  selected("Seconda");
  expect(state.rpc).toHaveBeenCalledWith("voice/setVoice", {
    provider: "fish-audio",
    scope: "account",
    voiceId: "seconda",
  });
  expect(state.rpc.mock.calls.some(([method]) => method === "voice/setSpeechModel")).toBe(false);
});

const companyPlan = { id: "a".repeat(64), label: "Azienda A" };
const workPlan = { id: "b".repeat(64), label: "Azienda B" };
function withLinkedProvider(
  credential: { hasKey: boolean } | null,
  entry: { modelConnections?: readonly { id: string; label: string }[]; modelSignIn?: string } = {
    modelConnections: [companyPlan],
  },
) {
  const original = state.rpc.getMockImplementation()!;
  let saved = credential && { id: "linked", provider: "linked", voiceId: "", ...credential };
  state.rpc.mockImplementation(
    (proc: string, args?: { provider: string; modelCredentialId?: string }) => {
      if (proc === "voice/catalog")
        return [...catalog, { id: "linked", name: "Linked", transcribe: true, ...entry }];
      if (proc === "voice/credentials") return saved ? [...credentials, saved] : credentials;
      if (proc === "voice/connect") {
        saved = {
          id: "linked",
          provider: "linked",
          voiceId: "",
          hasKey: !args?.modelCredentialId,
          ...(args?.modelCredentialId ? { modelCredentialId: args.modelCredentialId } : {}),
        };
        return saved;
      }
      return original(proc, args);
    },
  );
}
const keyField = () => container.querySelector<HTMLInputElement>('input[aria-label="API key"]');
function expectOnlyDisconnect() {
  expect(keyField()).toBeNull();
  const labels = [...container.querySelectorAll("button")].map((item) => item.textContent);
  expect(labels).not.toContain("Connect");
  expect(labels).not.toContain("Replace key");
  expect(labels.some((label) => label?.startsWith("Use "))).toBe(false);
  expect(labels).not.toContain("Or paste an API key");
  expect(button("Disconnect").disabled).toBe(false);
}

it.each([companyPlan, workPlan])(
  "connects through the model connection $label with no key, then offers only the other one",
  async (connection) => {
    state.load.mockResolvedValue(false);
    withLinkedProvider(null, { modelConnections: [companyPlan, workPlan] });
    await render();
    await click("Linked");
    // A named model never opens a personal key form.
    expect(keyField()).toBeNull();
    expect(container.textContent).not.toContain("Or paste an API key");
    await click(`Use ${connection.label}`);
    expect(state.rpc).toHaveBeenCalledWith("voice/connect", {
      provider: "linked",
      scope: "account",
      apiKey: "",
      modelCredentialId: connection.id,
    });
    const other = connection === companyPlan ? workPlan : companyPlan;
    const labels = [...container.querySelectorAll("button")].map((item) => item.textContent);
    expect(labels.filter((label) => label?.startsWith("Use "))).toEqual([`Use ${other.label}`]);
    expect(keyField()).toBeNull();
    expect(labels).not.toContain("Or paste an API key");
    expect(button("Disconnect").disabled).toBe(false);
    expect(container.textContent).toContain("linked voice");
  },
);

it.each([
  ["cached personal sign-in", { modelSignIn: "Sign in with a plan" }],
  [
    "cached personal model",
    { modelConnections: [{ id: "personal-plan", label: "Conto personale" }] },
  ],
  [
    "mixed catalog",
    {
      modelSignIn: "Sign in with a plan",
      modelConnections: [{ id: "personal", label: "Conto personale" }, companyPlan],
    },
  ],
  ["provider with a pasted key", {}],
] as const)("refuses a %s even after a double tap or revisit", async (_scenario, entry) => {
  state.load.mockResolvedValue(false);
  withLinkedProvider({ hasKey: true }, entry);
  await render();
  if (
    "modelConnections" in entry &&
    entry.modelConnections?.some((row) => row.id === companyPlan.id)
  ) {
    await click("Linked");
    await click("Linked");
    expect(button("Use Azienda A")).toBeDefined();
  }
  const check = () => {
    expect(container.textContent).toContain("Il servizio vocale lo configura l’azienda");
    expect(container.textContent).not.toContain("Sign in with a plan");
    expect(container.textContent).not.toContain("Conto personale");
    expect(keyField()).toBeNull();
    expect(state.push).not.toHaveBeenCalled();
    expect(
      state.rpc.mock.calls.some(
        ([method]) => method === "voice/connect" || method === "models/beginOAuth",
      ),
    ).toBe(false);
  };
  check();
  const release = await revisit();
  await release();
  check();
});

it("moves a working link to another of the account's subscriptions", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider({ hasKey: false, modelCredentialId: companyPlan.id } as { hasKey: boolean }, {
    modelConnections: [companyPlan, workPlan],
  });
  await render();
  await click("Linked");
  expect(container.textContent).not.toContain(`Use ${companyPlan.label}`);
  expect(container.textContent).not.toContain("Or paste an API key");
  await click(`Use ${workPlan.label}`);
  expect(state.rpc).toHaveBeenCalledWith("voice/connect", {
    provider: "linked",
    scope: "account",
    apiKey: "",
    modelCredentialId: workPlan.id,
  });
});

it("links voice again once the model connection it used is gone", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider({ hasKey: false, modelCredentialId: "gone" } as { hasKey: boolean });
  await render();
  await click("Linked");
  await click("Use Azienda A");
  expect(state.rpc).toHaveBeenCalledWith("voice/connect", {
    provider: "linked",
    scope: "account",
    apiKey: "",
    modelCredentialId: companyPlan.id,
  });
  expectOnlyDisconnect();
});

it("rejects a cached personal key and offers the named company model", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider({ hasKey: true });
  await render();
  await click("Linked");
  expect(keyField()).toBeNull();
  expect(container.textContent).not.toContain("Replace key");
  await click("Use Azienda A");
  expect(state.rpc).toHaveBeenCalledWith("voice/connect", {
    provider: "linked",
    scope: "account",
    apiKey: "",
    modelCredentialId: companyPlan.id,
  });
});

it("keeps management of an existing voice connection in account settings", async () => {
  state.params = { spaceId: "space-other" };
  withLinkedProvider({ hasKey: false, modelCredentialId: companyPlan.id } as { hasKey: boolean });
  await render();
  await click("Linked");

  expect(container.textContent).not.toContain("Use Azienda A");
  expect(keyField()).toBeNull();
});

it("keeps a successful connection when the following settings read fails", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider(null);
  await render();
  await click("Linked");
  const original = state.rpc.getMockImplementation()!;
  let connected = false;
  state.rpc.mockImplementation(async (proc, args) => {
    if (connected && proc === "voice/status") throw new Error();
    const result = await original(proc, args);
    if (proc === "voice/connect") connected = true;
    return result;
  });
  await click("Use Azienda A");
  expect(container.textContent).toContain("Could not load voice settings");
  expect(container.textContent).not.toContain("Could not connect");
  expect(button("Disconnect")).toBeDefined();
  expect(container.querySelector('input[aria-label="API key"]')).toBeNull();
});

it("reports a read failure separately after saving a voice", async () => {
  state.load.mockResolvedValue(false);
  await render();
  const original = state.rpc.getMockImplementation()!;
  let saved = false;
  state.rpc.mockImplementation(async (proc, args) => {
    if (saved && proc === "voice/status") throw new Error();
    const result = await original(proc, args);
    if (proc === "voice/setVoice") saved = true;
    return result;
  });
  await click("fish-audio voice");
  expect(container.textContent).toContain("Could not load voice settings");
  expect(container.textContent).not.toContain("Could not save that voice");
});

it("still reports a failed connection without pretending it was saved", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider(null);
  await render();
  await click("Linked");
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((proc, args) => {
    if (proc === "voice/connect") throw new Error();
    return original(proc, args);
  });
  await click("Use Azienda A");
  expect(container.textContent).toContain("Could not connect");
  expect(container.textContent).not.toContain("Could not load voice settings");
  expect(container.textContent).not.toContain("Disconnect");
});

it("still reports a failed voice save and clears it on a successful retry", async () => {
  state.load.mockResolvedValue(false);
  await render();
  const original = state.rpc.getMockImplementation()!;
  state.rpc.mockImplementation((proc, args) => {
    if (proc === "voice/setVoice") throw new Error();
    return original(proc, args);
  });
  await click("fish-audio voice");
  expect(container.textContent).toContain("Could not save that voice");
  expect(container.textContent).not.toContain("Could not load voice settings");
  state.rpc.mockImplementation(original);
  await click("fish-audio voice");
  expect(container.textContent).not.toContain("Could not save that voice");
});

it.each(["voice/status", "voice/voices"])(
  "discards old voice options after reconnect when %s fails, including on revisit",
  async (failedRead) => {
    state.load.mockResolvedValue(false);
    await render();
    expect(container.textContent).toContain("fish-audio voice");
    const original = state.rpc.getMockImplementation()!;
    let connected = false;
    state.rpc.mockImplementation((proc, args) => {
      if (proc === "voice/connect") {
        connected = true;
        return {
          ...credentials[0],
          voiceId: "replacement-voice",
          modelCredentialId: secondFish.id,
        };
      }
      if (connected && proc === failedRead) throw new Error();
      if (connected && proc === "voice/credentials")
        return [
          { ...credentials[0], voiceId: "replacement-voice", modelCredentialId: secondFish.id },
        ];
      return original(proc, args);
    });
    await click("Use Seconda voce");
    expect(container.textContent).not.toContain("fish-audio voice");
    state.rpc.mockRejectedValue(new Error());
    await act(async () => root.render(null));
    await render();
    expect(container.textContent).not.toContain("fish-audio voice");
  },
);

it("keeps a newly connected voice ready for samples across a failed refresh and revisit", async () => {
  state.load.mockResolvedValue(false);
  withLinkedProvider(null);
  const original = state.rpc.getMockImplementation()!;
  let connected = false;
  state.rpc.mockImplementation((proc, args) => {
    if (proc === "voice/connect") {
      connected = true;
      return {
        id: "linked",
        provider: "linked",
        voiceId: "new-voice",
        hasKey: false,
        modelCredentialId: companyPlan.id,
      };
    }
    if (connected) throw new Error();
    if (proc === "voice/status") return { configured: false, ready: false, provider: null };
    return original(proc, args);
  });
  await render();
  await click("Linked");
  expect(container.textContent).not.toContain("Hear a sample");
  await click("Use Azienda A");
  expect(container.textContent).toContain("Hear a sample");
  await act(async () => root.render(null));
  await render();
  selected("Linked");
  expect(container.textContent).toContain("Hear a sample");
});

it("keeps the saved voice selected on revisit when the follow-up reads fail", async () => {
  state.load.mockResolvedValue(false);
  const original = state.rpc.getMockImplementation()!;
  let saved = false;
  state.rpc.mockImplementation((proc, args) => {
    if (proc === "voice/setVoice") {
      saved = true;
      return { configured: true, ready: true, provider: "fish-audio", voiceId: "new-voice" };
    }
    if (saved) throw new Error();
    if (proc === "voice/voices")
      return [
        { id: "fish-voice", label: "Old voice" },
        { id: "new-voice", label: "New voice" },
      ];
    return original(proc, args);
  });
  await render();
  await click("New voice");
  await act(async () => root.render(null));
  await render();
  selected("New voice");
  unselected("Old voice");
});
