// @vitest-environment jsdom

import { deferred } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import type { NavigateFunction } from "react-router-dom";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

let account = deferred<unknown>();
const billing = vi.hoisted(() => ({ showPlans: vi.fn() }));

vi.mock("../../components/billing/SubscriptionGate", () => ({ useBilling: () => billing }));

vi.mock("../../lib/query/rpc", () => ({
  selectedSpaceId: () => null,
  rpc: {
    onboarding: { firstBot: vi.fn() },
    billing: {
      selectFunding: vi.fn(async () => ({ ok: true })),
      status: vi.fn(async () => ({ funding: null })),
    },
    me: vi.fn(() => {
      account = deferred();
      return account.promise;
    }),
    models: {
      organizationConnections: {
        available: vi.fn(async () => ({ canManage: true, selectedId: null, connections: [] })),
      },
      list: vi.fn(async () => [
        {
          provider: "openai-compatible",
          providerName: "OpenAI-compatible",
          id: "",
          label: "Custom",
          billing: "API key",
        },
      ]),
      probeOpenAiCompatible: vi.fn(async () => ({
        models: Array.from({ length: 11 }, (_, index) => `found-${index}`),
      })),
    },
  },
}));
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) => String.raw(parts, ...values);
  return {
    useLingui: () => ({ t }),
    Trans: ({ children }: { children?: ReactNode }) => children,
    Plural: ({ one, other, value }: { one: string; other: string; value: number }) =>
      value === 1 ? one : other,
  };
});

import { rpc } from "../../lib/query/rpc";
import { OnboardingPage } from "./Onboarding";

const roots = new Set<Root>();

function mountRoot(host = document.body.appendChild(document.createElement("div"))) {
  const root = createRoot(host);
  roots.add(root);
  return root;
}

async function cleanup() {
  await act(async () => {
    for (const root of roots) root.unmount();
    roots.clear();
    // Session stores defer their cleanup after the last subscriber leaves. Run it
    // while jsdom still owns window, before restoring real timers and globals.
    await vi.runOnlyPendingTimersAsync();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(null)),
  );
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = () => {};
});
afterEach(async () => {
  try {
    await cleanup();
  } finally {
    document.body.innerHTML = "";
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it("marks onboarding as usable for the desktop only once a step shows", async () => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  const marked = () => host.querySelector('[data-rakazo-surface="onboarding"]');
  expect(marked()).toBeNull();

  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  expect(host.querySelector("h1")?.textContent).toBe("Connect a model");
  expect(marked()).not.toBeNull();
});

it("recovers a failed discovery and searches a long custom endpoint list during onboarding", async () => {
  const probe = vi.mocked(rpc.models.probeOpenAiCompatible);
  probe.mockClear();
  probe.mockRejectedValueOnce(new Error("Temporary discovery failure"));
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  await act(async () => document.querySelector<HTMLElement>('[aria-label="Provider"]')!.click());
  await act(async () =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent === "OpenAI-compatible")!
      .click(),
  );
  const change = async (label: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await change("OpenAI-compatible server URL", "https://models.example.test/v1");
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Find models")!
      .click(),
  );
  await act(async () =>
    vi.waitFor(() => expect(rpc.models.probeOpenAiCompatible).toHaveBeenCalled()),
  );
  expect(document.body.textContent).toContain("Temporary discovery failure");
  await act(async () =>
    [...document.querySelectorAll("button")]
      .find((button) => button.textContent === "Find models")!
      .click(),
  );
  expect(probe).toHaveBeenCalledTimes(2);
  expect(probe).toHaveBeenLastCalledWith(
    expect.objectContaining({
      baseUrl: "https://models.example.test/v1",
      apiProtocol: "chat-completions",
    }),
  );
  await act(async () =>
    document.querySelector<HTMLElement>('[aria-label="Models from server"]')!.click(),
  );
  await change("Search models", "found-10");
  expect([...document.querySelectorAll("[cmdk-item]")].map((row) => row.textContent)).toEqual([
    "found-10",
    "Other model…",
  ]);
  await act(async () => document.querySelector<HTMLElement>("[cmdk-item]")!.click());
  expect(document.querySelector('[aria-label="Models from server"]')?.textContent).toBe("found-10");
});

it("offers Anthropic API but no retired Claude subscription in onboarding", async () => {
  vi.mocked(rpc.models.list).mockResolvedValueOnce([
    {
      provider: "anthropic",
      providerName: "Anthropic",
      id: "claude-fixture",
      label: "Claude",
      billing: "API key",
      auth: "api-key",
    },
    {
      provider: "openai-codex",
      providerName: "OpenAI Codex",
      id: "gpt-fixture",
      label: "GPT",
      billing: "Subscription",
      auth: "oauth",
      signIn: "auth-url",
    },
  ]);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/onboarding/model"]}>
          <Routes>
            <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
    );
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Provider"]')!.click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).not.toContain("Claude subscription");
    expect(options.map((option) => option.textContent)).toContain("ChatGPT subscription");
    const anthropic = options.find((option) => option.textContent === "Anthropic API");
    expect(anthropic).toBeDefined();
    await act(async () => anthropic!.click());
    expect(document.querySelector('input[id$="-api-key"]')).not.toBeNull();
  } finally {
    act(() => root.unmount());
  }
});

it("offers exactly Claude, ChatGPT and Grok subscriptions when the server allows only those", async () => {
  vi.mocked(rpc.models.list).mockResolvedValueOnce([
    {
      provider: "anthropic",
      providerName: "Anthropic",
      id: "claude-fixture",
      label: "Claude",
      billing: "",
      auth: "oauth",
      signIn: "auth-url",
      oauthLabel: "Accedi con Claude",
    },
    {
      provider: "openai-codex",
      providerName: "OpenAI Codex",
      id: "gpt-fixture",
      label: "GPT",
      billing: "",
      auth: "oauth",
      signIn: "device-code",
    },
    {
      provider: "xai",
      providerName: "xAI",
      id: "grok-fixture",
      label: "Grok",
      billing: "",
      auth: "oauth",
      signIn: "device-code",
    },
  ]);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/onboarding/model"]}>
          <Routes>
            <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
    );
    await act(async () => document.querySelector<HTMLElement>('[aria-label="Provider"]')!.click());
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      "ChatGPT subscription",
      "Claude subscription",
      "Grok",
    ]);
    await act(async () => options[1]!.click());
    expect(document.querySelector('input[id$="-api-key"]')).toBeNull();
    const signIn = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Accedi con Claude",
    );
    expect(signIn).toBeDefined();
    expect(signIn?.disabled).toBe(false);
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  [
    "arrives",
    () => account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  ],
  ["fails", () => account.reject(new Error("offline"))],
])("stays on the next page when the account read %s after leaving", async (_outcome, settle) => {
  const router = {} as { navigate: NavigateFunction; pathname: string };
  function Router() {
    router.navigate = useNavigate();
    router.pathname = useLocation().pathname;
    return null;
  }
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Router />
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/sign-in" element={null} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () => router.navigate("/sign-in"));
  expect(router.pathname).toBe("/sign-in");

  await act(async () => settle());
  expect(router.pathname).toBe("/sign-in");
});

it.each([
  ["opens the first bot the server made", "chief-1", "/app/chief-1"],
  ["opens the Space as it is when the server made none", null, "/app"],
])("%s", async (_name, botId, path) => {
  vi.mocked(rpc.onboarding.firstBot).mockResolvedValue({ botId });
  const host = document.body.appendChild(document.createElement("div"));
  const root = mountRoot(host);
  let pathname = "";
  function Location() {
    pathname = useLocation().pathname;
    return null;
  }
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/app/*" element={null} />
        </Routes>
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: false, needsSignupSurvey: false, billingEnabled: false }),
  );
  await vi.waitFor(() => expect(pathname).toBe(path));
  expect(rpc.onboarding.firstBot).toHaveBeenCalledOnce();
});

it("keeps the linked pricing plan when onboarding takes a user with access to their first bot", async () => {
  const firstBot = deferred<{ botId: string }>();
  vi.mocked(rpc.onboarding.firstBot).mockReturnValueOnce(firstBot.promise);
  const root = mountRoot();
  let destination = "";
  function Location() {
    const { pathname, search } = useLocation();
    destination = pathname + search;
    return null;
  }
  const search = "?plans=pro&interval=month";
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/onboarding${search}`]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
          <Route path="/app/*" element={null} />
        </Routes>
        <Location />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: false, needsSignupSurvey: false, billingEnabled: true }),
  );
  expect(destination).toBe(`/onboarding${search}`);

  await act(async () => firstBot.resolve({ botId: "chief-1" }));
  expect(destination).toBe(`/app/chief-1${search}`);
});

it("cleans up the account session before the browser globals are torn down", async () => {
  const removeListener = vi.spyOn(window, "removeEventListener");
  const root = mountRoot();
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/onboarding"]}>
        <Routes>
          <Route path="/onboarding/:step?" element={<OnboardingPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    account.resolve({ needsModel: true, needsSignupSurvey: false, billingEnabled: false }),
  );
  expect(document.querySelector('[aria-label="Account"]')).not.toBeNull();

  await cleanup();

  // Model environment teardown without relying on a race with the real clock.
  const browserWindow = window;
  vi.stubGlobal("window", undefined);
  Reflect.deleteProperty(globalThis, "window");
  try {
    await vi.runOnlyPendingTimersAsync();
  } finally {
    vi.stubGlobal("window", browserWindow);
  }
  expect(removeListener).toHaveBeenCalledWith("storage", expect.any(Function));
});
