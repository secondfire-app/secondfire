import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { commandPreview } from "@secondfire/chat-ui/command-preview";
import type { Bot, ComputerStatus } from "@secondfire/contracts";
import catalog from "@secondfire/i18n/secondfire-catalog";
import type { ComponentProps } from "react";
import { act } from "react";
import { expect, it, vi } from "vitest";
import type { ComputerOverlay } from "./computer-overlay";

type Props = Partial<ComponentProps<typeof ComputerOverlay>>;

export function testCommandLab(
  base: ComputerStatus,
  render: (props: Props) => Promise<unknown>,
  close: () => Promise<unknown>,
) {
  const computer: ComputerStatus = {
    ...base,
    kind: "fake",
    computerId: "computer-1",
    commandPreviewLab: true,
    screenAvailable: true,
  };
  const view = "/novnc/session/view/9999999999999.sample/embed.html";
  const control = view.replace("/view/", "/control/");
  const lab = () => document.querySelector<HTMLElement>("[data-command-preview]");
  const action = () => lab()?.querySelector("button");

  it("keeps the proposal and Stop out of the frame, transport and takeover path", async () => {
    vi.useFakeTimers();
    try {
      const request = vi.fn();
      const take = vi.fn();
      const stopRun = vi.fn();
      vi.stubGlobal("fetch", request);
      const props = { computer, embeddedScreenUrl: view, onTakeControl: take, onStopRun: stopRun };
      await render(props);
      const frame = document.querySelector("iframe")!;
      const post = vi.spyOn(frame.contentWindow!, "postMessage");
      const assertReadOnly = () => {
        expect(document.querySelector("iframe")).toBe(frame);
        expect(frame.getAttribute("src")).toBe(view);
        expect(frame.style.pointerEvents).toBe("none");
        expect(frame.tabIndex).toBe(-1);
        expect(post).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
        expect(take).not.toHaveBeenCalled();
        expect(stopRun).not.toHaveBeenCalled();
      };
      await act(async () => action()!.click());
      expect(lab()?.dataset.commandPreview).toBe("proposed");
      assertReadOnly();
      await act(async () => action()!.click());
      expect(lab()?.dataset.commandPreview).toBe("stopped");
      await act(async () => vi.advanceTimersByTime(60_000));
      await render(props);
      expect(action()).toBeNull();
      expect(commandPreview("stopped", "propose")).toBe("stopped");
      assertReadOnly();

      const surface = document.querySelector<HTMLElement>("[data-computer-preview]")!;
      await act(async () => {
        surface.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      });
      assertReadOnly();
      const manual = document.querySelector<HTMLButtonElement>("[data-preview-hint]")!;
      await act(async () => manual.click());
      expect(take).toHaveBeenCalledOnce();
      await render({ ...props, hasControl: true, embeddedScreenUrl: control });
      expect(lab()).toBeNull();
      expect(document.querySelector("iframe")?.style.pointerEvents).toBe("auto");
      await render(props);
      expect(lab()?.dataset.commandPreview).toBe("ready");
    } finally {
      vi.useRealTimers();
    }
  });

  it("only offers a command on the current idle lab preview", async () => {
    for (const change of [
      { computer: { ...base, kind: "fake", computerId: "computer-1" } },
      { computer: { ...computer, botId: "another-bot" } },
      { computer: { ...computer, runsOnUserMachine: true } },
      { computer: { ...computer, controlledByOther: true, controlHolder: "user" as const } },
      { embeddedScreenUrl: control },
      { composerRunning: true },
      { computerScreenError: "offline" },
      { heldScreen: { url: view, key: "old" } },
    ]) {
      await render({ computer, embeddedScreenUrl: view, ...change });
      expect(lab()).toBeNull();
    }
    await render({ computer, embeddedScreenUrl: view });
    await act(async () => action()!.click());
    await render({ computer, embeddedScreenUrl: view, screenFrameKey: "replacement" });
    expect(lab()?.dataset.commandPreview).toBe("ready");
  });

  it("keeps Stop across frame renewal on the same computer and resets on bot/computer change or close", async () => {
    const request = vi.fn();
    const take = vi.fn();
    const stopRun = vi.fn();
    vi.stubGlobal("fetch", request);
    const viewRenewed = "/novnc/session/view/9999999999999.renewed/embed.html";
    const baseProps: Props = {
      computer,
      embeddedScreenUrl: view,
      screenFrameKey: "0:0",
      onTakeControl: take,
      onStopRun: stopRun,
    };

    const proposeAndStop = async (props: Props) => {
      await render(props);
      expect(lab()?.dataset.commandPreview).toBe("ready");
      await act(async () => action()!.click());
      expect(lab()?.dataset.commandPreview).toBe("proposed");
      await act(async () => action()!.click());
      expect(lab()?.dataset.commandPreview).toBe("stopped");
      expect(action()).toBeNull();
    };

    // Frame renewal with heldScreen + new view URL + new screenFrameKey keeps "stopped".
    await proposeAndStop(baseProps);
    await render({
      ...baseProps,
      embeddedScreenUrl: viewRenewed,
      screenFrameKey: "0:1",
      heldScreen: { url: view, key: "0:0" },
    });
    expect(lab()).toBeNull();
    await render({
      ...baseProps,
      embeddedScreenUrl: viewRenewed,
      screenFrameKey: "0:1",
      heldScreen: null,
    });
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    expect(action()).toBeNull();

    // Direct frame remount on the same computer keeps "stopped".
    await render({
      ...baseProps,
      embeddedScreenUrl: viewRenewed,
      screenFrameKey: "1:1",
    });
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    expect(action()).toBeNull();

    const frame = document.querySelector("iframe")!;
    expect(frame.style.pointerEvents).toBe("none");
    expect(frame.tabIndex).toBe(-1);
    expect(request).not.toHaveBeenCalled();
    expect(take).not.toHaveBeenCalled();
    expect(stopRun).not.toHaveBeenCalled();

    // Switching computer on the same bot resets to "ready".
    await render({
      ...baseProps,
      computer: { ...computer, computerId: "computer-2" },
      embeddedScreenUrl: viewRenewed,
      screenFrameKey: "1:1",
    });
    expect(lab()?.dataset.commandPreview).toBe("ready");

    // Switching bot resets to "ready", even when the computerId matches.
    await proposeAndStop(baseProps);
    await render({
      ...baseProps,
      bot: { id: "bot-2", name: "Grace", color: "ink", status: "idle" } as Bot,
      computer: { ...computer, botId: "bot-2" },
    });
    expect(lab()?.dataset.commandPreview).toBe("ready");
    await render(baseProps);
    expect(lab()?.dataset.commandPreview).toBe("ready");

    // Closing (unmounting) and reopening the overlay resets to "ready".
    await proposeAndStop(baseProps);
    await close();
    expect(lab()).toBeNull();
    await render(baseProps);
    expect(lab()?.dataset.commandPreview).toBe("ready");
  });

  it("discards an unconfirmed proposal when the bot runs while keeping Stop across frame renewal", async () => {
    const viewRenewed = "/novnc/session/view/9999999999999.renewed/embed.html";
    const baseProps: Props = {
      computer,
      embeddedScreenUrl: view,
      screenFrameKey: "0:0",
    };

    // Unconfirmed proposal disappears when composerRunning turns true and does not return on the same frame.
    await render(baseProps);
    await act(async () => action()!.click());
    expect(lab()?.dataset.commandPreview).toBe("proposed");
    await render({ ...baseProps, composerRunning: true });
    expect(lab()).toBeNull();
    await render({ ...baseProps, composerRunning: false });
    expect(lab()?.dataset.commandPreview).toBe("ready");

    // Once stopped, a bot run + frame renewal on the same computer still keeps "stopped".
    await act(async () => action()!.click());
    await act(async () => action()!.click());
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    await render({ ...baseProps, composerRunning: true });
    expect(lab()).toBeNull();
    await render({
      ...baseProps,
      composerRunning: false,
      embeddedScreenUrl: viewRenewed,
      screenFrameKey: "0:1",
    });
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    expect(action()).toBeNull();
  });

  it("runs a confirmed action on team and private computers and aborts immediately on Stop", async () => {
    const confirmButton = () =>
      lab()?.querySelector<HTMLButtonElement>('[data-command-action="confirm"]');
    const stopButton = () =>
      lab()?.querySelector<HTMLButtonElement>('[data-command-action="stop"]');
    const viewRenewed = "/novnc/session/view/9999999999999.renewed/embed.html";

    // Team and private (dedicated) computers both execute on explicit Confirm and stay read-only.
    for (const mode of ["team", "dedicated"] as const) {
      let resolveRun!: () => void;
      const signals: AbortSignal[] = [];
      const onConfirmCommand = vi.fn(
        (signal: AbortSignal) =>
          new Promise<void>((resolve) => {
            signals.push(signal);
            resolveRun = resolve;
          }),
      );
      const take = vi.fn();
      const props: Props = {
        computer: { ...computer, kind: "docker", mode },
        embeddedScreenUrl: view,
        screenFrameKey: "0:0",
        onTakeControl: take,
        onConfirmCommand,
      };
      await render(props);
      await act(async () => action()!.click());
      expect(lab()?.dataset.commandPreview).toBe("proposed");
      expect(onConfirmCommand).not.toHaveBeenCalled();

      await act(async () => confirmButton()!.click());
      expect(lab()?.dataset.commandPreview).toBe("running");
      expect(onConfirmCommand).toHaveBeenCalledOnce();
      expect(signals[0]?.aborted).toBe(false);
      expect(take).not.toHaveBeenCalled();
      expect(document.querySelector("iframe")?.style.pointerEvents).toBe("none");

      await act(async () => {
        resolveRun();
        await Promise.resolve();
      });
      expect(lab()?.dataset.commandPreview).toBe("ready");
      await close();
    }

    // Immediate Stop while a confirmed action is in flight aborts the signal and survives frame renewal.
    let resolveInFlight!: () => void;
    let inFlightSignal: AbortSignal | undefined;
    const onConfirmCommand = vi.fn(
      (signal: AbortSignal) =>
        new Promise<void>((resolve) => {
          inFlightSignal = signal;
          resolveInFlight = resolve;
        }),
    );
    const props: Props = {
      computer: { ...computer, kind: "docker", mode: "dedicated" },
      embeddedScreenUrl: view,
      screenFrameKey: "0:0",
      onConfirmCommand,
    };
    await render(props);
    await act(async () => action()!.click());
    await act(async () => confirmButton()!.click());
    expect(lab()?.dataset.commandPreview).toBe("running");
    await act(async () => stopButton()!.click());
    expect(inFlightSignal?.aborted).toBe(true);
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    await act(async () => {
      resolveInFlight();
      await Promise.resolve();
    });
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    await render({ ...props, embeddedScreenUrl: viewRenewed, screenFrameKey: "0:1" });
    expect(lab()?.dataset.commandPreview).toBe("stopped");
    expect(action()).toBeNull();
  });

  it("shows an error when Confirm fails and clears it on the next action", async () => {
    const confirmButton = () =>
      lab()?.querySelector<HTMLButtonElement>('[data-command-action="confirm"]');
    const props: Props = {
      computer: { ...computer, kind: "docker", mode: "team" },
      embeddedScreenUrl: view,
      screenFrameKey: "0:0",
      onConfirmCommand: vi.fn(async () => {
        throw new Error("Computer is updating.");
      }),
    };
    await render(props);
    await act(async () => action()!.click());
    await act(async () => {
      confirmButton()!.click();
      await Promise.resolve();
    });
    expect(lab()?.dataset.commandPreview).toBe("ready");
    expect(lab()?.querySelector('[role="alert"]')?.textContent).toBe("Computer is updating.");
    await act(async () => action()!.click());
    expect(lab()?.querySelector('[role="alert"]')).toBeNull();
  });

  it("D: translates Confirm and all Freefall strings using the Italian Koala catalog", async () => {
    const previousLocale = i18n.locale;
    i18n.loadAndActivate({
      locale: "it",
      messages: Object.fromEntries(
        Object.entries(catalog.it).map(([id, entry]) => [id, entry.translation]),
      ),
    });
    try {
      for (const [translated, expected] of [
        [t({ message: "Test command" }), "Comando di prova"],
        [t({ message: "Proposed action" }), "Azione proposta"],
        [t({ message: "Scroll down one screen" }), "Scorri giù di una schermata"],
        [t({ message: "Scroll down" }), "Scorri in basso"],
        [t({ message: "Proposal cancelled" }), "Proposta annullata"],
        [t({ message: "Stop", context: "computer command preview" }), "Stop"],
        [t({ message: "Confirm", context: "computer command preview" }), "Conferma"],
        [t({ message: "Could not run command" }), "Impossibile eseguire il comando"],
      ] as const) {
        expect(translated).toBe(expected);
      }

      const confirmButton = () =>
        lab()?.querySelector<HTMLButtonElement>('[data-command-action="confirm"]');
      const stopButton = () =>
        lab()?.querySelector<HTMLButtonElement>('[data-command-action="stop"]');
      const props: Props = {
        computer: { ...computer, kind: "docker", mode: "team" },
        embeddedScreenUrl: view,
        screenFrameKey: "0:0",
        onConfirmCommand: vi.fn(async () => {
          throw new Error("");
        }),
      };
      await render(props);
      await act(async () => action()!.click());
      expect(confirmButton()?.textContent).toBe("Conferma");
      expect(stopButton()?.textContent).toBe("Stop");

      await act(async () => {
        confirmButton()!.click();
        await Promise.resolve();
      });
      expect(lab()?.querySelector('[role="alert"]')?.textContent).toBe(
        "Impossibile eseguire il comando",
      );
    } finally {
      i18n.activate(previousLocale || "en");
    }
  });
}
