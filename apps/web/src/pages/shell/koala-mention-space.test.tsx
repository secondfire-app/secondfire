// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { ComposerMention } from "@rakazo/core";
import type { ComponentProps, ReactNode } from "react";
import { act, createRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});
vi.mock("../../components/billing/SubscriptionGate", () => ({
  useBilling: () => ({ status: null, showPlans: () => {} }),
}));

import { queryClient } from "../../lib/query/query";
import { Composer } from "./composer/composer";
import { MENTION_TOP_GAP, mentionScrollTop, mentionSpace } from "./koala-mention-space";
import { setComposerPeopleScope } from "./koala-person-call-view";

// Invented people and agents, as in the owner's photo: «Johnny» comes before «Jack».
const people: ComposerMention[] = ["Johnny", "Jack", "Giulia", "Marta", "Paolo", "Sara"].map(
  (name, index) => ({ kind: "user", id: `user-${index}`, name }),
);
const agents: ComposerMention[] = ["Amministrazione", "Legale", "Koala Manager"].map(
  (name, index) => ({ kind: "bot", id: `bot-${index}`, name }),
);

const HEADING = 26;
const ROW = 46;
const PAD = 8;
/** What the simulated screen shows: the phone's visual viewport, the chat pinned to it. */
const screen = { width: 393, height: 852, offsetTop: 0, composer: 128 };
const viewport = Object.assign(new EventTarget(), { height: 852, offsetTop: 0, scale: 1 });
const scrolled = new WeakMap<Element, number>();

let root: Root;
let main: HTMLElement;
let intoView: ReturnType<typeof vi.fn>;

const picker = () => main.querySelector<HTMLElement>('[data-testid="mention-picker"]')!;
const space = () => picker().style.getPropertyValue("--koala-mention-space");
/** The menu's height as koala-apple.css gives it: the room, at most 32rem, minus no safe area. */
const menuHeight = () => {
  const room = Number.parseFloat(space() || "0");
  return Math.min(512, room, contentHeight());
};
const contentHeight = () => {
  let height = PAD * 2;
  for (const element of picker().querySelectorAll("[role=option], [data-mention-heading]"))
    height += element.hasAttribute("data-mention-heading") ? HEADING : ROW;
  return height;
};
const rect = (top: number, height: number) =>
  ({
    top,
    bottom: top + height,
    height,
    left: 0,
    right: screen.width,
    width: screen.width,
    x: 0,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;
/** Lays the page out like the phone: the menu sits 8px over the field and grows upward. */
function layout(this: Element): DOMRect {
  const frameTop = screen.offsetTop;
  const menuBottom = frameTop + screen.height - screen.composer - 8;
  if (this === main) return rect(frameTop, screen.height);
  const menu = picker();
  if (this === menu) return rect(menuBottom - menuHeight(), menuHeight());
  if (menu?.contains(this)) {
    let offset = menuBottom - menuHeight() + PAD - (scrolled.get(menu) ?? 0);
    for (const element of menu.querySelectorAll("[role=option], [data-mention-heading]")) {
      const height = element.hasAttribute("data-mention-heading") ? HEADING : ROW;
      if (element === this) return rect(offset, height);
      offset += height;
    }
  }
  return rect(0, 0);
}

function compose(mentionTargets: ComposerMention[]) {
  const props: ComponentProps<typeof Composer> = {
    artifactTarget: { botId: "bot-0" },
    activeName: "Amministrazione",
    running: false,
    pendingAttachments: [],
    attachmentNotice: null,
    sendError: null,
    onOpenModels: () => {},
    onOpenConnections: () => {},
    onOpenBilling: () => {},
    runError: null,
    runErrorId: null,
    onRunErrorPresented: () => {},
    onDismissError: () => {},
    sending: false,
    fileInputRef: createRef(),
    onAttachmentPick: () => true,
    onRemoveAttachment: () => {},
    onSend: async () => true,
    onStop: async () => {},
    draftKey: "bot:bot-0",
    enterToSend: true,
    mentionTargets,
    agentSkills: [],
  };
  act(() => root.render(<Composer {...props} />));
  return main.querySelector("textarea")!;
}
function type(textarea: HTMLTextAreaElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function press(textarea: HTMLTextAreaElement, key: string) {
  act(() => {
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}
/** The phone's keyboard opens or closes: the visible part changes, the chat follows it. */
function keyboard(height: number, offsetTop: number) {
  act(() => {
    Object.assign(screen, { height, offsetTop });
    Object.assign(viewport, { height, offsetTop });
    viewport.dispatchEvent(new Event("resize"));
  });
}
/** The rows the person can see inside the menu, as names. */
function visibleRows() {
  const menu = picker().getBoundingClientRect();
  return [...picker().querySelectorAll<HTMLElement>("[role=option]")]
    .filter((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= menu.top && box.bottom <= menu.bottom;
    })
    .map((row) => row.getAttribute("aria-label"));
}

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(screen, { height: 852, offsetTop: 0, composer: 128 });
  Object.assign(viewport, { height: 852, offsetTop: 0, scale: 1 });
  Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= () =>
    ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(layout);
  intoView = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    value: intoView,
    configurable: true,
  });
  for (const [name, read] of [
    [
      "clientHeight",
      function (this: Element) {
        return this.matches('[data-testid="mention-picker"]') ? menuHeight() : 0;
      },
    ],
    [
      "scrollHeight",
      function (this: Element) {
        return this.matches('[data-testid="mention-picker"]') ? contentHeight() : 0;
      },
    ],
  ] as const)
    Object.defineProperty(HTMLElement.prototype, name, { get: read, configurable: true });
  Object.defineProperty(HTMLElement.prototype, "scrollTop", {
    configurable: true,
    get(this: Element) {
      return scrolled.get(this) ?? 0;
    },
    set(this: Element, value: number) {
      scrolled.set(this, value);
    },
  });
  // The chat on a phone: pinned to the visible part of the page (koala-chat-viewport.css).
  main = document.createElement("main");
  main.setAttribute("data-koala-chat-viewport", "");
  main.style.position = "fixed";
  document.body.append(main);
  root = createRoot(main);
});
afterEach(() => {
  act(() => root.unmount());
  main.remove();
  localStorage.clear();
  queryClient.clear();
  setComposerPeopleScope(undefined, undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ["clientHeight", "scrollHeight", "scrollTop", "scrollIntoView"])
    Reflect.deleteProperty(
      name === "scrollIntoView" ? Element.prototype : HTMLElement.prototype,
      name,
    );
  Reflect.deleteProperty(window, "visualViewport");
});

describe("the «@» menu on a phone with the keyboard open", () => {
  it("fits between the top of the screen and the field, and shows the first names at once", () => {
    const textarea = compose([...agents, ...people]);
    // iPhone 393 wide: the keyboard leaves 440px, and Safari scrolled the page by 116px.
    keyboard(440, 116);
    type(textarea, "@");
    const menu = picker().getBoundingClientRect();
    // Room = field's top less 8, up to the visible top less the 8px gap.
    expect(space()).toBe(`${440 - 128 - 8 - MENTION_TOP_GAP}px`);
    expect(menu.top).toBeGreaterThanOrEqual(116 + MENTION_TOP_GAP);
    expect(menu.bottom).toBeLessThanOrEqual(116 + 440 - 128);
    // The menu starts at its top: «People» and Johnny, then Jack, without scrolling back.
    expect(picker().scrollTop).toBe(0);
    expect(picker().querySelector("[data-mention-heading]")?.textContent).toBe("People");
    expect(visibleRows().slice(0, 2)).toEqual(["@Johnny", "@Jack"]);
  });

  it("follows the keyboard: more room when it closes, less when it opens again", () => {
    const textarea = compose([...agents, ...people]);
    type(textarea, "@");
    expect(space()).toBe(`${852 - 128 - 8 - MENTION_TOP_GAP}px`);
    keyboard(440, 116);
    expect(space()).toBe(`${440 - 128 - 8 - MENTION_TOP_GAP}px`);
    keyboard(852, 0);
    expect(space()).toBe(`${852 - 128 - 8 - MENTION_TOP_GAP}px`);
  });

  it("keeps the chosen row in sight inside the menu, and never scrolls the chat around it", () => {
    const textarea = compose([...agents, ...people]);
    keyboard(440, 116);
    type(textarea, "@");
    const options = [...picker().querySelectorAll<HTMLElement>("[role=option]")];
    // Up from the first row goes to the last agent, at the bottom of the menu.
    press(textarea, "ArrowUp");
    expect(options.at(-1)?.getAttribute("aria-selected")).toBe("true");
    expect(visibleRows()).toContain("@Koala Manager");
    expect(picker().scrollTop).toBe(contentHeight() - menuHeight());
    // Down wraps to the first row: the top of the menu with its «People» title comes back.
    press(textarea, "ArrowDown");
    expect(options[0]?.getAttribute("aria-selected")).toBe("true");
    expect(picker().scrollTop).toBe(0);
    // Each row on the way down shows whole.
    for (let index = 1; index < options.length; index += 1) {
      press(textarea, "ArrowDown");
      expect(visibleRows()).toContain(options[index]?.getAttribute("aria-label"));
    }
    expect(intoView).not.toHaveBeenCalled();
  });

  it("scrolls an agents-only menu too, which did not follow the arrows before", () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      kind: "bot" as const,
      id: `agent-${index}`,
      name: `Agente ${index + 1}`,
    }));
    const textarea = compose(many);
    keyboard(440, 116);
    type(textarea, "@");
    const last = [...picker().querySelectorAll("[role=option]")].at(-1)?.getAttribute("aria-label");
    expect(contentHeight()).toBeGreaterThan(menuHeight());
    press(textarea, "ArrowUp");
    expect(visibleRows()).toContain(last);
    press(textarea, "ArrowDown");
    expect(visibleRows()[0]).toBe("@Agente 1");
    expect(intoView).not.toHaveBeenCalled();
  });
});

describe("the «@» menu on a computer", () => {
  it("takes the room up to the top of the window when the chat is not pinned", () => {
    main.style.position = "";
    Object.assign(screen, { width: 1280, height: 800 });
    const textarea = compose([...agents, ...people]);
    type(textarea, "@");
    expect(space()).toBe(`${800 - 128 - 8 - MENTION_TOP_GAP}px`);
    expect(visibleRows()[0]).toBe("@Johnny");
  });
});

describe("room and scrolling, as numbers", () => {
  it("never gives a negative room", () => {
    expect(mentionSpace(300, 100)).toBe(300 - 100 - MENTION_TOP_GAP);
    expect(mentionSpace(100, 100)).toBe(0);
  });

  it("scrolls the least needed, and back to the very top for the first row", () => {
    const view = { scrollTop: 100, clientHeight: 200, scrollHeight: 600 };
    expect(mentionScrollTop(view, { top: 150, bottom: 196 }, null)).toBe(100);
    expect(mentionScrollTop(view, { top: 60, bottom: 106 }, null)).toBe(60);
    expect(mentionScrollTop(view, { top: 300, bottom: 346 }, null)).toBe(146);
    expect(mentionScrollTop(view, { top: 8, bottom: 54 }, "first")).toBe(0);
    expect(mentionScrollTop(view, { top: 546, bottom: 592 }, "last")).toBe(400);
  });
});
