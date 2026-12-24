// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { Bot, ComputerProposal, ComputerStatus } from "@rakazo/contracts";
import type { ComponentProps } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@rakazo/ui-web", () => ({
  BotAvatar: () => null,
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
  Collapsible: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  CollapsibleContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  CollapsibleTrigger: ({ children }: { children?: React.ReactNode }) => (
    <button type="button">{children}</button>
  ),
  DropdownMenu: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
  DropdownMenuTrigger: ({
    children,
    ...props
  }: ComponentProps<"button"> & { render?: React.ReactNode }) => (
    <button type="button" aria-label={props["aria-label"]}>
      {children}
    </button>
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  Textarea: (props: ComponentProps<"textarea">) => <textarea {...props} />,
  cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" "),
}));
vi.mock("../../../components/computers/SaveScreenshotButton", () => ({
  SaveScreenshotButton: () => null,
}));
vi.mock("../../../components/teach/TeachCaptureOverlay", () => ({
  TeachCaptureOverlay: () => null,
}));
vi.mock("../../../components/teach/TeachComputerOverlay", () => ({
  TeachComputerOverlayControl: () => null,
}));
vi.mock("../../../components/teach/TeachRecordingChrome", () => ({
  TeachRecordingChrome: () => null,
  TeachStopButton: () => null,
}));

import { AskCard } from "../../../components/messages/AskCard";
import { ComputerOverlay } from "./computer-overlay";
import { ComputerPanel } from "./computer-panel";
import { SecondfireProposalPanel } from "./secondfire-proposal-panel";

let container: HTMLDivElement;
let root: Root;

const bot = { id: "bot-1", name: "Ada", color: "ink", status: "running" } as Bot;
const viewUrl = "/novnc/session/view/9999999999999.sample/embed.html";

const proposalOne: ComputerProposal = {
  approvalEffectId: "eff-1",
  runId: "run-1",
  threadId: "thread-1",
  messageId: "msg-1",
  text: "Apri la pagina example.com",
};

const proposalTwo: ComputerProposal = {
  approvalEffectId: "eff-2",
  runId: "run-1",
  threadId: "thread-1",
  messageId: "msg-2",
  text: "Clicca su Invia",
};

function makeComputer(overrides: Partial<ComputerStatus> = {}): ComputerStatus {
  return {
    botId: "bot-1",
    computerId: "computer-1",
    mode: "team",
    kind: "docker",
    state: "running",
    controlHolder: "none",
    controlBotId: null,
    takeoverRequested: false,
    screenAvailable: true,
    screenWidth: 1280,
    screenHeight: 800,
    homeRevision: "rev-1",
    busyBotName: "Ada",
    canUpdate: false,
    terminalAvailable: false,
    commandPreviewLab: true,
    ...overrides,
  };
}

const IT_MESSAGES = {
  ZjOawn: "Azione proposta",
  N0ARH1: "Proposta annullata",
  "8x7Ln9": "Stop",
  "H-LZ9l": "Conferma",
  N6oHir: "Aspetta te",
  "w/5f6D": "Mostra tutto",
  m5w0Q0: "Compatta",
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  i18n.loadAndActivate({ locale: "it", messages: IT_MESSAGES });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  i18n.activate("en");
});

describe("Secondfire Freefall proposal UI on web", () => {
  it("binds the login summary and its one answer to the same chat card", async () => {
    i18n.loadAndActivate({ locale: "en", messages: {} });
    const onAnswer = vi.fn(async () => {});
    const detail =
      "https://login.example.test/session\nTest account\n••••\nAccedi\nDemo\nhttps://login.example.test/login";
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <AskCard
            block={{
              kind: "ask",
              computerProposal: true,
              approvalEffectId: "login",
              loginUsername: "test@example.test",
              text: "Open the site and sign in?",
              detail,
              engineExpiresAt: Date.now() + 600000,
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                { id: "deny", label: "Stop" },
              ],
            }}
            canAnswer
            canDismiss={false}
            onAnswer={onAnswer}
            onDismiss={async () => undefined}
          />
        </I18nProvider>,
      ),
    );
    for (const value of detail.replace("••••", "test@example.test").split("\n"))
      expect(container.textContent).toContain(value);
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Open and sign in", "Stop"]);
    await act(async () => buttons[0]!.click());
    expect(onAnswer.mock.calls).toEqual([["allow"]]);
  });

  it("explains the required private setting without offering stale actions", async () => {
    i18n.loadAndActivate({ locale: "en", messages: {} });
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <SecondfireProposalPanel
            botId={bot.id}
            computer={makeComputer({
              controlHolder: "bot",
              controlBotId: "other",
              freefallUnavailable: "private_required",
              pendingProposal: { ...proposalOne, engineExpiresAt: Date.now() + 60_000 },
            })}
            computerOpen={false}
            onAnswerProposal={vi.fn()}
          />
        </I18nProvider>,
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Private per bot");
    expect(container.textContent).not.toContain(proposalOne.text);
    expect(container.querySelector("[data-command-action]")).toBeNull();
  });

  it.each([true, false])(
    "waits for the server after a single engine answer (received %s)",
    async (received) => {
      i18n.loadAndActivate({ locale: "en", messages: {} });
      const onAnswerProposal = vi.fn(async () => {
        if (!received) throw new Error("Disconnected");
      });
      const pendingProposal = {
        ...proposalOne,
        engineExpiresAt: Date.now() + 60_000,
        detail: "Officina Luna\nD14\nhttps://records.example.test\nApri scheda D14",
      };
      const render = async (update: Partial<ComputerStatus>) => {
        await act(async () =>
          root.render(
            <I18nProvider i18n={i18n}>
              <SecondfireProposalPanel
                botId={bot.id}
                computer={makeComputer({ controlHolder: "bot", controlBotId: bot.id, ...update })}
                computerOpen={false}
                onAnswerProposal={onAnswerProposal}
              />
            </I18nProvider>,
          ),
        );
      };
      await render({ pendingProposal });
      expect(container.textContent).toContain(
        "Officina Luna\nDocument D14\nhttps://records.example.test\nButton “Apri scheda D14”",
      );
      const button = container.querySelector<HTMLButtonElement>('[data-command-action="confirm"]')!;
      await act(async () => {
        button.click();
        button.click();
      });
      await render({ pendingProposal });
      expect(onAnswerProposal.mock.calls).toEqual([[pendingProposal, "allow"]]);
      expect(container.querySelector("[data-command-action]")).toBeNull();
      expect(container.textContent).toContain(
        received ? "Checking the result" : "Reply unverified",
      );
      const text = "Record D14 for Officina Luna opened and verified.";
      await render({
        freefallStatus: {
          state: "verified",
          effectId: proposalOne.approvalEffectId,
          company: "Officina Luna",
          record: "D14",
        },
      });
      expect(container.textContent).toBe(text);
    },
  );

  it("shows the bot proposal in ComputerOverlay even while the bot is working, supports Confirm/Stop, keeps Stop across frame renewals, and resets on bot switch", async () => {
    const onAnswerProposal = vi.fn(async () => undefined);
    const renderOverlay = async (
      overrides: Partial<ComponentProps<typeof ComputerOverlay>> = {},
    ) => {
      await act(async () => {
        root.render(
          <I18nProvider i18n={i18n}>
            <ComputerOverlay
              bot={bot}
              computer={makeComputer({ pendingProposal: proposalOne })}
              computerViewport={null}
              recordingSkill={null}
              teachBusy={false}
              hasControl={false}
              composerRunning={true}
              stopping={false}
              booting={false}
              sendError={null}
              embeddedScreenUrl={viewUrl}
              screenFrameKey="0:0"
              screenFrameRef={() => {}}
              computerScreenError={null}
              computerBooting={null}
              onStopTeaching={() => {}}
              onStopRun={() => {}}
              onRelease={async () => {}}
              onTakeControl={() => {}}
              onAnswerProposal={onAnswerProposal}
              onStart={() => {}}
              onRefreshTeaching={async () => {}}
              onClose={() => {}}
              {...overrides}
            />
          </I18nProvider>,
        );
      });
    };

    await renderOverlay();
    const bar = () => document.querySelector<HTMLElement>("[data-command-preview]");
    expect(bar()?.dataset.commandPreview).toBe("proposed");
    expect(bar()?.textContent).toContain("Azione proposta");
    expect(bar()?.textContent).toContain("Apri la pagina example.com");
    const confirmBtn = () =>
      bar()?.querySelector<HTMLButtonElement>('[data-command-action="confirm"]');
    const stopBtn = () => bar()?.querySelector<HTMLButtonElement>('[data-command-action="stop"]');
    expect(confirmBtn()?.textContent).toContain("Conferma");
    expect(stopBtn()?.textContent).toContain("Stop");

    // Clicking Confirm answers allow.
    await act(async () => {
      confirmBtn()!.click();
      await Promise.resolve();
    });
    expect(onAnswerProposal).toHaveBeenCalledWith(proposalOne, "allow");

    // Clicking Stop answers deny and shows "Proposta annullata".
    await act(async () => {
      stopBtn()!.click();
      await Promise.resolve();
    });
    expect(onAnswerProposal).toHaveBeenCalledWith(proposalOne, "deny");
    expect(bar()?.dataset.commandPreview).toBe("stopped");
    expect(bar()?.textContent).toContain("Proposta annullata");

    // Frame renewal and cleared pendingProposal keep "Proposta annullata" on the same bot.
    await renderOverlay({
      computer: makeComputer({ pendingProposal: undefined }),
      screenFrameKey: "0:1",
    });
    expect(bar()?.dataset.commandPreview).toBe("stopped");
    expect(bar()?.textContent).toContain("Proposta annullata");

    // A newer proposal replaces the previous stopped notice.
    await renderOverlay({
      computer: makeComputer({ pendingProposal: proposalTwo }),
      screenFrameKey: "0:2",
    });
    expect(bar()?.dataset.commandPreview).toBe("proposed");
    expect(bar()?.textContent).toContain("Clicca su Invia");

    // Stop again, then switch bot -> resets cleanly.
    await act(async () => {
      stopBtn()!.click();
      await Promise.resolve();
    });
    expect(bar()?.dataset.commandPreview).toBe("stopped");
    await renderOverlay({
      bot: { id: "bot-2", name: "Grace", color: "ink", status: "running" } as Bot,
      computer: makeComputer({ botId: "bot-2", pendingProposal: undefined }),
    });
    expect(bar()).toBeNull();
  });

  it("shows the pending proposal under the side ComputerPanel preview and hides it when opened full-screen", async () => {
    const onAnswerProposal = vi.fn(async () => undefined);
    const renderPanel = async (computerOpen: boolean) => {
      await act(async () => {
        root.render(
          <I18nProvider i18n={i18n}>
            <ComputerPanel
              bot={bot}
              computer={makeComputer({ pendingProposal: proposalOne })}
              computerOpen={computerOpen}
              embeddedScreenUrl={viewUrl}
              screenFrameRef={() => {}}
              computerScreenError={null}
              computerBooting={null}
              booting={false}
              showingRecoveryHint={false}
              showComputerRecoveryHint={false}
              onRecovered={() => {}}
              onRecoveryDismissed={() => {}}
              onOpen={() => {}}
              onAnswerProposal={onAnswerProposal}
            />
          </I18nProvider>,
        );
      });
    };

    await renderPanel(false);
    const strip = container.querySelector<HTMLElement>('[data-testid="computer-panel-proposal"]');
    expect(strip?.textContent).toContain("Apri la pagina example.com");
    await act(async () => {
      strip?.querySelector<HTMLButtonElement>('[data-command-action="confirm"]')?.click();
      await Promise.resolve();
    });
    expect(onAnswerProposal).toHaveBeenCalledWith(proposalOne, "allow");

    await renderPanel(true);
    expect(container.querySelector('[data-testid="computer-panel-proposal"]')).toBeNull();
  });

  it("renders full multi-line proposal details without truncation and supports desktop bot computers", async () => {
    const longDetail = [
      "Percorso: notes/report.txt",
      "Riga 1 del contenuto",
      "Riga 2 del contenuto",
      "Riga 3 del contenuto",
      "Riga 4 del contenuto",
      "Riga 5 finale completa",
    ].join("\n");
    const longProposal: ComputerProposal = {
      approvalEffectId: "eff-long",
      runId: "run-1",
      threadId: "thread-1",
      messageId: "msg-long",
      text: "Salva il file report.txt",
      detail: longDetail,
      detailFormat: "code",
    };

    await act(async () => {
      root.render(
        <I18nProvider i18n={i18n}>
          <ComputerPanel
            bot={bot}
            computer={makeComputer({
              kind: "desktop",
              runsOnUserMachine: true,
              pendingProposal: longProposal,
            })}
            computerOpen={false}
            embeddedScreenUrl={null}
            screenFrameRef={() => {}}
            computerScreenError={null}
            computerBooting={null}
            booting={false}
            showingRecoveryHint={false}
            showComputerRecoveryHint={false}
            onRecovered={() => {}}
            onRecoveryDismissed={() => {}}
            onOpen={() => {}}
            onAnswerProposal={vi.fn(async () => undefined)}
          />
        </I18nProvider>,
      );
    });

    const detailEl = container.querySelector<HTMLElement>(
      '[data-testid="computer-proposal-detail"]',
    );
    expect(detailEl?.textContent).toBe(longDetail);
    const toggle = container.querySelector<HTMLButtonElement>("[data-proposal-detail-toggle]");
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    await act(async () => {
      toggle!.click();
    });
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  });

  it.each([
    ["with", [{ id: "always", label: "Always allow" }], 4],
    ["without", [], 3],
  ])("adds a scoped ten-minute choice locally %s Always allow", async (_, standing, count) => {
    const onAnswer = vi.fn(async () => undefined);
    await act(async () =>
      root.render(
        <I18nProvider i18n={i18n}>
          <AskCard
            block={{
              kind: "ask",
              computerProposal: true,
              approvalEffectId: "eff-timer",
              text: "Click",
              site: "https://example.test",
              temporaryTarget: "https://example.test",
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                ...standing,
                { id: "deny", label: "Stop" },
              ],
            }}
            canAnswer
            canDismiss={false}
            onAnswer={onAnswer}
            onDismiss={async () => undefined}
          />
        </I18nProvider>,
      ),
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons).toHaveLength(count);
    await act(async () => buttons[1]!.click());
    expect(onAnswer).toHaveBeenCalledWith("ten_minutes");
  });

  it("keeps the original two actions of a pending one-time proposal", async () => {
    const onAnswer = vi.fn(async () => undefined);
    await act(async () => {
      root.render(
        <I18nProvider i18n={i18n}>
          <AskCard
            block={{
              kind: "ask",
              approvalEffectId: "eff-1",
              computerProposal: true,
              text: "Apri il file",
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                { id: "deny", label: "Stop" },
              ],
            }}
            canAnswer={true}
            canDismiss={false}
            onAnswer={onAnswer}
            onDismiss={async () => undefined}
          />
        </I18nProvider>,
      );
    });

    expect(container.querySelector('[data-testid="computer-proposal-badge"]')?.textContent).toBe(
      "Aspetta te",
    );
    expect(container.textContent).toContain("Apri il file");
    const buttons = [...container.querySelectorAll("button")].map((b) => b.textContent);
    expect(buttons).toEqual(["Conferma", "Stop"]);
    await act(async () => {
      container.querySelectorAll("button")[1]!.click();
      await Promise.resolve();
    });
    expect(onAnswer).toHaveBeenCalledWith("deny");
  });

  it.each([
    [undefined, "Consenti sempre"],
    ["https://example.test:8443", "Consenti sempre su questo sito"],
  ] as const)("keeps the always answer when the proposal site is %s", async (site, label) => {
    i18n.loadAndActivate({
      locale: "it",
      messages: {
        "8x7Ln9": "Stop",
        "H-LZ9l": "Conferma",
        otZjA0: "Consenti sempre",
        _L1FO9: "Consenti sempre su questo sito",
        OJjbmD: "Consentito sempre",
        N6oHir: "Aspetta te",
      },
    });
    const onAnswer = vi.fn(async () => undefined);
    await act(async () => {
      root.render(
        <I18nProvider i18n={i18n}>
          <AskCard
            block={{
              kind: "ask",
              approvalEffectId: "eff-always",
              computerProposal: true,
              site,
              text: "Apri la pagina example.com",
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                { id: "always", label: "Always allow" },
                { id: "deny", label: "Stop" },
              ],
            }}
            canAnswer={true}
            canDismiss={false}
            onAnswer={onAnswer}
            onDismiss={async () => undefined}
          />
        </I18nProvider>,
      );
    });

    const buttons = [...container.querySelectorAll("button")].map((b) => b.textContent);
    expect(buttons).toEqual(["Conferma", label, "Stop"]);
    await act(async () => {
      container.querySelectorAll("button")[1]!.click();
      await Promise.resolve();
    });
    expect(onAnswer).toHaveBeenCalledWith("always");

    await act(async () => {
      root.render(
        <I18nProvider i18n={i18n}>
          <AskCard
            block={{
              kind: "ask",
              approvalEffectId: "eff-always",
              computerProposal: true,
              site,
              text: "Apri la pagina example.com",
              status: "answered",
              answer: "always",
              actions: [
                { id: "allow", label: "Confirm" },
                { id: "always", label: "Always allow" },
                { id: "deny", label: "Stop" },
              ],
            }}
            canAnswer={false}
            canDismiss={false}
            onAnswer={onAnswer}
            onDismiss={async () => undefined}
          />
        </I18nProvider>,
      );
    });
    expect(container.textContent).toContain("Consentito sempre");
  });
});
