// @vitest-environment jsdom

import type * as UiWeb from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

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

const { speak, activeCall } = vi.hoisted(() => ({
  speak: vi.fn(async () => undefined),
  activeCall: { current: null as { phase: string } | null },
}));
vi.mock("../../lib/calls/tts.js", () => ({ speaker: { speak, state: {} } }));
vi.mock("../../lib/calls/call-session", () => ({ useCallSession: () => activeCall.current }));
vi.mock("../../lib/query/rpc", () => ({
  rpc: { voice },
  rpcForSpace: () => ({ voice }),
  createSpaceRpc: () => ({ voice }),
  selectedSpaceId: () => null,
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((v, p, i) => v + p + (values[i] ?? ""), "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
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
    Field: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    FieldLabel: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
      <label htmlFor={htmlFor}>{children}</label>
    ),
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    Disclosure,
    OptionSelect,
    Switch,
    SwitchField,
    Label,
    useCopyText,
  };
});

import { VoiceSettingsOverlay } from "./VoiceSettingsOverlay";

const fish = {
  id: "cred-fish",
  provider: "fish-audio",
  hasKey: true,
  isDefault: true,
  voiceId: "voice-1",
  speechModel: "",
  transcribe: true,
};

function speechModelInput(container: HTMLElement): HTMLInputElement | undefined {
  return [...container.querySelectorAll("input")].find((input) => {
    const label = container.querySelector(`label[for="${input.id}"]`);
    return label?.textContent === "Speech model";
  });
}

function withQueries(ui: ReactNode, client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

it("changes between two named company speech models and loads the voices for the selected model", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const a = {
    ...fish,
    provider: "openrouter",
    hasKey: false,
    modelCredentialId: "a".repeat(64),
    voiceId: "alloy",
    speechModel: "openai/gpt-4o-mini-tts-2025-12-15",
  };
  const b = {
    ...a,
    modelCredentialId: "b".repeat(64),
    voiceId: "en_paul",
    speechModel: "mistralai/voxtral-mini-tts-2603",
  };
  let saved = a;
  voice.catalog.mockReset().mockResolvedValue([
    {
      id: "openrouter",
      name: "OpenRouter",
      description: "",
      transcribe: true,
      modelConnections: [
        { id: a.modelCredentialId, label: "OpenAI: GPT-4o Mini TTS" },
        { id: b.modelCredentialId, label: "Mistral: Voxtral" },
      ],
    },
  ]);
  voice.credentials.mockReset().mockImplementation(async () => [saved]);
  voice.status.mockReset().mockResolvedValue({ ready: true, provider: "openrouter" });
  voice.voices.mockReset().mockImplementation(async () =>
    saved.modelCredentialId === a.modelCredentialId
      ? [
          { id: "alloy", label: "alloy" },
          { id: "nova", label: "nova" },
        ]
      : [{ id: "en_paul", label: "en_paul" }],
  );
  voice.connect.mockReset().mockImplementation(async () => {
    saved = b;
    return b;
  });
  voice.setVoice.mockReset().mockImplementation(async () => {
    saved = { ...a, voiceId: "nova" };
    return { ready: true, provider: "openrouter" };
  });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () =>
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      ),
    );
    const selects = () => [...container.querySelectorAll<HTMLElement>('[role="combobox"]')];
    await vi.waitFor(() => expect(selects()[1]?.textContent).toContain("alloy"));
    expect(speechModelInput(container)).toBeUndefined();
    await act(async () => selects()[1]!.click());
    await act(async () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((o) => o.textContent === "nova")!
        .click(),
    );
    expect(voice.setVoice).toHaveBeenCalledWith({
      scope: "account",
      provider: "openrouter",
      voiceId: "nova",
    });
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((btn) => btn.textContent === "Use Mistral: Voxtral")!
        .click(),
    );
    expect(voice.connect).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "account",
        provider: "openrouter",
        modelCredentialId: b.modelCredentialId,
        apiKey: "",
      }),
    );
    expect(voice.setSpeechModel).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(selects()[1]?.textContent).toContain("en_paul"));
    expect(voice.setVoice).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
