import type { ComputerStatus } from "@secondfire/contracts";
import { act } from "react";
import type { Mock } from "vitest";
import { afterEach, expect, it, vi } from "vitest";

type Harness = {
  rpc: Mock;
  pilotChat: Mock;
  routeParams: Record<string, string | undefined>;
  render(): Promise<HTMLElement>;
  settle(): Promise<void>;
  respond(status: ComputerStatus): void;
  buttonByLabel(view: HTMLElement, label: string): HTMLButtonElement | undefined;
};

export function pilotTurnPhoneCases(harness: Harness) {
  const { rpc, pilotChat, routeParams, render, settle, respond, buttonByLabel } = harness;
  const held: ComputerStatus = {
    botId: "bot-1",
    mode: "dedicated",
    kind: "docker",
    state: "running",
    controlHolder: "user",
    controlBotId: "bot-1",
    controlLeaseId: "lease",
    takeoverRequested: true,
    screenAvailable: true,
    screenWidth: 1280,
    screenHeight: 800,
    homeRevision: null,
    busyBotName: "Basil",
    canUpdate: false,
    terminalAvailable: false,
  };
  const line = "Pilot has stopped and does not read what you type";
  const stop = vi.fn();
  /** The full window of the computer. */
  async function open(status: ComputerStatus) {
    pilotChat.mockReturnValue({ working: true, stop: { run: stop, pending: false } });
    respond(status);
    const view = await render();
    await act(async () =>
      view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')!.click(),
    );
    await settle();
    return view.querySelector("section")!;
  }
  afterEach(() => {
    delete routeParams.groupId;
    stop.mockClear();
  });

  it("gives the person Stop, Skip and I'm done while Pilot waits for their sign-in", async () => {
    routeParams.groupId = "group-1";
    const shown = await open({ ...held, pilotSignIn: true });
    expect(shown.textContent).toContain(line);
    await act(async () => buttonByLabel(shown, "Stop")!.click());
    expect(stop).toHaveBeenCalledOnce();
    // The work of the chat this was opened from, never another one of the bot.
    expect(pilotChat.mock.lastCall?.[0]).toEqual({ groupId: "group-1" });
    await act(async () => buttonByLabel(shown, "I’m done")!.click());
    await settle();
    expect(rpc).toHaveBeenCalledWith("computer/release", { botId: "bot-1", reason: "done" });
  });

  it("offers no Stop where it would stop nothing", async () => {
    const view = open({ ...held, pilotSignIn: true });
    pilotChat.mockReturnValue({ working: false, stop: { run: stop, pending: false } });
    const shown = await view;
    expect(shown.textContent).toContain(line);
    expect(buttonByLabel(shown, "Stop")).toBeUndefined();
    expect(buttonByLabel(shown, "Skip")).toBeDefined();
  });

  it("keeps the window of any other request for help as it is", async () => {
    const shown = await open(held);
    expect(shown.textContent).not.toContain(line);
    expect(buttonByLabel(shown, "Stop")).toBeUndefined();
    expect(buttonByLabel(shown, "I’m done")).toBeDefined();
  });
}
