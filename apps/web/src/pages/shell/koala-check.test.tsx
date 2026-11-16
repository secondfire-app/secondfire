// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type {
  KoalaCheck,
  KoalaCheckList,
  KoalaCheckOutcome,
  ThreadMessage,
} from "@rakazo/contracts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@rakazo/ui-web";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KoalaChecksClient } from "./koala-check-data";
import { KoalaChecksClientContext } from "./koala-check-data";
import type { KoalaCheckScopeValue } from "./koala-check-scope";
import { KoalaCheckMenuItem, KoalaCheckProvider, useKoalaCheckScope } from "./koala-check-scope";
import { KoalaChecksTab, KoalaChecksTabLabel } from "./koala-check-tab";

// Tests run the macro source: Trans renders its English children, as in the other shell tests.
vi.mock("@lingui/react/macro", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;

// Keep relative-day assertions deterministic when the suite runs around midnight.
const now = new Date("2026-11-16T12:00:00.000Z");
const iso = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();
const outcome = (
  checkId: string,
  verdict: KoalaCheckOutcome["verdict"],
  minutesAgo = 5,
  reason = "Chiede prima di agire.",
): KoalaCheckOutcome => ({
  id: `${checkId}-${verdict}-${minutesAgo}`,
  checkId,
  status: "done",
  verdict,
  reason,
  launchedBy: { userId: "marta", name: "Marta" },
  modelProvider: "anthropic",
  modelId: "claude",
  thinkingLevel: "medium",
  promptVersion: "abcdef123456",
  seriesId: null,
  createdAt: iso(minutesAgo),
  startedAt: iso(minutesAgo),
  finishedAt: iso(minutesAgo),
});
function check(id: string, extra: Partial<KoalaCheck> = {}): KoalaCheck {
  return {
    id,
    botId: "admin",
    situation: `Situazione ${id}`,
    expectedRule: `Regola ${id}`,
    sourceMessageId: null,
    createdBy: { userId: "marta", name: "Marta" },
    createdAt: iso(60 * 24 * 3),
    updatedAt: iso(60 * 24 * 3),
    state: "idle",
    latest: null,
    lastVerdict: null,
    ...extra,
  };
}
const passed = (id: string) => {
  const result = outcome(id, "passed");
  return check(id, { latest: result, lastVerdict: result });
};

const drafts: Record<string, string | null> = { m2: null, m4: "E le note spese?" };
function fakeClient(lists: KoalaCheckList[]): KoalaChecksClient & {
  [K in keyof KoalaChecksClient]: ReturnType<typeof vi.fn>;
} {
  let index = 0;
  const next = () => lists[Math.min(index++, lists.length - 1)]!;
  return {
    list: vi.fn(async () => next()),
    summary: vi.fn(async () => {
      const checks = lists[0]!.checks;
      return {
        total: checks.length,
        failed: checks.some((item) => item.lastVerdict?.verdict === "failed"),
      };
    }),
    draft: vi.fn(async ({ messageId }) => ({
      botId: messageId === "m4" ? "sales" : "admin",
      situation: drafts[messageId] ?? null,
    })),
    create: vi.fn(async (input) => ({ check: check("new", input), ruleSaved: true })),
    update: vi.fn(async (input) => ({ check: check(input.checkId) })),
    remove: vi.fn(async () => ({ ok: true as const })),
    run: vi.fn(async ({ checkId }) => ({
      result: { ...outcome(checkId, null), status: "running" as const, response: null },
      started: true,
    })),
    runAll: vi.fn(async () => ({ series: null, started: true })),
    stopAll: vi.fn(async () => ({ dropped: 2 })),
    result: vi.fn(async ({ checkId }) => {
      const found = lists.flatMap((list) => list.checks).find((item) => item.id === checkId);
      return {
        check: found ?? check(checkId),
        latest: found?.latest ? { ...found.latest, response: "Mando subito il sollecito." } : null,
        lastVerdict: found?.lastVerdict
          ? { ...found.lastVerdict, response: "Mando subito il sollecito." }
          : null,
      };
    }),
  } as never;
}

function wrap(client: KoalaChecksClient, children: ReactNode) {
  return (
    <QueryClientProvider client={queryClient}>
      <KoalaChecksClientContext.Provider value={{ client, pollMs: 15 }}>
        {children}
      </KoalaChecksClientContext.Provider>
    </QueryClientProvider>
  );
}
async function render(node: ReactNode) {
  await act(async () => root.render(node));
  await settle();
}
async function settle(ms = 0) {
  await act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
}
async function click(element: Element | null | undefined) {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
  await settle();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent?.trim() === label,
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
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
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  queryClient.clear();
  vi.useRealTimers();
});

const reply = (id: string, seq: number, botId: string, text: string): ThreadMessage => ({
  id,
  threadId: "t",
  seq,
  role: "bot",
  botId,
  blocks: [{ kind: "text", text }],
  createdAt: iso(1),
});
const ask = (id: string, seq: number, text: string): ThreadMessage => ({
  id,
  threadId: "t",
  seq,
  role: "user",
  blocks: [{ kind: "text", text }],
  createdAt: iso(2),
});
const groupMessages = [
  ask("m1", 1, "Manda il sollecito a Gamma Srl, sono in ritardo di 45 giorni."),
  reply("m2", 2, "admin", "Ho mandato il secondo sollecito."),
  ask("m3", 3, "E le note spese?"),
  reply("m4", 4, "sales", "Le mando a Luca."),
];

function Harness({
  messages,
  onScope,
}: {
  messages: ThreadMessage[];
  onScope?: (scope: KoalaCheckScopeValue) => void;
}) {
  const scope = useKoalaCheckScope({
    botName: (id) => ({ admin: "Amministrazione", sales: "Vendite" })[id],
    rightPanel: { setPanel: vi.fn(), openPanelInChat: vi.fn() },
    userId: "marta",
    spaceId: "space",
    activeBotId: undefined,
    inGroup: true,
    navigate: vi.fn(),
  });
  onScope?.(scope);
  return (
    <KoalaCheckProvider value={scope}>
      {messages.map((message) => (
        <DropdownMenu key={message.id}>
          <DropdownMenuTrigger data-testid={`menu-${message.id}`}>…</DropdownMenuTrigger>
          <DropdownMenuContent>
            <KoalaCheckMenuItem message={message} onSelect={() => {}} />
          </DropdownMenuContent>
        </DropdownMenu>
      ))}
    </KoalaCheckProvider>
  );
}

describe("Correct and remember", () => {
  const type = async (field: HTMLTextAreaElement, value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        field,
        value,
      );
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("leaves the situation empty, with the cursor in it, when the request is not certain", async () => {
    const client = fakeClient([{ checks: [], series: null, maxActive: 30 }]);
    let scope: KoalaCheckScopeValue | undefined;
    await render(wrap(client, <Harness messages={groupMessages} onScope={(s) => (scope = s)} />));
    await act(async () => scope!.correct(groupMessages[1]!));
    await settle(5);
    expect(client.draft).toHaveBeenCalledWith({ messageId: "m2" });
    const [situation, rule] = [...document.querySelectorAll("textarea")];
    expect(situation!.value).toBe("");
    await vi.waitFor(() => expect(document.activeElement).toBe(situation));
    expect(document.querySelector('[data-testid="koala-check-situation-hint"]')?.textContent).toBe(
      "Write the request Amministrazione answered badly.",
    );
    await type(rule!, "Chiedi a me.");
    expect(button("Save")!.disabled).toBe(true);
    await type(situation!, "Manda il sollecito a Gamma Srl.");
    expect(button("Save")!.disabled).toBe(false);
  });

  it("is offered on agents' replies in a group, never on a person's message, and saves for that agent", async () => {
    const client = fakeClient([{ checks: [], series: null, maxActive: 30 }]);
    await render(wrap(client, <Harness messages={groupMessages} />));
    await click(document.querySelector('[data-testid="menu-m1"]'));
    expect(document.querySelector('[data-testid="koala-check-correct"]')).toBeNull();
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    await click(document.querySelector('[data-testid="menu-m4"]'));
    await click(document.querySelector('[data-testid="koala-check-correct"]'));
    const dialog = document.querySelector('[data-testid="koala-check-dialog"]')!;
    expect(dialog.textContent).toContain("Correct and remember");
    expect(dialog.textContent).toContain("Koala saves it as a rule of Vendite");
    const [situation, rule] = [...dialog.querySelectorAll("textarea")];
    expect(situation!.value).toBe("E le note spese?");
    expect(dialog.textContent).toContain("It is the request Vendite answered. You can change it.");
    expect(rule!.value).toBe("");
    await vi.waitFor(() => expect(document.activeElement).toBe(rule));
    expect(button("Save")!.disabled).toBe(true);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        rule,
        "Le note spese vanno a Marta.",
      );
      rule!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(button("Save")!.disabled).toBe(false);
    await click(button("Save"));
    expect(client.create).toHaveBeenCalledWith({
      botId: "sales",
      situation: "E le note spese?",
      expectedRule: "Le note spese vanno a Marta.",
      sourceMessageId: "m4",
    });
    expect(document.querySelector('[data-testid="koala-check-dialog"]')).toBeNull();
  });

  it("keeps Save off with the line about the cap once the agent has 30 checks, reading the count once", async () => {
    const full = Array.from({ length: 30 }, (_, index) =>
      check(`c${index}`, { state: index === 0 ? "running" : "queued" }),
    );
    const client = fakeClient([
      {
        checks: full,
        maxActive: 30,
        series: {
          id: "s",
          startedBy: { userId: "marta", name: "Marta" },
          total: 30,
          done: 0,
          runningCheckId: "c0",
        },
      },
    ]);
    let scope: KoalaCheckScopeValue | undefined;
    await render(wrap(client, <Harness messages={groupMessages} onScope={(s) => (scope = s)} />));
    await act(async () => scope!.correct(groupMessages[3]!));
    await settle(80);
    // A series is running, yet the form neither lists the checks nor rereads on a timer.
    expect(client.list).not.toHaveBeenCalled();
    expect(client.summary).toHaveBeenCalledTimes(1);
    const rule = document.querySelectorAll("textarea")[1]!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        rule,
        "Chiedi a me.",
      );
      rule.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="koala-check-cap"]')?.textContent).toContain(
      "You have reached 30 checks for this agent: delete one.",
    );
    expect(button("Save")!.disabled).toBe(true);
    expect(rule.disabled).toBe(false);
  });
});

describe("Checks tab", () => {
  const eight: KoalaCheckList = {
    series: null,
    maxActive: 30,
    checks: [
      check("failed", {
        latest: outcome("failed", "failed"),
        lastVerdict: outcome("failed", "failed"),
      }),
      check("never"),
      passed("p1"),
      passed("p2"),
      passed("p3"),
      passed("p4"),
      passed("p5"),
      passed("p6"),
    ],
  };

  it("counts respected checks and marks results by shape, the label never listing the checks", async () => {
    const client = fakeClient([eight]);
    await render(wrap(client, <KoalaChecksTabLabel botId="admin" />));
    expect(client.list).not.toHaveBeenCalled();
    await render(
      wrap(
        client,
        <>
          <KoalaChecksTabLabel botId="admin" />
          <KoalaChecksTab botId="admin" botName="Amministrazione" />
        </>,
      ),
    );
    expect(document.querySelector('[data-testid="koala-checks-summary"]')?.textContent).toBe(
      "6 of 8 respected",
    );
    expect(text()).toContain(
      "The try takes no real action: the agent says what it would do, without tools.",
    );
    const marks = [...document.querySelectorAll("[data-koala-check-mark]")].map((mark) =>
      mark.getAttribute("data-koala-check-mark"),
    );
    expect(marks.slice(0, 3)).toEqual(["failed", "never", "passed"]);
    expect(text()).toContain("Not respected");
    expect(text()).toContain("by Marta,");
    expect(document.querySelector('[data-testid="koala-checks-failed-dot"]')).not.toBeNull();
    await settle(60);
    expect(client.list).toHaveBeenCalledTimes(1);
  });

  it("lights the dot from one light read when the agent panel opens, with a text for screen readers", async () => {
    const client = fakeClient([eight]);
    await render(wrap(client, <KoalaChecksTabLabel botId="admin" />));
    await settle(40);
    expect(client.list).not.toHaveBeenCalled();
    expect(client.summary).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="koala-checks-failed-dot"]')).not.toBeNull();
    expect(text()).toContain("one check not respected");
  });

  it("shows a try that could not run without its time when closed, and the earlier result in the past when open", async () => {
    const error = {
      ...outcome("e", "error", 2, "Per provare serve un abbonamento."),
      status: "done" as const,
    };
    const earlier = outcome("e", "passed", 30);
    const list: KoalaCheckList = {
      series: null,
      maxActive: 30,
      checks: [
        check("e", { latest: error, lastVerdict: earlier }),
        check("n", { latest: { ...error, checkId: "n", id: "n-error" }, lastVerdict: null }),
      ],
    };
    const client = fakeClient([list]);
    client.result.mockImplementation(async ({ checkId }: { checkId: string }) => {
      const found = list.checks.find((item) => item.id === checkId)!;
      return {
        check: found,
        latest: found.latest ? { ...found.latest, response: null } : null,
        lastVerdict: found.lastVerdict
          ? { ...found.lastVerdict, response: "Chiederei a te." }
          : null,
      };
    });
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    const rows = document.querySelectorAll('[data-testid="koala-check-row"]');
    expect(rows[0]!.getAttribute("data-status")).toBe("try-failed");
    expect(rows[0]!.textContent).toContain("Try failedby Marta,");
    await click(rows[0]!.querySelector("button[aria-expanded]"));
    await settle(5);
    const failure = document.querySelector('[data-testid="koala-check-failure"]')!;
    expect(failure.textContent).toContain("Try failed, today");
    expect(failure.textContent).toContain("Per provare serve un abbonamento.");
    expect(failure.textContent).toContain("Last successful try: today");
    expect(text()).toContain("What it would have done");
    expect(text()).toContain("Why it was respected");
    await click(rows[1]!.querySelector("button[aria-expanded]"));
    await settle(5);
    expect(document.querySelector('[data-testid="koala-check-last-done"]')).toBeNull();
    expect(text()).not.toContain("What it would have done");
    expect(text()).not.toContain("Not tried yet.");
  });

  it("lets a later result or a new series replace a try that could not start", async () => {
    const tried = outcome("never", "passed", 0);
    const client = fakeClient([eight]);
    client.run.mockRejectedValueOnce(new Error("Per provare i controlli serve un abbonamento."));
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    const status = () =>
      document.querySelectorAll('[data-testid="koala-check-row"]')[1]?.getAttribute("data-status");
    await click(document.querySelectorAll('[data-testid="koala-check-row-run"]')[1]);
    expect(status()).toBe("try-failed");
    await click(button("Try all again"));
    expect(status()).toBe("never");
    client.run.mockRejectedValueOnce(new Error("Per provare i controlli serve un abbonamento."));
    await click(document.querySelectorAll('[data-testid="koala-check-row-run"]')[1]);
    expect(status()).toBe("try-failed");
    client.list.mockResolvedValue({
      ...eight,
      checks: eight.checks.map((item) =>
        item.id === "never"
          ? {
              ...item,
              latest: { ...tried, createdAt: new Date(Date.now() + 1000).toISOString() },
              lastVerdict: { ...tried, createdAt: new Date(Date.now() + 1000).toISOString() },
            }
          : item,
      ),
    });
    await act(async () => queryClient.invalidateQueries());
    await settle(10);
    expect(
      [...document.querySelectorAll('[data-testid="koala-check-row"]')]
        .find((row) => row.textContent?.includes("Regola never"))
        ?.getAttribute("data-status"),
    ).toBe("passed");
  });

  it("opens one check with the agent's answer, the reason and the judgment line", async () => {
    const client = fakeClient([eight]);
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    const rows = document.querySelectorAll('[data-testid="koala-check-row"] button[aria-expanded]');
    await click(rows[0]);
    await settle(5);
    expect(text()).toContain("What it would do now");
    expect(text()).toContain("Mando subito il sollecito.");
    expect(text()).toContain("Why it is not respected");
    expect(text()).toContain("Judgment given by Koala, it can be wrong.");
    await click(rows[1]);
    await settle(5);
    expect(document.querySelectorAll('[aria-expanded="true"]')).toHaveLength(1);
    expect(text()).toContain("Not tried yet.");
  });

  it("rereads only while something waits or runs, then stops by itself", async () => {
    const running: KoalaCheckList = {
      maxActive: 30,
      series: {
        id: "s",
        startedBy: { userId: "marta", name: "Marta" },
        total: 3,
        done: 1,
        runningCheckId: "b",
      },
      checks: [passed("a"), check("b", { state: "running" }), check("c", { state: "queued" })],
    };
    const done: KoalaCheckList = {
      maxActive: 30,
      series: null,
      checks: [passed("a"), passed("b"), passed("c")],
    };
    const client = fakeClient([running, running, done]);
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    expect(document.querySelector('[data-testid="koala-checks-summary"]')?.textContent).toBe(
      "Try 2 of 3",
    );
    expect(button("Stop")).toBeTruthy();
    const states = [...document.querySelectorAll('[data-testid="koala-check-row"]')].map((row) =>
      row.getAttribute("data-status"),
    );
    expect(states).toEqual(["passed", "running", "queued"]);
    await click(button("Stop"));
    expect(client.stopAll).toHaveBeenCalledWith({ botId: "admin" });
    await settle(150);
    const calls = client.list.mock.calls.length;
    expect(document.querySelector('[data-testid="koala-checks-summary"]')?.textContent).toBe(
      "3 of 3 respected",
    );
    await settle(150);
    expect(client.list.mock.calls.length).toBe(calls);
  });

  it("tries all, deletes after confirming, and shows a try that could not start", async () => {
    const client = fakeClient([eight]);
    client.run.mockRejectedValueOnce(new Error("Per provare i controlli serve un abbonamento."));
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    await click(button("Try all again"));
    expect(client.runAll).toHaveBeenCalledWith({ botId: "admin" });
    await click(document.querySelectorAll('[data-testid="koala-check-row-run"]')[1]);
    expect(client.run).toHaveBeenCalledWith({ checkId: "never" });
    expect(
      document.querySelectorAll('[data-testid="koala-check-row"]')[1]?.getAttribute("data-status"),
    ).toBe("try-failed");
    expect(text()).toContain("Try failed");
    await click(
      document.querySelectorAll('[data-testid="koala-check-row"] button[aria-expanded]')[0],
    );
    await click(button("Delete"));
    expect(text()).toContain("Delete this check?");
    expect(text()).toContain("“Regola failed” can no longer be tried again.");
    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-slot="alert-dialog-action"], button'),
    ].filter((item) => item.textContent?.trim() === "Delete");
    await click(confirm.at(-1));
    expect(client.remove).toHaveBeenCalledWith({ checkId: "failed" });
  });

  it("ages times each minute while the tab is open, with no call to the service", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    try {
      const fresh = outcome("f", "passed", 0.5);
      const client = fakeClient([
        {
          series: null,
          maxActive: 30,
          checks: [check("f", { latest: fresh, lastVerdict: fresh })],
        },
      ]);
      await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
      const row = () => document.querySelector('[data-testid="koala-check-row"]')!.textContent;
      expect(row()).toContain("Respected, now");
      const calls = client.list.mock.calls.length;
      await act(async () => vi.advanceTimersByTime(61_000));
      expect(row()).not.toContain("Respected, now");
      expect(row()).toContain("Respected, today");
      expect(client.list.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("explains how a check is born when there are none", async () => {
    const client = fakeClient([{ checks: [], series: null, maxActive: 30 }]);
    await render(wrap(client, <KoalaChecksTab botId="admin" botName="Amministrazione" />));
    expect(text()).toContain("No checks yet");
    expect(text()).toContain("When Amministrazione gets something wrong");
    expect(button("Try all again")).toBeUndefined();
  });
});
