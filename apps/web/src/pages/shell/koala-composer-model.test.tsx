// @vitest-environment jsdom
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { i18n } from "@lingui/core";
import type { ChatModelView } from "@rakazo/contracts";
import { ChatModelRequestSchema } from "@rakazo/contracts";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { koalaModelDoorForTest } from "./koala-chat-model-door";
import { KoalaChatEndKeys } from "./koala-chat-top";
import {
  ComposerModelPickerView,
  chatModelTarget,
  nearestChatEffort,
} from "./koala-composer-model";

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
    defaultFromAgent: false,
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
/**
 * The choice has no key of its own any more: it is opened from the real «…» key at the top of
 * the chat (KoalaChatEndKeys), through the door. `openChoice` taps «…» and then «Model».
 */
vi.mock("./koala-chats-data", () => ({ useKoalaChatsContext: () => null }));
const more = () => container.querySelector<HTMLButtonElement>('[data-testid="koala-chat-more"]');
async function openChoice() {
  await click(more());
  await click(document.querySelector('[data-koala-menu-action="model"]'));
}
async function render(value = view(), group = false) {
  const choose = vi.fn();
  const acknowledge = vi.fn();
  const settings = vi.fn();
  await act(async () =>
    root.render(
      <>
        <KoalaChatEndKeys inGroup={false} panelOpen={false} onTogglePanel={() => {}} />
        <ComposerModelPickerView
          value={value}
          activeName="Legale"
          group={group}
          onChoose={choose}
          onAcknowledge={acknowledge}
          onOpenSettings={settings}
        />
      </>,
    ),
  );
  return { choose, acknowledge, settings };
}
it("shows the effective model and effort and keeps the menu open after a choice", async () => {
  const h = await render();
  expect(koalaModelDoorForTest()?.model).toBe("Sonnet 4.6");
  await openChoice();
  expect(document.body.textContent).toContain("For you, in this chat with Legale");
  await click(document.querySelector('[role="option"][data-model="haiku"]'));
  expect(h.choose).toHaveBeenCalledWith(
    expect.objectContaining({ modelId: "haiku", thinkingLevel: null }),
  );
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
});
it("offers the agent default, other models and editable effort without a lock", async () => {
  const state = view();
  state.defaultFromAgent = true;
  state.choice = null;
  const h = await render(state);
  expect(container.querySelector("svg.lucide-lock-keyhole")).toBeNull();
  await openChoice();
  expect(document.body.textContent).not.toContain("Model fixed");
  expect(document.body.textContent).not.toContain("Effort fixed by the agent");
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  expect(document.body.textContent).toContain("Agent default: Sonnet 4.6 with high effort");
  await click(document.querySelector('[role="option"][data-model="haiku"]'));
  expect(h.choose).toHaveBeenCalledWith(expect.objectContaining({ modelId: "haiku" }));
  const effort = document.querySelector('fieldset[aria-label="Reasoning effort"]')!;
  const low = [...effort.querySelectorAll("button")].find(
    (button) => button.textContent === "Low",
  )!;
  expect(low.disabled).toBe(false);
  await click(low);
  expect(h.choose).toHaveBeenCalledWith(expect.objectContaining({ thinkingLevel: "low" }));
  await click(
    [...document.querySelectorAll('[role="option"]')].find((row) =>
      row.textContent?.includes("Default"),
    )!,
  );
  expect(h.choose).toHaveBeenCalledWith(null);
});
// Koala fork (20/11/2026): the agent's model Koala Gateway refuses (gpt-6.2-astra before it
// entered the catalog) reads as unavailable, with the admitted models listed under it.
it("marks an agent default Koala Gateway refuses as unavailable, above the admitted models", async () => {
  const state = view();
  state.defaultFromAgent = true;
  state.choice = null;
  state.defaultUnavailable = true;
  state.defaultModel = { ...state.defaultModel!, modelId: "gpt-9-future", name: "gpt-9-future" };
  state.effective = state.defaultModel;
  const h = await render(state);
  expect(koalaModelDoorForTest()?.model).toBe("gpt-9-future (unavailable)");
  await openChoice();
  const notice = document.querySelector("[data-koala-default-unavailable]");
  expect(notice?.textContent).toBe("gpt-9-future is unavailable. Choose a model to continue.");
  const defaultRow = [...document.querySelectorAll('[role="option"]')].find((row) =>
    row.textContent?.includes("Default"),
  );
  expect(defaultRow?.textContent).toContain("gpt-9-future is unavailable");
  expect(defaultRow?.textContent).not.toContain("Agent default");
  await click(document.querySelector('[role="option"][data-model="haiku"]'));
  expect(h.choose).toHaveBeenCalledWith(expect.objectContaining({ modelId: "haiku" }));
});
it("describes the account default when the agent follows settings", async () => {
  await render();
  await openChoice();
  expect(document.body.textContent).toContain("Sonnet 4.6 with high effort, from settings");
});
it("describes an agent default without effort levels", async () => {
  const state = view();
  state.defaultFromAgent = true;
  state.defaultModel = { ...state.defaultModel!, thinkingLevel: null, thinkingLevels: [] };
  await render(state);
  await openChoice();
  expect(document.body.textContent).toContain("Agent default: Sonnet 4.6");
  expect(document.body.textContent).not.toContain("from settings");
});
it.each([false, true])(
  "describes group defaults without naming one shared model (agent default: %s)",
  async (defaultFromAgent) => {
    const state = view();
    state.defaultFromAgent = defaultFromAgent;
    const h = await render(state, true);
    await openChoice();
    const row = document.querySelector('[role="option"]');
    expect(row?.textContent).toBe(
      "DefaultEach agent uses its own model, or the one from your settings",
    );
    await click(row);
    expect(h.choose).toHaveBeenCalledWith(null);
  },
);
it("acknowledges an unavailable model once, only after showing and closing the menu", async () => {
  const state = view();
  state.unavailableModel = "Old model";
  state.noticeId = "notice";
  const h = await render(state);
  expect(h.acknowledge).not.toHaveBeenCalled();
  await openChoice();
  expect(document.body.textContent).toContain(
    "Old model is unavailable. Choose a model to continue.",
  );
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
  await openChoice();
  await click(
    [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Go to settings",
    ) ?? null,
  );
  expect(h.settings).toHaveBeenCalled();
});
it("draws the empty state on a phone as a sheet with a round X and a wide «Go to settings»", async () => {
  // Comparison, ritocco 16: no handle and no small black button, but the sheets' X and capsule.
  window.matchMedia = vi.fn(
    (query: string) =>
      ({
        matches: query.includes("max-width"),
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  );
  const state = view();
  state.connections = [];
  state.effective = null;
  await render(state);
  await openChoice();
  const sheet = document.querySelector("[data-koala-model-choice]");
  expect(sheet?.querySelector("[data-koala-sheet-close]")).not.toBeNull();
  expect(sheet?.querySelector("[data-koala-model-empty]")).not.toBeNull();
  expect(sheet?.querySelector("[data-koala-model-empty-go]")?.textContent).toBe("Go to settings");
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
  await openChoice();
  expect(document.body.textContent).toContain(
    "Retired model is unavailable. Choose a model to continue.",
  );
});
it("moves between models with arrows and selects the focused model", async () => {
  const h = await render();
  await openChoice();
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
    await openChoice();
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
  // The «…» menu names the model and the effort in use on its two rows.
  await click(more());
  expect(document.querySelector('[data-koala-menu-action="model"]')?.textContent).toBe(
    "ModelSonnet 4.6",
  );
  expect(document.querySelector('[data-koala-menu-action="effort"]')?.textContent).toBe(
    "Reasoning effortHigh",
  );
  await click(document.querySelector('[data-koala-menu-action="model"]'));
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
it("shows subscription settings when the agent model has no owned connection", async () => {
  const state = view();
  state.defaultFromAgent = true;
  state.connections = [];
  state.choice = null;
  state.effective = { ...selected, credentialId: undefined, thinkingLevels: [] };
  await render(state);
  expect(koalaModelDoorForTest()).toMatchObject({ model: "Sonnet 4.6", effort: null });
  await openChoice();
  expect(document.body.textContent).not.toContain("Reasoning effort");
  expect(document.body.textContent).not.toContain("This model has no effort levels.");
  expect(document.body.textContent).toContain("No subscription connected");
});

it("keeps an unavailable preference marked until the person chooses a model", async () => {
  const state = view();
  state.unavailableChoice = { ...selected, thinkingLevels: [...selected.thinkingLevels] };
  state.connections = [];
  const h = await render(state);
  await openChoice();
  expect(document.body.textContent).toContain(
    `${selected.name} is unavailable. Choose a model to continue.`,
  );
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
it.each([null, "high"] as const)(
  "omits effort from the trigger when the model has no levels (saved %s)",
  async (thinkingLevel) => {
    const state = view();
    state.effective = { ...state.effective!, thinkingLevels: [], thinkingLevel };
    await render(state);
    expect(koalaModelDoorForTest()).toMatchObject({ model: "Sonnet 4.6", effort: null });
    await click(more());
    expect(document.querySelector('[data-koala-menu-action="effort"]')).toBeNull();
    expect(document.querySelector("svg.lucide-lock-keyhole")).toBeNull();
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
  await openChoice();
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
  await openChoice();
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
    await openChoice();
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
  await openChoice();
  const groups = [...document.querySelectorAll('[role="group"]')];
  expect(groups.map((group) => group.querySelector("p")?.textContent)).toEqual([
    "Gemini (Personale)",
    "Gemini (Lavoro)",
  ]);
  expect(groups[1]?.querySelector("p span")?.className).toContain("text-muted-foreground");
});

it("asks for the model of the agent or group, never of one chat", () => {
  // Koala: a personal chat carries its thread id; the model choice follows the agent across chats.
  const personal = chatModelTarget({ botId: "bot-1", threadId: "thread-1" });
  expect(personal).toEqual({ botId: "bot-1" });
  expect(ChatModelRequestSchema.safeParse({ target: personal }).success).toBe(true);
  expect(chatModelTarget({ groupId: "group-1" })).toEqual({ groupId: "group-1" });
});

it("offers the choice while the models load and after loading them failed", async () => {
  // No models yet: the «…» key is there at once, with a «Model» row that opens the choice.
  await act(async () =>
    root.render(
      <>
        <KoalaChatEndKeys inGroup={false} panelOpen={false} onTogglePanel={() => {}} />
        <ComposerModelPickerView
          value={null}
          group={false}
          error="Could not load models. Try again."
          onChoose={() => {}}
          onAcknowledge={() => {}}
          onOpenSettings={() => {}}
        />
      </>,
    ),
  );
  expect(koalaModelDoorForTest()).toMatchObject({ model: "", connect: false });
  await openChoice();
  expect(document.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not load models. Try again.",
  );
});
