import type { ComputerStatus } from "@rakazo/contracts";
import type { ComponentProps } from "react";
import { act } from "react";
import { expect, it, vi } from "vitest";
import type { ComputerOverlay } from "./computer-overlay";
import { commandPreview } from "./koala-command-preview";

type Props = Partial<ComponentProps<typeof ComputerOverlay>>;

export function testCommandLab(base: ComputerStatus, render: (props: Props) => Promise<unknown>) {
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
}
