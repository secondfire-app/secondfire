// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Composer } from "./composer";
import { ComposerModelPickerView } from "./koala-composer-model";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let viewport = 393;
const model = {
  provider: "anthropic",
  modelId: "opus",
  name: "Claude Opus lungo",
  thinkingLevel: "high" as const,
  thinkingLevels: ["low", "high"] as const,
};
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  window.matchMedia = vi.fn(
    (query: string) =>
      ({
        matches:
          query.includes("max-width") ||
          query.includes("width <") ||
          query.includes("reduced-motion"),
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  );
  const originalStyle = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
    const style = originalStyle(el);
    if ((el as HTMLElement).dataset.testid === "composer-bar")
      return Object.assign({}, style, {
        paddingLeft: "12px",
        paddingRight: "10px",
        columnGap: "14px",
      });
    if (el.querySelector("[data-koala-model]"))
      return Object.assign({}, style, { columnGap: "4px" });
    return style;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.hasAttribute("data-model-name") ? 140 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    let width = 0;
    if (this.dataset.testid === "composer-bar") width = viewport - 24;
    else if (this.hasAttribute("data-koala-model"))
      width = this.hidden ? 0 : this.dataset.modelDisplay === "full" ? 176 : 32;
    else if (this.tagName === "BUTTON" || this.tagName === "SPAN") width = 32;
    else if (this.querySelector("[data-koala-model]")) {
      const children = [...this.children].filter((child) => !(child as HTMLElement).hidden);
      width =
        children.reduce((sum, child) => sum + child.getBoundingClientRect().width, 0) +
        Math.max(0, children.length - 1) * 4;
    }
    return {
      left: 0,
      right: width,
      width,
      top: 0,
      bottom: 32,
      height: 32,
      x: 0,
      y: 0,
      toJSON() {},
    };
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function render(running: boolean) {
  await act(async () =>
    root.render(
      <Composer
        artifactTarget={{ botId: "invented" }}
        activeName="Koala Manager con un nome molto lungo"
        running={running}
        pendingAttachments={[]}
        attachmentNotice={null}
        sendError={null}
        runError={null}
        runErrorId={null}
        onOpenModels={() => {}}
        onOpenConnections={() => {}}
        onOpenBilling={() => {}}
        onRunErrorPresented={() => {}}
        onDismissError={() => {}}
        sending={false}
        fileInputRef={createRef()}
        onAttachmentPick={() => false}
        onRemoveAttachment={() => {}}
        onSend={async () => true}
        onStop={async () => {}}
        draftKey="space-test"
        enterToSend
        dictationServerOnly
        dictationTranscribe
        modelPicker={
          <ComposerModelPickerView
            value={{
              choice: null,
              effective: { ...model, thinkingLevels: [...model.thinkingLevels] },
              defaultModel: { ...model, thinkingLevels: [...model.thinkingLevels] },
              defaultFromAgent: true,
              connections: [
                {
                  id: "owned",
                  label: "Claude",
                  models: [{ ...model, thinkingLevels: [...model.thinkingLevels] }],
                },
              ],
              noticeId: null,
              unavailableModel: null,
            }}
            group={false}
            onChoose={() => {}}
            onAcknowledge={() => {}}
            onOpenSettings={() => {}}
          />
        }
      />,
    ),
  );
}
it.each([
  { width: 479, running: false, display: "full" },
  // Koala: on a phone the model is written in words (104px at most) or moves to the «+» menu;
  // there is no icon-only state.
  { width: 393, running: false, display: "full" },
  { width: 375, running: true, display: "menu" },
  { width: 360, running: true, display: "menu" },
])(
  "reserves text, send/stop and microphone before the model: %j",
  async ({ width, running, display }) => {
    viewport = width;
    await render(running);
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label^="Model and effort"]')!;
    expect(trigger.dataset.modelDisplay).toBe(display);
    expect(trigger.hidden).toBe(display === "menu");
    expect(trigger.getAttribute("aria-label")).toContain(model.name);
    expect(container.querySelector('[aria-label="Send"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Hold to talk"]')).not.toBeNull();
    if (running) expect(container.querySelector('[aria-label="Stop"]')).not.toBeNull();
    if (display === "menu") {
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[aria-label="More"]')!.click(),
      );
      const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(items.map((item) => item.textContent)).toEqual(["Attach file", "Model and effort"]);
      await act(async () => {
        items[1]!.click();
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      expect(document.querySelector('[data-slot="sheet-content"]')).not.toBeNull();
    }
  },
);

it("graphic review: without a subscription the invitation is a line above the field", async () => {
  viewport = 393;
  const onOpenSettings = vi.fn();
  const onAcknowledge = vi.fn();
  const onOpen = vi.fn();
  const show = (unavailableModel: string | null, noticeId: string | null) =>
    act(async () =>
      root.render(
        <Composer
          artifactTarget={{ botId: "invented" }}
          activeName="Legale"
          running={false}
          pendingAttachments={[]}
          attachmentNotice={null}
          sendError={null}
          runError={null}
          runErrorId={null}
          onOpenModels={() => {}}
          onOpenConnections={() => {}}
          onOpenBilling={() => {}}
          onRunErrorPresented={() => {}}
          onDismissError={() => {}}
          sending={false}
          fileInputRef={createRef()}
          onAttachmentPick={() => false}
          onRemoveAttachment={() => {}}
          onSend={async () => true}
          onStop={async () => {}}
          draftKey="notice-test"
          enterToSend
          modelPicker={
            <ComposerModelPickerView
              value={{
                choice: null,
                effective: null,
                defaultModel: null,
                defaultFromAgent: false,
                connections: [],
                noticeId,
                unavailableModel,
              }}
              group={false}
              onChoose={() => {}}
              onAcknowledge={onAcknowledge}
              onOpenSettings={onOpenSettings}
              onOpen={onOpen}
            />
          }
        />,
      ),
    );
  await show(null, null);
  const slot = container.querySelector("[data-koala-composer-notice-slot]")!;
  // The line sits right above the field, and the field has no «Connect» key of its own.
  expect(slot.nextElementSibling?.getAttribute("data-testid")).toBe("composer-bar");
  expect(slot.textContent).toContain("No subscription connected");
  expect(container.querySelector('[data-testid="composer-bar"] [data-koala-model]')).toBeNull();
  // As the menu did when it opened: fresh data once, when the line appears.
  expect(onOpen).toHaveBeenCalledOnce();
  const connect = () =>
    slot.querySelector<HTMLButtonElement>('[aria-label="Connect a subscription"]')!;
  expect(connect().textContent).toBe("Connect");
  expect(connect().hasAttribute("data-koala-touch")).toBe(true);
  await act(async () => connect().click());
  expect(onOpenSettings).toHaveBeenCalledOnce();
  expect(onAcknowledge).not.toHaveBeenCalled();
  // A chosen model that is gone: the line says so once, and closing it confirms it was read.
  await show("Sonnet 4.6", "notice-1");
  expect(slot.querySelector('[role="status"]')?.textContent).toBe(
    "Sonnet 4.6 is no longer available: you now use the default.",
  );
  await act(async () => slot.querySelector<HTMLButtonElement>('[aria-label="Dismiss"]')!.click());
  expect(onAcknowledge).toHaveBeenCalledExactlyOnceWith("notice-1");
  // Going to connect confirms it too.
  await act(async () => connect().click());
  expect(onAcknowledge).toHaveBeenCalledTimes(2);
});
