// @vitest-environment jsdom

import { deferred, flush } from "@rakazo/core/test-async";
import type * as UiWeb from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

const voice = vi.hoisted(() => ({
  catalog: vi.fn(),
  credentials: vi.fn(),
  status: vi.fn(),
  voices: vi.fn(),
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
  const {
    buttonVariants,
    Disclosure,
    Label,
    OptionSelect,
    Stepper,
    Switch,
    SwitchField,
    useCopyText,
  } = await importOriginal<typeof UiWeb>();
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
    buttonVariants,
    Disclosure,
    Field: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    FieldLabel: ({ children, htmlFor }: { children?: ReactNode; htmlFor?: string }) => (
      <label htmlFor={htmlFor}>{children}</label>
    ),
    Input: (props: ComponentProps<"input">) => <input {...props} />,
    OptionSelect,
    Stepper,
    Switch,
    SwitchField,
    Label,
    useCopyText,
  };
});

import { VoiceSettingsOverlay } from "./VoiceSettingsOverlay";

function withQueries(ui: ReactNode, client = new QueryClient()) {
  client.setDefaultOptions({ queries: { retry: false } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

const fish = {
  id: "cred-fish",
  provider: "fish-audio",
  hasKey: true,
  isDefault: true,
  voiceId: "voice-1",
  speechModel: "",
  transcribe: true,
};

describe("selecting a named company voice model", () => {
  const xai = { id: "xai", name: "xAI", description: "", transcribe: true };
  const linkedCredential = {
    ...fish,
    provider: "xai",
    voiceId: "eve",
    hasKey: false,
    modelCredentialId: "a".repeat(64),
  };
  const button = (container: HTMLElement, text: string) =>
    [...container.querySelectorAll("button")].find((entry) => entry.textContent === text);
  const click = async (target: HTMLElement | undefined) => {
    if (!target) throw new Error("Missing button");
    await act(async () => target.click());
  };

  async function open(catalogEntry: object, credentials: object[] = []) {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    voice.catalog.mockReset().mockResolvedValue([catalogEntry]);
    voice.credentials.mockReset().mockResolvedValue(credentials);
    voice.status.mockReset().mockResolvedValue({
      configured: credentials.length > 0,
      ready: credentials.length > 0,
      transcribe: false,
      provider: credentials.length ? "xai" : null,
      voiceId: "",
    });
    voice.voices.mockReset().mockResolvedValue([{ id: "eve", label: "Eve" }]);
    voice.connect.mockReset().mockImplementation(async (input: { modelCredentialId: string }) => ({
      ...linkedCredential,
      modelCredentialId: input.modelCredentialId,
    }));
    models.beginOAuth.mockReset();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        withQueries(<VoiceSettingsOverlay embedded scope="account" onClose={() => undefined} />),
      );
    });
    await act(async () => {
      await flush();
    });
    return {
      container,
      async close() {
        await act(async () => root.unmount());
        container.remove();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
      },
    };
  }

  it("connects through the company's named model", async () => {
    const { container, close } = await open({
      ...xai,
      modelConnections: [{ id: "a".repeat(64), label: "SuperGrok" }],
    });
    try {
      // The server lists the linked connection from now on.
      voice.credentials.mockResolvedValue([linkedCredential]);
      await click(button(container, "Use SuperGrok"));
      expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          scope: "account",
          provider: "xai",
          apiKey: "",
          modelCredentialId: "a".repeat(64),
        }),
      );
      await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith("Connected xAI."));
      // Linked: the connection is all there is; no key to show or replace.
      expect(button(container, "Use SuperGrok")).toBeUndefined();
      expect(button(container, "Disconnect")).toBeTruthy();
    } finally {
      await close();
    }
  });

  it("connects through whichever of several model connections is chosen", async () => {
    const { container, close } = await open({
      ...xai,
      modelConnections: [
        { id: "a".repeat(64), label: "SuperGrok" },
        { id: "b".repeat(64), label: "Work xAI" },
      ],
    });
    try {
      expect(button(container, "Use SuperGrok")).toBeTruthy();
      await click(button(container, "Use Work xAI"));
      expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ apiKey: "", modelCredentialId: "b".repeat(64) }),
      );
    } finally {
      await close();
    }
  });

  it.each([
    [
      "a cached personal link",
      { modelConnections: [{ id: "cred-model-1", label: "Personal account" }] },
    ],
    ["a new personal sign-in", { modelSignIn: "Sign in with xAI" }],
    ["an unavailable personal sign-in", { modelSignIn: "Sign in", modelConnections: [] }],
    ["an old key pane", {}],
    [
      "a stored self-hosted endpoint",
      { id: "openai-compatible", name: "Self-hosted", modelSignIn: "Connect" },
    ],
  ] as const)(
    "keeps %s unavailable and names the company as the administrator",
    async (_label, extra) => {
      const { container, close } = await open({ ...xai, ...extra }, [
        { ...linkedCredential, hasKey: true, modelCredentialId: undefined },
      ]);
      try {
        expect(container.textContent).toContain("Il servizio vocale lo configura l’azienda");
        expect(container.querySelector('input[type="password"]')).toBeNull();
        expect(container.textContent).not.toContain("Personal account");
        for (const unavailable of [
          "Connect",
          "Replace key",
          "Or paste an API key",
          "Sign in",
          "Sign in with xAI",
        ])
          expect(button(container, unavailable)).toBeUndefined();
        expect(models.beginOAuth).not.toHaveBeenCalled();
        expect(voice.connect).not.toHaveBeenCalled();
      } finally {
        await close();
      }
    },
  );
  it("can select the company model when a stale personal subscription is still cached", async () => {
    const { container, close } = await open(
      {
        ...xai,
        modelSignIn: "Sign in",
        modelConnections: [
          { id: "old-personal", label: "Personal account" },
          { id: "b".repeat(64), label: "Company xAI" },
        ],
      },
      [{ ...linkedCredential, modelCredentialId: "old-personal" }],
    );
    try {
      expect(button(container, "Use Personal account")).toBeUndefined();
      await click(button(container, "Use Company xAI"));
      expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ apiKey: "", modelCredentialId: "b".repeat(64) }),
      );
      expect(models.beginOAuth).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });
  it("links voice again once the model connection it used is gone", async () => {
    const { container, close } = await open(
      { ...xai, modelConnections: [{ id: "b".repeat(64), label: "SuperGrok" }] },
      [{ ...linkedCredential, modelCredentialId: "cred-gone" }],
    );
    try {
      voice.credentials.mockResolvedValue([
        { ...linkedCredential, modelCredentialId: "b".repeat(64) },
      ]);
      await click(button(container, "Use SuperGrok"));
      expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ provider: "xai", apiKey: "", modelCredentialId: "b".repeat(64) }),
      );
      expect(button(container, "Disconnect")).toBeTruthy();
    } finally {
      await close();
    }
  });

  it("moves a working link to another granted company model", async () => {
    const { container, close } = await open(
      {
        ...xai,
        modelConnections: [
          { id: "a".repeat(64), label: "xAI" },
          { id: "b".repeat(64), label: "xAI 2" },
        ],
      },
      [{ ...linkedCredential, modelCredentialId: "a".repeat(64) }],
    );
    try {
      expect(button(container, "Use xAI")).toBeUndefined();
      expect(button(container, "Or paste an API key")).toBeUndefined();
      await click(button(container, "Use xAI 2"));
      expect(voice.connect).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ provider: "xai", apiKey: "", modelCredentialId: "b".repeat(64) }),
      );
    } finally {
      await close();
    }
  });

  it("disables a second choice while the first named connection is being saved", async () => {
    const { container, close } = await open({
      ...xai,
      modelConnections: [
        { id: "a".repeat(64), label: "A" },
        { id: "b".repeat(64), label: "B" },
      ],
    });
    const pending = deferred<typeof linkedCredential>();
    voice.connect.mockReturnValue(pending.promise);
    try {
      await click(button(container, "Use A"));
      expect(button(container, "Use B")?.disabled).toBe(true);
      await click(button(container, "Use B"));
      expect(voice.connect).toHaveBeenCalledTimes(1);
      await act(async () => pending.resolve(linkedCredential));
    } finally {
      await close();
    }
  });
  it("offers only Disconnect once linked to the model connection", async () => {
    const { container, close } = await open(
      { ...xai, modelConnections: [{ id: "a".repeat(64), label: "SuperGrok" }] },
      [linkedCredential],
    );
    try {
      expect(container.textContent).not.toContain("API key");
      expect(button(container, "Use SuperGrok")).toBeUndefined();
      expect(button(container, "Replace key")).toBeUndefined();
      expect(button(container, "Connect")).toBeUndefined();
      expect(button(container, "Disconnect")).toBeTruthy();
    } finally {
      await close();
    }
  });
});
