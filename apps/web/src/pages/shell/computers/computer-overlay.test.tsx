// @vitest-environment ctrl-dom

import { i18n } from "@lingui/core";
import type { Bot, ComputerStatus } from "@secondfire/contracts";
import type { ComponentProps } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@secondfire/ui-web", () => ({
  BotAvatar: () => null,
  Button: ({
    variant: _variant,
    size: _size,
    ...props
  }: ComponentProps<"button"> & { variant?: string; size?: string }) => (
    <button type="button" {...props} />
  ),
}));
vi.mock("../../../components/computers/SaveScreenshotButton", () => ({
  SaveScreenshotButton: ({ botId }: { botId: string }) => (
    <button type="button" data-testid="save-screenshot" data-bot={botId} />
  ),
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

import { ComputerOverlay } from "./computer-overlay";
import { testCommandLab } from "./secondfire-command-lab.test-cases"; // SECONDFIRE: command-lab

let container: HTMLDivElement;
let root: Root;

const bot = { id: "bot-1", name: "Ada", color: "ink", status: "idle" } as Bot;

function computer(state: ComputerStatus["state"]): ComputerStatus {
  return {
    botId: "bot-1",
    mode: "team",
    kind: "boat",
    state,
    controlHolder: "none",
    controlBotId: null,
    takeoverRequested: false,
    screenAvailable: false,
    screenWidth: 1280,
    screenHeight: 800,
    homeRevision: null,
    busyBotName: null,
    canUpdate: false,
    terminalAvailable: false,
  };
}

async function render(
  state: ComputerStatus["state"],
  onStart = vi.fn(),
  options: { hasControl?: boolean; shared?: boolean; error?: string; ownMachine?: boolean } = {},
  onTakeControl?: () => void, // SECONDFIRE: agent-desktop
  overrides?: Partial<ComponentProps<typeof ComputerOverlay>>, // SECONDFIRE: command-lab
) {
  await act(async () => {
    root.render(
      <ComputerOverlay
        bot={bot}
        computer={{
          ...computer(state),
          ...(options.shared ? { shared: true } : {}),
          ...(options.ownMachine ? { runsOnUserMachine: true } : {}),
        }}
        computerViewport={null}
        recordingSkill={null}
        teachBusy={false}
        hasControl={options.hasControl ?? false}
        composerRunning={false}
        stopping={false}
        booting={false}
        sendError={null}
        embeddedScreenUrl={onTakeControl ? "about:blank" : null} // SECONDFIRE: agent-desktop
        screenFrameRef={() => undefined}
        computerScreenError={options.error ?? null}
        computerBooting={null}
        onStopTeaching={() => undefined}
        onStopRun={() => undefined}
        onRelease={async () => undefined}
        onTakeControl={onTakeControl ?? (() => undefined)} // SECONDFIRE: agent-desktop
        onStart={onStart}
        onRefreshTeaching={async () => undefined}
        onClose={() => undefined}
        {...overrides} // SECONDFIRE: command-lab
      />,
    );
  });
  return onStart;
}

function startButton() {
  return [...container.querySelectorAll("button")].find((button) => button.textContent === "Start");
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.load("en", {});
  i18n.activate("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

// SECONDFIRE: command-lab
testCommandLab(
  computer("running"),
  (props) => render("running", undefined, {}, undefined, props),
  () => act(async () => root.render(null)),
);

it("offers Start for a stopped computer instead of a bare label", async () => {
  const onStart = await render("stopped");
  expect(container.textContent).toContain("Computer is stopped");
  await act(async () => startButton()?.click());
  expect(onStart).toHaveBeenCalledOnce();
});

it("offers Start for an asleep computer", async () => {
  await render("suspended");
  expect(container.textContent).toContain("Computer is asleep");
  expect(startButton()).toBeDefined();
});

it("says sign-ins are shared while someone in a shared space has control", async () => {
  const note = () => container.querySelector('[data-testid="computer-shared-browser"]');
  await render("running", vi.fn(), { hasControl: true, shared: true });
  expect(note()?.textContent).toBe(
    "Sites you sign in to stay signed in for everyone in this space",
  );
  await render("running", vi.fn(), { hasControl: true });
  expect(note()).toBeNull();
  await render("running", vi.fn(), { shared: true });
  expect(note()).toBeNull();
});

it("offers to save a screenshot of a running computer, whatever its frame is doing", async () => {
  const save = () => container.querySelector<HTMLElement>('[data-testid="save-screenshot"]');
  await render("running");
  expect(save()?.dataset.bot).toBe("bot-1");
  await render("running", vi.fn(), { hasControl: true });
  expect(save()).not.toBeNull();
  await render("running", vi.fn(), { error: "The screen did not respond." });
  expect(save()).not.toBeNull();
  // Nothing to capture on a computer that is not running.
  await render("suspended");
  expect(save()).toBeNull();
  await render("stopped");
  expect(save()).toBeNull();
});

it("offers no screenshot of the user's own machine, which has no screen in the app", async () => {
  await render("running", vi.fn(), { ownMachine: true });
  expect(container.querySelector('[data-testid="save-screenshot"]')).toBeNull();
});

// SECONDFIRE: agent-desktop
it("points preview clicks to Take control without sending input or taking control", async () => {
  vi.useFakeTimers();
  try {
    const take = vi.fn();
    await render("running", vi.fn(), {}, take);
    const frame = container.querySelector("iframe")!;
    const surface = container.querySelector<HTMLElement>("[data-computer-preview]")!;
    const hint = () => container.querySelector<HTMLButtonElement>("button[data-preview-hint]");
    expect(frame.style.pointerEvents).toBe("none");
    expect(frame.tabIndex).toBe(-1);
    expect(hint()).not.toBeNull();
    await act(async () => vi.advanceTimersByTime(3000));
    expect(hint()).toBeNull();
    await act(async () => {
      surface.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      surface.click();
      surface.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(take).not.toHaveBeenCalled();
    expect(hint()?.textContent).toBe("Take control");
    await act(async () => hint()?.click());
    expect(take).toHaveBeenCalledOnce();
    await render("running", vi.fn(), { hasControl: true }, take);
    expect(container.querySelector("[data-computer-preview]")).toBeNull();
    expect(container.querySelector("iframe")?.style.pointerEvents).toBe("auto");
  } finally {
    vi.useRealTimers();
  }
});

// SECONDFIRE: freefall-engine
it("says Pilot has stopped while the person signs in, and offers nothing that looks at the page", async () => {
  const line = () => container.querySelector('[data-testid="pilot-turn-line"]')?.textContent;
  const saves = () => container.querySelector('[data-testid="save-screenshot"]');
  const held = { ...computer("running"), controlHolder: "user" as const, takeoverRequested: true };
  await render("running", undefined, { hasControl: true }, undefined, { computer: held });
  expect(line()).toBeUndefined();
  expect(saves()).not.toBeNull();
  const signing = { ...held, pilotSignIn: true as const };
  await render("running", undefined, { hasControl: true }, undefined, {
    computer: signing,
    onComputerRestarted: async () => undefined,
  });
  expect(line()).toBe("Pilot has stopped and does not read what you type");
  expect(saves()).toBeNull();
  expect(container.textContent).not.toContain("Restart");
  expect(container.textContent).toContain("I’m done");
});
