// @vitest-environment jsdom

import { deferred } from "@rakazo/core/test-async";
import type * as UiWeb from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider, QueryObserver } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const voice = vi.hoisted(() => ({
  catalog: vi.fn(),
  credentials: vi.fn(),
  status: vi.fn(),
  voices: vi.fn(),
  models: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  setVoice: vi.fn(),
  setSpeechModel: vi.fn(),
}));

const models = vi.hoisted(() => ({
  beginOAuth: vi.fn(),
  completeOAuth: vi.fn(),
  finishOAuth: vi.fn(),
  cancelOAuth: vi.fn(),
  submitOAuthCode: vi.fn(),
  // Read keys for the Models data a sign-in here makes stale.
  credentials: vi.fn(),
  list: vi.fn(),
}));

const { speak, activeCall } = vi.hoisted(() => ({
  speak: vi.fn(async () => undefined),
  activeCall: { current: null as { phase: string } | null },
}));
vi.mock("../../lib/calls/tts.js", () => ({ speaker: { speak, state: {} } }));
vi.mock("../../lib/calls/call-session", () => ({ useCallSession: () => activeCall.current }));
vi.mock("../../lib/query/rpc", () => ({
  rpc: { voice, models },
  rpcForSpace: () => ({ voice, models }),
  createSpaceRpc: () => ({ voice, models }),
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => text + String(values[index - 1]) + part);
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children: ReactNode }) => children,
    Plural: ({ one, other, value }: { one: string; other: string; value: number }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@rakazo/ui-web", async (importOriginal) => {
  const { Disclosure, Label, OptionSelect, Switch, SwitchField, useCopyText } =
    await importOriginal<typeof UiWeb>();
  const Container = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    toast,
    Spinner: (props: ComponentProps<"svg">) => <svg role="status" {...props} />,
    Button: ({
      variant: _variant,
      size: _size,
      ...props
    }: ComponentProps<"button"> & { variant?: string; size?: string }) => <button {...props} />,
    Dialog: Container,
    DialogClose: Container,
    DialogContent: Container,
    DialogTitle: Container,
    Disclosure,
    Field: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    FieldLabel: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
      <label htmlFor={htmlFor}>{children}</label>
    ),
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    OptionSelect,
    Switch,
    SwitchField,
    Label,
    useCopyText,
  };
});

import { spaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { SpaceRpcProvider } from "../../lib/query/space-rpc";
import { VoiceSettingsOverlay } from "./VoiceSettingsOverlay";

function withQueries(ui: ReactNode, client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

const fish = {
  id: "cred-fish",
  provider: "fish-audio",
  hasKey: false,
  modelCredentialId: "a".repeat(64),
  isDefault: true,
  voiceId: "voice-1",
  speechModel: "",
  transcribe: true,
};
const eleven = {
  id: "cred-eleven",
  provider: "elevenlabs",
  hasKey: false,
  modelCredentialId: "b".repeat(64),
  isDefault: false,
  voiceId: "rachel",
  speechModel: "",
  transcribe: true,
};

function selects(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('[role="combobox"]')];
}

async function choose(trigger: HTMLElement | undefined, label: string) {
  if (!trigger) throw new Error("Missing select");
  await act(async () => trigger.click());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((entry) =>
    entry.textContent?.startsWith(label),
  );
  if (!option) throw new Error(`Missing option ${label}`);
  await act(async () => option.click());
}

const grantedFish = { id: "a".repeat(64), label: "Voce Grafica" };
const grantedEleven = { id: "b".repeat(64), label: "Voce Vendite" };
const fishEntry = {
  id: "fish-audio",
  name: "Fish Audio",
  description: "",
  transcribe: true,
  modelConnections: [grantedFish],
};
const elevenEntry = {
  id: "elevenlabs",
  name: "ElevenLabs",
  description: "",
  transcribe: true,
  modelConnections: [grantedEleven],
};
const oldServer = {
  id: "openai-compatible",
  name: "Self-hosted",
  description: "",
  transcribe: true,
  freeformVoice: true,
  speechModels: true,
  modelSignIn: "Collega conto personale",
};
const oldCredential = {
  id: "precedente",
  provider: oldServer.id,
  hasKey: true,
  endpoint: "https://prima.invalid",
  sttEndpoint: "https://trascrizione.invalid",
  sttModel: "modello privato",
  transcriptionVocabulary: "vocabolario privato",
  voiceId: "voce privata",
};

function noPersonalVoice(container: HTMLElement) {
  expect(container.textContent).toContain("Il servizio vocale lo configura l’azienda");
  for (const text of [
    "Collega conto personale",
    "Or paste an API key",
    "Replace key",
    "Server URL",
    "Transcription server URL",
    "Speech model",
    "Transcription model",
    "Transcription vocabulary",
    "vocabolario privato",
    "modello privato",
    "voce privata",
  ])
    expect(container.textContent).not.toContain(text);
  expect(container.querySelector('input[type="password"]')).toBeNull();
  expect(models.beginOAuth).not.toHaveBeenCalled();
  expect(voice.setSpeechModel).not.toHaveBeenCalled();
}

it.each([
  ["a saved key", { hasKey: true }],
  ["a keyless remote endpoint", { hasKey: false }],
  ["a private subscription", { hasKey: false, modelCredentialId: "personale" }],
  ["an old speech address", { endpoint: "https://seconda.invalid" }],
  ["an old transcription address", { sttEndpoint: "https://seconda.invalid" }],
  ["a saved transcription key", { hasSttKey: true }],
  ["a saved speech model", { speechModel: "modello privato" }],
  ["saved suggestions", { transcriptionVocabulary: "vocabolario privato" }],
])(
  "keeps %s private on opening, on a cached revisit and after the provider changes",
  async (_label, overrides) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    voice.connect.mockReset();
    voice.setSpeechModel.mockReset();
    models.beginOAuth.mockReset();
    voice.catalog.mockReset().mockResolvedValue([oldServer, elevenEntry]);
    voice.credentials.mockReset().mockResolvedValue([{ ...oldCredential, ...overrides }, eleven]);
    voice.status.mockReset().mockResolvedValue({ ready: true, provider: oldServer.id });
    voice.voices.mockReset().mockResolvedValue([{ id: "rachel", label: "Rachel" }]);
    const client = new QueryClient();
    const container = document.createElement("div");
    document.body.append(container);
    let root = createRoot(container);
    const render = () =>
      act(async () =>
        root.render(
          withQueries(
            <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
            client,
          ),
        ),
      );
    try {
      await render();
      noPersonalVoice(container);
      expect(container.textContent).toContain("Rachel");
      expect(voice.voices.mock.calls.map(([args]) => args.provider)).toEqual(["elevenlabs"]);
      await act(async () => root.unmount());
      let release!: () => void;
      voice.catalog.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve([oldServer, fishEntry]);
          }),
      );
      voice.credentials.mockResolvedValue([
        { ...oldCredential, endpoint: "https://seconda.invalid" },
        fish,
      ]);
      voice.voices.mockResolvedValue([{ id: "voice-1", label: "Aria" }]);
      root = createRoot(container);
      await render();
      noPersonalVoice(container);
      await act(async () => release());
      noPersonalVoice(container);
      expect(container.textContent).toContain("Aria");
      expect(container.textContent).not.toContain("Rachel");
      expect(voice.connect).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
      vi.unstubAllGlobals();
    }
  },
);

it.each([null, "space-edited"])("plays a sample for the bound space %s", async (spaceId) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  speak.mockClear();
  voice.catalog.mockResolvedValue([fishEntry]);
  voice.credentials.mockResolvedValue([fish]);
  voice.status.mockResolvedValue({ ready: true, provider: fish.provider });
  voice.voices.mockResolvedValue([{ id: fish.voiceId, label: "Aria" }]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      const panel = <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />;
      root.render(
        withQueries(
          spaceId ? <SpaceRpcProvider spaceId={spaceId}>{panel}</SpaceRpcProvider> : panel,
        ),
      );
    });
    await act(async () => {
      [...container.querySelectorAll("button")]
        .find((button) => button.getAttribute("aria-label") === "Hear a sample")
        ?.click();
    });
    await vi.waitFor(() =>
      expect(speak).toHaveBeenCalledWith(
        "Hi, this is how I'll sound when I read replies out loud.",
        { spaceId, scope: "account" },
      ),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("does not play a sample during a call", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  speak.mockClear();
  activeCall.current = { phase: "speaking" };
  voice.catalog.mockResolvedValue([fishEntry]);
  voice.credentials.mockResolvedValue([fish]);
  voice.status.mockResolvedValue({ ready: true, provider: fish.provider });
  voice.voices.mockResolvedValue([{ id: fish.voiceId, label: "Aria" }]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      );
    });
    const sample = [...container.querySelectorAll("button")].find(
      (button) => button.getAttribute("aria-label") === "Hear a sample",
    );
    if (!sample) throw new Error("Missing sample button");
    expect(sample.disabled).toBe(true);
    await act(async () => sample.click());
    expect(speak).not.toHaveBeenCalled();
  } finally {
    activeCall.current = null;
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("shows the new saved voice when preferences change while the pane is open", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockResolvedValue([
    { id: "elevenlabs", name: "ElevenLabs", description: "", transcribe: true },
  ]);
  voice.credentials.mockResolvedValue([eleven]);
  voice.status.mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockResolvedValue([
    { id: "rachel", label: "Rachel" },
    { id: "sam", label: "Sam" },
  ]);
  const client = new QueryClient();
  const credentialsRead = spaceQueries(null, null).voice.credentials.queryOptions({
    input: { scope: "account" },
  });
  const otherReader = new QueryObserver(client, { ...credentialsRead, staleTime: Infinity });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    expect(container.textContent).toContain("Rachel");
    const unsubscribe = otherReader.subscribe(() => undefined);
    voice.credentials.mockResolvedValue([{ ...eleven, voiceId: "sam" }]);
    await act(async () => spaceChanged("preferences", client));
    unsubscribe();
    expect(container.textContent).toContain("Sam");
  } finally {
    otherReader.destroy();
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("removes old choices if a preference change cannot load its voice list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockResolvedValue([
    { id: "elevenlabs", name: "ElevenLabs", description: "", transcribe: true },
  ]);
  voice.credentials.mockResolvedValue([eleven]);
  voice.status.mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockResolvedValue([{ id: "rachel", label: "Old voice label" }]);
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    expect(container.textContent).toContain("Old voice label");
    voice.voices.mockRejectedValue(new Error("Voice list unavailable"));
    await act(async () => spaceChanged("preferences", client));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Voice list unavailable");
    expect(container.textContent).not.toContain("Old voice label");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("reloads speech model choices on a preference change", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockResolvedValue([
    {
      id: "elevenlabs",
      name: "ElevenLabs",
      transcribe: true,
      speechModel: true,
      speechModels: true,
    },
  ]);
  voice.credentials.mockResolvedValue([{ ...eleven, speechModel: "first" }]);
  voice.status.mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockResolvedValue([]);
  voice.models.mockReset().mockResolvedValueOnce([{ id: "first", label: "First model" }]);
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    expect(container.textContent).toContain("First model");
    voice.credentials.mockResolvedValue([{ ...eleven, speechModel: "second" }]);
    voice.models.mockResolvedValue([{ id: "second", label: "Second model" }]);
    await act(async () => spaceChanged("preferences", client));
    expect(voice.models).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Second model");
    expect(container.textContent).not.toContain("First model");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("reads again when preferences change during the opening read", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const older = deferred<(typeof eleven)[]>();
  voice.catalog.mockResolvedValue([
    { id: "elevenlabs", name: "ElevenLabs", description: "", transcribe: true },
  ]);
  voice.credentials
    .mockReturnValueOnce(older.promise)
    .mockResolvedValue([{ ...eleven, voiceId: "sam" }]);
  voice.status.mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockResolvedValue([
    { id: "rachel", label: "Rachel" },
    { id: "sam", label: "Sam" },
  ]);
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    expect(voice.credentials).toHaveBeenCalledTimes(1);
    await act(async () => spaceChanged("preferences", client));
    await act(async () => older.resolve([eleven]));
    expect(container.textContent).toContain("Sam");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("reopens with the cached providers and refreshes them in the background", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockReset().mockResolvedValue([elevenEntry]);
  voice.credentials.mockReset().mockResolvedValue([eleven]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockReset().mockResolvedValue([{ id: "rachel", label: "Rachel" }]);
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const mount = async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    return root;
  };
  try {
    const first = await mount();
    await vi.waitFor(() => expect(container.textContent).toContain("Rachel"));
    await act(async () => first.unmount());

    let releaseCatalog: () => void = () => undefined;
    voice.catalog.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseCatalog = () => resolve([elevenEntry]);
        }),
    );
    const second = await mount();
    expect(container.querySelector('[aria-label="Loading voice providers…"]')).toBeNull();
    expect(container.textContent).toContain("ElevenLabs");
    expect(container.textContent).toContain("Rachel");
    expect(voice.catalog).toHaveBeenCalledTimes(2);
    await act(async () => releaseCatalog());
    await act(async () => second.unmount());
  } finally {
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps the provider picked during a background refresh and only its voices", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const catalog = [fishEntry, elevenEntry];
  voice.catalog.mockReset().mockResolvedValue(catalog);
  voice.credentials.mockReset().mockResolvedValue([fish, eleven]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "fish-audio" });
  voice.voices
    .mockReset()
    .mockImplementation(async ({ provider }: { provider?: string }) =>
      provider === "elevenlabs"
        ? [{ id: "rachel", label: "Rachel" }]
        : [{ id: "voice-1", label: "Aria" }],
    );
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const mount = async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    return root;
  };
  try {
    const first = await mount();
    await vi.waitFor(() => expect(container.textContent).toContain("Aria"));
    await act(async () => first.unmount());

    let releaseCatalog: () => void = () => undefined;
    voice.catalog.mockImplementationOnce(
      () => new Promise((resolve) => (releaseCatalog = () => resolve(catalog))),
    );
    const second = await mount();
    await choose(selects(container)[0], "ElevenLabs");
    await vi.waitFor(() => expect(container.textContent).toContain("Rachel"));
    await act(async () => releaseCatalog());
    await act(async () => {
      await Promise.resolve();
    });
    expect(selects(container)[0]?.textContent).toContain("ElevenLabs");
    expect(container.textContent).toContain("Rachel");
    expect(container.textContent).not.toContain("Aria");
    await act(async () => second.unmount());
  } finally {
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("shows what a disconnect left, not a read sent before it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockReset().mockResolvedValue([elevenEntry]);
  voice.credentials.mockReset().mockResolvedValue([eleven]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockReset().mockResolvedValue([{ id: "rachel", label: "Rachel" }]);
  voice.disconnect.mockReset().mockResolvedValue(undefined);
  const client = new QueryClient();
  const container = document.createElement("div");
  document.body.append(container);
  const mount = async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        withQueries(
          <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
          client,
        ),
      );
    });
    return root;
  };
  try {
    const first = await mount();
    await vi.waitFor(() => expect(container.textContent).toContain("Rachel"));
    await act(async () => first.unmount());

    // The revisit's background read still says connected when the disconnect lands.
    let releaseStale: () => void = () => undefined;
    voice.credentials
      .mockImplementationOnce(
        () => new Promise((resolve) => (releaseStale = () => resolve([eleven]))),
      )
      .mockResolvedValue([]);
    const second = await mount();
    const disconnect = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Disconnect",
    );
    if (!disconnect) throw new Error("Missing disconnect button");
    await act(async () => disconnect.click());
    await act(async () => releaseStale());
    await vi.waitFor(() =>
      expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toContain(
        "Use Voce Vendite",
      ),
    );
    expect(voice.credentials).toHaveBeenCalledTimes(3);
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).not.toContain(
      "Disconnect",
    );
    await act(async () => second.unmount());
  } finally {
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("reports a disconnect as disconnected when the read after it fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockReset().mockResolvedValue([elevenEntry]);
  // The first read opens the form; the one after the disconnect fails.
  voice.credentials.mockReset().mockResolvedValueOnce([eleven]).mockRejectedValue({});
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "elevenlabs" });
  voice.voices.mockReset().mockResolvedValue([{ id: "rachel", label: "Rachel" }]);
  voice.disconnect.mockReset().mockResolvedValue(undefined);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      );
    });
    await vi.waitFor(() => expect(container.textContent).toContain("ElevenLabs (Connected)"));
    const disconnect = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Disconnect",
    );
    if (!disconnect) throw new Error("Missing disconnect button");
    await act(async () => disconnect.click());
    await vi.waitFor(() => expect(voice.credentials).toHaveBeenCalledTimes(2));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Could not load voice settings",
    );
    expect(container.textContent).not.toContain("(Connected)");
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toContain(
      "Use Voce Vendite",
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it.each(["account", "space"] as const)(
  "sends only the selected company's voice to %s and offers no personal connection",
  async (scope) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    voice.catalog.mockReset().mockResolvedValue([oldServer, fishEntry]);
    voice.credentials.mockReset().mockResolvedValue([oldCredential, fish]);
    voice.status.mockReset().mockResolvedValue({ ready: true, provider: "fish-audio" });
    voice.voices.mockReset().mockResolvedValue([
      { id: "voice-1", label: "Aria" },
      { id: "voce-2", label: "Ada" },
    ]);
    voice.setVoice
      .mockReset()
      .mockResolvedValue({ ready: true, provider: "fish-audio", voiceId: "voce-2" });
    voice.connect.mockReset();
    voice.setSpeechModel.mockReset();
    models.beginOAuth.mockReset();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          withQueries(<VoiceSettingsOverlay embedded scope={scope} onClose={() => undefined} />),
        ),
      );
      await choose(selects(container).at(-1), "Ada");
      expect(voice.setVoice).toHaveBeenCalledWith({
        scope,
        provider: "fish-audio",
        voiceId: "voce-2",
      });
      noPersonalVoice(container);
      expect(voice.connect).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  },
);

it("picks a Space's own voice from the account's connections without managing them", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockReset().mockResolvedValue([fishEntry]);
  voice.credentials.mockReset().mockResolvedValue([fish]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "fish-audio" });
  voice.voices.mockReset().mockResolvedValue([
    { id: "voice-1", label: "Aria" },
    { id: "voice-2", label: "Bo" },
  ]);
  voice.setVoice.mockReset().mockResolvedValue({ ready: true, provider: "fish-audio" });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="space" onClose={() => undefined} />),
      );
    });
    await vi.waitFor(() =>
      expect(container.querySelector('[aria-label="Hear a sample"]')).not.toBeNull(),
    );
    expect(voice.credentials).toHaveBeenCalledWith({ scope: "space" }, expect.anything());
    expect(voice.status).toHaveBeenCalledWith({ scope: "space" }, expect.anything());
    // The connection itself belongs to the account.
    expect(container.querySelector('input[type="password"]')).toBeNull();
    const buttons = [...container.querySelectorAll("button")].map((item) => item.textContent);
    expect(buttons).not.toContain("Disconnect");
    expect(buttons).not.toContain("Replace key");

    await choose(selects(container)[1], "Bo");
    expect(voice.setVoice).toHaveBeenCalledWith({
      scope: "space",
      voiceId: "voice-2",
      provider: "fish-audio",
    });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("saves the typed voice of a granted server without allowing its address or model to change", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const allowed = {
    ...oldServer,
    modelSignIn: undefined,
    speechModels: false,
    modelConnections: [grantedFish],
  };
  voice.catalog.mockReset().mockResolvedValue([allowed]);
  voice.credentials
    .mockReset()
    .mockResolvedValue([{ ...fish, provider: allowed.id, voiceId: "prima" }]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: allowed.id });
  voice.voices.mockReset().mockResolvedValue([]);
  voice.setVoice
    .mockReset()
    .mockResolvedValue({ ready: true, provider: allowed.id, voiceId: "seconda" });
  voice.connect.mockReset();
  voice.setSpeechModel.mockReset();
  models.beginOAuth.mockReset();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      ),
    );
    const field = container.querySelector<HTMLInputElement>("input[list]")!;
    expect(field.value).toBe("prima");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        field,
        "seconda",
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      field.focus();
      field.blur();
    });
    expect(voice.setVoice).toHaveBeenCalledWith({
      scope: "account",
      provider: allowed.id,
      voiceId: "seconda",
    });
    noPersonalVoice(container);
    expect(voice.connect).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("connects a keyless provider without asking for a key", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  voice.catalog.mockResolvedValue([
    { id: "macos", name: "Server (Mac)", description: "", transcribe: false, keyless: true },
  ]);
  voice.credentials.mockResolvedValue([]);
  voice.status.mockResolvedValue({
    configured: false,
    ready: false,
    transcribe: false,
    provider: null,
    voiceId: "",
  });
  voice.connect.mockClear().mockResolvedValue({ ...fish, provider: "macos", hasKey: false });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      );
    });
    expect(container.textContent).not.toContain("API key");
    const connect = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Attiva la voce locale",
    );
    expect(connect?.disabled).toBe(false);
    await act(async () => connect!.click());
    expect(voice.connect).toHaveBeenCalledWith(
      expect.objectContaining({ provider: "macos", apiKey: "" }),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it.each(["account", "space"] as const)(
  "activates a connected keyless provider with one voice in %s settings",
  async (scope) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    voice.catalog.mockResolvedValue([
      fishEntry,
      { id: "macos", name: "Server (Mac)", description: "", transcribe: false, keyless: true },
    ]);
    voice.credentials.mockResolvedValue([
      fish,
      { ...eleven, id: "cred-macos", provider: "macos", voiceId: "Albert", transcribe: false },
    ]);
    voice.status.mockResolvedValue({ ready: true, provider: "fish-audio", voiceId: "voice-1" });
    voice.voices.mockResolvedValue([{ id: "Albert", label: "Albert" }]);
    const saved = { ready: true, provider: "macos", voiceId: "Albert" };
    voice.setVoice.mockClear().mockResolvedValue(saved);
    const client = new QueryClient();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          withQueries(
            <VoiceSettingsOverlay embedded scope={scope} onClose={() => undefined} />,
            client,
          ),
        );
      });
      await choose(selects(container)[0], "Server (Mac)");
      expect(voice.setVoice).toHaveBeenCalledExactlyOnceWith({
        scope,
        provider: "macos",
        voiceId: "Albert",
      });
      expect(container.textContent).not.toContain("API key");
      expect(container.textContent).not.toContain("Replace key");
      expect(selects(container).some((select) => select.textContent === "Albert")).toBe(true);
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
      vi.unstubAllGlobals();
    }
  },
);

describe("a cached server address cannot receive personal speech or transcription keys", () => {
  it.each(["while a company grant is being selected", "during the opening read"])(
    "ignores an address replacement %s",
    async (phase) => {
      vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
      voice.connect.mockReset();
      voice.setSpeechModel.mockReset();
      models.beginOAuth.mockReset();
      const secure = { ...oldServer, modelConnections: [grantedFish, grantedEleven] };
      const saved = { ...fish, provider: oldServer.id, voiceId: "voce aziendale" };
      voice.catalog.mockReset().mockResolvedValue([secure]);
      voice.credentials.mockReset().mockResolvedValue([saved, oldCredential]);
      voice.status.mockReset().mockResolvedValue({ ready: true, provider: oldServer.id });
      voice.voices
        .mockReset()
        .mockResolvedValue([{ id: "voce aziendale", label: "Voce verificata" }]);
      const client = new QueryClient();
      const container = document.createElement("div");
      document.body.append(container);
      let root = createRoot(container);
      const render = () =>
        act(async () =>
          root.render(
            withQueries(
              <VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />,
              client,
            ),
          ),
        );
      try {
        await render();
        noPersonalVoice(container);
        let release!: () => void;
        if (phase === "during the opening read") {
          await act(async () => root.unmount());
          voice.credentials.mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                release = () =>
                  resolve([{ ...oldCredential, endpoint: "https://seconda.invalid" }, saved]);
              }),
          );
          root = createRoot(container);
          await render();
        } else {
          voice.connect.mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                release = () => resolve({ ...saved, modelCredentialId: grantedEleven.id });
              }),
          );
          voice.credentials.mockResolvedValue([
            { ...oldCredential, endpoint: "https://seconda.invalid" },
            { ...saved, modelCredentialId: grantedEleven.id },
          ]);
          const select = [...container.querySelectorAll("button")].find(
            (b) => b.textContent === "Use Voce Vendite",
          )!;
          await act(async () => select.click());
          expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ apiKey: "", modelCredentialId: grantedEleven.id }),
          );
        }
        noPersonalVoice(container);
        await act(async () => release());
        noPersonalVoice(container);
        for (const [request] of voice.connect.mock.calls) {
          expect(request).not.toHaveProperty("baseUrl");
          expect(request).not.toHaveProperty("sttApiKey");
          expect(request).not.toHaveProperty("sttBaseUrl");
        }
        expect(container.textContent).toContain("Voce verificata");
      } finally {
        await act(async () => root.unmount());
        container.remove();
        client.clear();
        vi.unstubAllGlobals();
      }
    },
  );
});
