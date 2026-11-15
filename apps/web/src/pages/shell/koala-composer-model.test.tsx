// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { i18n } from "@lingui/core";
import type { ChatModelView } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ComposerModelPickerView, nearestChatEffort } from "./koala-composer-model";

let root: Root;
let container: HTMLDivElement;
const selected = {
  provider: "anthropic",
  modelId: "sonnet",
  credentialId: "personal",
  name: "Sonnet 4.6",
  thinkingLevel: "high" as const,
  thinkingLevels: ["low", "medium", "high", "max"] as const,
};
function view(): ChatModelView {
  const model = { ...selected, thinkingLevels: [...selected.thinkingLevels] };
  return {
    choice: model,
    effective: model,
    defaultModel: model,
    pinned: null,
    unavailableModel: null,
    noticeId: null,
    connections: [
      {
        id: "personal",
        label: "Claude",
        models: [
          model,
          {
            ...model,
            modelId: "haiku",
            name: "Haiku 4.5",
            thinkingLevels: [],
            thinkingLevel: null,
          },
        ],
      },
    ],
  };
}
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = vi.fn(
    () =>
      ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  );
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const click = async (element: Element | null) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
};
async function render(value = view()) {
  const choose = vi.fn();
  const acknowledge = vi.fn();
  const settings = vi.fn();
  await act(async () =>
    root.render(
      <ComposerModelPickerView
        value={value}
        activeName="Legale"
        group={false}
        onChoose={choose}
        onAcknowledge={acknowledge}
        onOpenSettings={settings}
      />,
    ),
  );
  return { choose, acknowledge, settings };
}
it("shows the effective model and effort and keeps the menu open after a choice", async () => {
  const h = await render();
  expect(container.textContent).toContain("Sonnet 4.6");
  await click(container.querySelector("button"));
  expect(document.body.textContent).toContain("For you, in this chat with Legale");
  await click(document.querySelector('[role="option"][data-model="haiku"]'));
  expect(h.choose).toHaveBeenCalledWith(
    expect.objectContaining({ modelId: "haiku", thinkingLevel: null }),
  );
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
});
it("keeps a pinned model locked and offers only free effort", async () => {
  const state = view();
  state.pinned = { agentName: "Legale", modelName: "Sonnet 4.6", effortFixed: false };
  await render(state);
  await click(container.querySelector("button"));
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(document.querySelector('fieldset[aria-label="Reasoning effort"]')).not.toBeNull();
});
it("hides effort when the agent fixed it and shows the explanation", async () => {
  const state = view();
  state.pinned = { agentName: "Legale", modelName: "Sonnet 4.6", effortFixed: true };
  await render(state);
  await click(container.querySelector("button"));
  expect(document.querySelector('fieldset[aria-label="Reasoning effort"]')).toBeNull();
  expect(document.body.textContent).toContain("Model fixed");
});
it("acknowledges an unavailable model once, only after showing and closing the menu", async () => {
  const state = view();
  state.unavailableModel = "Old model";
  state.noticeId = "notice";
  const h = await render(state);
  expect(h.acknowledge).not.toHaveBeenCalled();
  await click(container.querySelector("button"));
  expect(document.body.textContent).toContain("Old model is no longer available");
  await act(async () =>
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(h.acknowledge).toHaveBeenCalledWith("notice");
});
it("links the empty state to model settings", async () => {
  const state = view();
  state.connections = [];
  state.effective = null;
  const h = await render(state);
  await click(container.querySelector("button"));
  await click(
    [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Go to settings",
    ) ?? null,
  );
  expect(h.settings).toHaveBeenCalled();
});
it("preserves supported effort and chooses the nearest level on a different model", () => {
  expect(nearestChatEffort("high", ["low", "high", "max"])).toBe("high");
  expect(nearestChatEffort("medium", ["low", "max"])).toBe("low");
  expect(nearestChatEffort("high", [])).toBeNull();
});
it("still explains the reset when the last subscription disappeared", async () => {
  const state = view();
  state.connections = [];
  state.effective = null;
  state.unavailableModel = "Retired model";
  state.noticeId = "last-notice";
  await render(state);
  await click(container.querySelector("button"));
  expect(document.body.textContent).toContain("Retired model is no longer available");
});
it("moves between models with arrows and selects the focused model", async () => {
  const h = await render();
  await click(container.querySelector("button"));
  const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  act(() => rows[0]!.focus());
  await act(async () =>
    rows[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
  expect(document.activeElement).toBe(rows[1]);
  await click(document.activeElement);
  expect(h.choose).toHaveBeenCalledWith(expect.objectContaining({ modelId: "sonnet" }));
});
it("scrolls the selected model into view after the popup mounts", async () => {
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scroll,
  });
  try {
    await render();
    await click(container.querySelector("button"));
    expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    expect(scroll.mock.contexts.at(-1)).toBe(
      document.querySelector('[role="option"][aria-selected="true"]'),
    );
    await act(async () =>
      vi.waitFor(() =>
        expect(document.activeElement).toBe(
          document.querySelector('[role="option"][aria-selected="true"]'),
        ),
      ),
    );
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

it("announces the current model and effort and labels subscription groups", async () => {
  await render();
  const button = container.querySelector("button")!;
  expect(button.getAttribute("aria-label")).toContain("Sonnet 4.6");
  expect(button.getAttribute("aria-label")).toContain("High");
  await click(button);
  expect(
    document.querySelector('[role="listbox"] [role="group"][aria-label="Claude"]'),
  ).not.toBeNull();
});
it("uses the product font instead of shipping a separate Inter font", () => {
  expect(
    existsSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../assets/koala-chat-model/inter-latin-wght.woff2",
      ),
    ),
  ).toBe(false);
});
it("hides the whole effort row when the fixed model has no owned connection", async () => {
  const state = view();
  state.pinned = { agentName: "Legale", modelName: selected.name, effortFixed: false };
  state.connections = [];
  state.choice = null;
  state.effective = { ...selected, credentialId: undefined, thinkingLevels: [] };
  await render(state);
  await click(container.querySelector("button"));
  expect(document.body.textContent).not.toContain("Reasoning effort");
  expect(document.body.textContent).not.toContain("This model has no effort levels.");
});

it("keeps an unavailable preference marked and explains the temporary default", async () => {
  const state = view();
  state.unavailableChoice = { ...selected, thinkingLevels: [...selected.thinkingLevels] };
  state.connections = [];
  const h = await render(state);
  await click(container.querySelector("button"));
  expect(document.body.textContent).toContain("Unavailable right now: using the default");
  expect(document.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain(
    selected.name,
  );
  await click(
    [...document.querySelectorAll('[role="option"]')].find((row) =>
      row.textContent?.includes("Default"),
    ) ?? null,
  );
  expect(h.choose).toHaveBeenCalledWith(null);
});
it("shows the agent's fixed effort in the menu and accessible name without locking the model", async () => {
  const state = view();
  state.effortFixed = true;
  state.effective!.thinkingLevel = "low";
  await render(state);
  const trigger = container.querySelector("button")!;
  expect(trigger.getAttribute("aria-label")).toContain("Low");
  expect(trigger.getAttribute("aria-label")).toContain("Effort fixed by the agent");
  const lock = trigger.querySelector("svg.lucide-lock-keyhole");
  expect(lock).not.toBeNull();
  expect(lock?.parentElement?.textContent).toContain("Low");
  await click(container.querySelector("button"));
  expect(document.body.textContent).toContain("Effort fixed by the agent");
  const effort = document.querySelector('fieldset[aria-label="Reasoning effort"]');
  expect(effort).toBeTruthy();
  expect([...effort!.querySelectorAll("button")].every((button) => button.disabled)).toBe(true);
  expect(
    [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].every(
      (button) => !button.disabled,
    ),
  ).toBe(true);
});

it.each([null, "high"] as const)(
  "omits fixed effort from the trigger when the model has no levels (saved %s)",
  async (thinkingLevel) => {
    const state = view();
    state.effortFixed = true;
    state.effective = { ...state.effective!, thinkingLevels: [], thinkingLevel };
    await render(state);
    const trigger = container.querySelector("button")!;
    expect(trigger.getAttribute("aria-label")).toBe("Model and effort: Sonnet 4.6");
    expect(trigger.textContent).toBe("Sonnet 4.6");
    expect(trigger.querySelector("svg.lucide-lock-keyhole")).toBeNull();
  },
);

it.each([
  ["openai-codex", "ChatGPT"],
  ["anthropic", "Claude"],
  ["xai", "Grok"],
])("names the %s group after the subscription", async (provider, name) => {
  const state = view();
  state.connections[0]!.label = "person@example.test";
  state.connections[0]!.models = state.connections[0]!.models.map((model) => ({
    ...model,
    provider,
  }));
  await render(state);
  await click(container.querySelector("button"));
  const group = document.querySelector('[role="group"]');
  expect(group?.getAttribute("aria-label")).toBe(name);
  expect(group?.querySelector("p")?.textContent).toBe(name);
  expect(group?.textContent).not.toContain("person@example.test");
});
it("disambiguates two connections of the same provider in muted parentheses", async () => {
  const state = view();
  const first = state.connections[0]!;
  first.label = "Personale";
  first.models = first.models.map((model) => ({ ...model, provider: "openai-codex" }));
  state.connections.push({ ...first, id: "work", label: "Lavoro" });
  await render(state);
  await click(container.querySelector("button"));
  const groups = [...document.querySelectorAll('[role="group"]')];
  expect(groups.map((group) => group.querySelector("p")?.textContent)).toEqual([
    "ChatGPT (Personale)",
    "ChatGPT (Lavoro)",
  ]);
  expect(groups[0]?.querySelector("p span")?.className).toContain("text-muted-foreground");
});

it.each(["unknown-provider", "constructor", "toString"])(
  "uses the connection label for unknown provider %s",
  async (provider) => {
    const state = view();
    state.connections[0]!.label = "Abbonamento personale";
    state.connections[0]!.models = state.connections[0]!.models.map((model) => ({
      ...model,
      provider,
    }));
    await render(state);
    await click(container.querySelector("button"));
    const group = document.querySelector('[role="group"]');
    expect(group?.getAttribute("aria-label")).toBe("Abbonamento personale");
    expect(group?.querySelector("p")?.textContent).toBe("Abbonamento personale");
    expect(group?.textContent).not.toContain(provider);
  },
);
it("disambiguates providers with the same displayed subscription name", async () => {
  const state = view();
  const first = state.connections[0]!;
  first.label = "Personale";
  first.models = first.models.map((model) => ({ ...model, provider: "google" }));
  state.connections.push({
    ...first,
    id: "work",
    label: "Lavoro",
    models: first.models.map((model) => ({ ...model, provider: "google-gemini-cli" })),
  });
  await render(state);
  await click(container.querySelector("button"));
  const groups = [...document.querySelectorAll('[role="group"]')];
  expect(groups.map((group) => group.querySelector("p")?.textContent)).toEqual([
    "Gemini (Personale)",
    "Gemini (Lavoro)",
  ]);
  expect(groups[1]?.querySelector("p span")?.className).toContain("text-muted-foreground");
});
