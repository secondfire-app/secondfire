// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { ComposerMention } from "@rakazo/core";
import type { ComponentProps, ReactNode } from "react";
import { act, createRef } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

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
import { COMPOSER_PEOPLE_KEY, setComposerPeopleScope } from "./koala-person-call-view";

const bob: ComposerMention = { kind: "bot", id: "bot-2", name: "Bob" };
const giulia: ComposerMention = { kind: "user", id: "user-2", name: "Giulia" };

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  localStorage.clear();
  queryClient.clear();
  setComposerPeopleScope(undefined, undefined);
  vi.unstubAllGlobals();
});

function compose(mentionTargets: ComposerMention[]) {
  const props: ComponentProps<typeof Composer> = {
    artifactTarget: { botId: "bot-1" },
    activeName: "Ada",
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
    draftKey: "bot:bot-1",
    enterToSend: true,
    mentionTargets,
    agentSkills: [],
  };
  act(() => root.render(<Composer {...props} />));
  return container.querySelector("textarea")!;
}
function type(textarea: HTMLTextAreaElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const options = () =>
  [...container.querySelectorAll('[role="option"]')].map((option) =>
    option.getAttribute("aria-label"),
  );
const failedRow = () =>
  container.querySelector<HTMLButtonElement>('[data-testid="mention-people-failed"]');
/** The people of one company could not be loaded. */
async function failPeople(
  spaceId: string,
  load = vi.fn(async (): Promise<unknown> => Promise.reject(new Error("offline"))),
) {
  await queryClient
    .fetchQuery({ queryKey: [COMPOSER_PEOPLE_KEY, "me", spaceId], queryFn: load, retry: false })
    .catch(() => undefined);
  return load;
}

it("lists the people before the agents as soon as @ is typed, before any letter", () => {
  const textarea = compose([bob, giulia]);
  type(textarea, "@");
  expect(options()).toEqual(["@Giulia", "@Bob"]);
  type(textarea, "@b");
  expect(options()).toEqual(["@Bob"]);
});

it("says the people could not be loaded even when no agent matches what was typed", async () => {
  setComposerPeopleScope("me", "space");
  const load = await failPeople("space");
  const textarea = compose([bob]);
  type(textarea, "@giu");
  // No option at all: before, the menu stayed shut and said nothing.
  expect(options()).toEqual([]);
  expect(container.querySelector('[data-testid="mention-picker"]')).toBeNull();
  expect(failedRow()?.textContent).toBe("Could not load people. Try again.");
  // The keyboard still has no option to move to: the field announces no list.
  expect(textarea.getAttribute("aria-expanded")).toBe("false");

  load.mockResolvedValueOnce({ members: [] });
  await act(async () => failedRow()!.click());
  expect(load).toHaveBeenCalledTimes(2);
  expect(failedRow()).toBeNull();
});

it("shows no failure row outside a search with @, nor when the people did load", async () => {
  setComposerPeopleScope("me", "space");
  await failPeople("space");
  const textarea = compose([bob]);
  type(textarea, "hello");
  expect(failedRow()).toBeNull();
  queryClient.clear();
  type(textarea, "@giu");
  expect(failedRow()).toBeNull();
});

it("reports only the failure of the company on screen, not another one's", async () => {
  // The last request to fail belongs to a company left behind.
  setComposerPeopleScope("me", "current");
  await queryClient.fetchQuery({
    queryKey: [COMPOSER_PEOPLE_KEY, "me", "current"],
    queryFn: async () => ({ members: [] }),
  });
  await failPeople("other");
  const textarea = compose([bob]);
  type(textarea, "@giu");
  expect(failedRow()).toBeNull();
  type(textarea, "@");
  expect(failedRow()).toBeNull();
  expect(options()).toEqual(["@Bob"]);
});

// Integrazione del 21/11/2026 (bozza del menu @): «Tutto il team» shows the team's koalas, the
// leader in front, as the sidebar does; outside a team it keeps the small @.
it("draws the team's koalas beside «Tutto il team», and the small @ where no team is given", () => {
  const everyone: ComposerMention = { kind: "everyone", id: "everyone", name: "Tutto il team" };
  const faces = [
    { botId: "bot-3", name: "Giulia", color: "#33aa66" },
    { botId: "bot-2", name: "Bob", color: "#3366ff" },
  ];
  const row = () => container.querySelector('[role="option"][aria-label="@Tutto il team"]');
  type(compose([bob, { ...everyone, faces }]), "@");
  // The small @ of the original is a round dot on the accent colour.
  const dot = () => Boolean(row()?.querySelector("span.rounded-full.bg-accent"));
  expect(row()?.querySelector(".rakazo-group-avatar")).not.toBeNull();
  expect(dot()).toBe(false);

  act(() => root.unmount());
  root = createRoot(container);
  type(compose([bob, everyone]), "@");
  expect(row()?.querySelector(".rakazo-group-avatar")).toBeNull();
  expect(dot()).toBe(true);
});
