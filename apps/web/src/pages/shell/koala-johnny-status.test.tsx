// @vitest-environment jsdom

import type { KoalaJohnnyChatStatus } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
// The Italian words a person reads, as the Italian catalog has them.
const italian: Record<string, string> = {
  "Johnny received the message": "Johnny ha ricevuto il messaggio",
  "Johnny is working": "Johnny sta lavorando",
  "Johnny: ": "Johnny: ",
  "Johnny has not answered yet": "Johnny non ha ancora risposto",
  "Johnny is not connected now": "Johnny non è collegato ora",
  "Johnny is not connected right now. The message stays in the queue: he answers as soon as he is back.":
    "Johnny non è collegato adesso. Il messaggio resta in coda: risponde appena torna.",
};
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) => {
    if (parts[0] === "for " && parts[1] === " min") return `da ${values[0]} min`;
    const head = italian[parts[0] ?? ""] ?? parts[0] ?? "";
    return parts.slice(1).reduce((text, part, index) => text + (values[index] ?? "") + part, head);
  };
  return { useLingui: () => ({ t, i18n: { locale: "it" } }) };
});
vi.mock("@rakazo/ui-web", () => ({
  GroupAvatar: ({ members, size }: { members: Array<{ name?: string }>; size: number }) => (
    <span data-testid="avatar" data-size={size} data-names={members.map((m) => m.name).join(",")} />
  ),
  BotAvatar: () => null,
}));
type Read = { status: KoalaJohnnyChatStatus | null; now: string };
const api = vi.hoisted(() => ({
  read: { data: undefined as Read | undefined, dataUpdatedAt: 0 },
  asked: [] as Array<Record<string, unknown>>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: Record<string, unknown>) => {
    api.asked.push(options);
    return api.read;
  },
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaJohnnyStatus: { get: { queryOptions: (options: unknown) => options } },
  }),
}));

const { KoalaJohnnyStatusLine } = await import("./koala-johnny-status");

const start = Date.parse("2026-11-22T09:00:00.000Z");
const at = (ms: number) => new Date(start + ms).toISOString();
const aCase = (patch: Partial<KoalaJohnnyChatStatus> = {}): KoalaJohnnyChatStatus => ({
  caseId: "caso-inventato",
  createdAt: at(0),
  confirmBy: at(60_000),
  deliveredAt: null,
  lastActivityAt: null,
  note: null,
  bridgeConnected: true,
  ...patch,
});
/** What the server answered, read at this moment of the device's clock. */
function answered(status: KoalaJohnnyChatStatus | null, serverNow = Date.now()) {
  api.read = {
    data: { status, now: new Date(serverNow).toISOString() },
    dataUpdatedAt: Date.now(),
  };
}

const cleanups: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start + 2_000);
  api.asked.length = 0;
  api.read = { data: undefined, dataUpdatedAt: 0 };
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
  vi.useRealTimers();
});

async function show(onChange?: () => void) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const draw = () =>
    act(() => root.render(<KoalaJohnnyStatusLine threadId="chat-inventata" onChange={onChange} />));
  await draw();
  cleanups.push(() => {
    root.unmount();
    host.remove();
  });
  const line = () => host.querySelector('[data-testid="koala-johnny-status"]');
  return { host, line, draw, text: () => host.querySelector('[role="status"]')?.textContent };
}
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("the line of Johnny's state in a chat", () => {
  it("shows nothing without an open case, and nothing while the answer is on its way", async () => {
    const empty = await show();
    expect(empty.line()).toBeNull();
    answered(null);
    await empty.draw();
    expect(empty.line()).toBeNull();
    expect(empty.host.textContent).toBe("");
  });

  it("says Johnny received the message, without anything that moves", async () => {
    answered(aCase());
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("received");
    expect(view.text()).toBe("Johnny ha ricevuto il messaggio");
    // A fact, not work in progress: no shimmer, no dots.
    expect(view.host.querySelector(".text-shimmer")).toBeNull();
    expect(view.host.querySelector("[data-koala-working-dots]")).toBeNull();
  });

  it("says «working» with animated dots once the bridge confirmed, then the minutes", async () => {
    answered(aCase({ deliveredAt: at(1_000) }));
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("working");
    expect(view.text()).toBe("Johnny sta lavorando...");
    expect(view.host.querySelector("[data-koala-working-dots]")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(view.host.querySelector(".text-shimmer")?.textContent).toBe("Johnny sta lavorando");
    // Under a minute there is no time; after it, «da 1 min», «da 3 min».
    await pass(58_000);
    expect(view.text()).toBe("Johnny sta lavorando...");
    await pass(1_500);
    expect(view.text()).toBe("Johnny sta lavorando...da 1 min");
    await pass(2 * 60_000);
    expect(view.text()).toBe("Johnny sta lavorando...da 3 min");
    expect(view.host.querySelector(".tabular-nums")?.textContent).toBe("da 3 min");
  });

  it("shows the direction's note in place of «working», on one line that truncates", async () => {
    const note = "sto guardando la schermata e i registri del server per capire dove si ferma";
    answered(aCase({ deliveredAt: at(1_000), lastActivityAt: at(1_500), note }));
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("note");
    expect(view.text()).toBe(`Johnny: ${note}`);
    const label = view.host.querySelector('[role="status"] [title]');
    expect(label?.className).toContain("truncate");
    expect(label?.getAttribute("title")).toBe(`Johnny: ${note}`);
    expect(view.host.querySelector("[data-koala-working-dots]")).toBeNull();
  });

  it("says «not connected» when the bridge is not connected, never «working»", async () => {
    answered(aCase({ bridgeConnected: false }));
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("offline");
    // Short enough to fit a phone whole: the long sentence was cut at «Il messaggi…».
    expect(view.text()).toBe("Johnny non è collegato ora");
    expect(view.host.querySelector(".text-shimmer")).toBeNull();
  });

  it("opens the whole sentence of «not connected» at a tap, and folds it back at the next", async () => {
    answered(aCase({ bridgeConnected: false }));
    const view = await show();
    const key = () => view.host.querySelector<HTMLButtonElement>('[role="status"] button');
    const long =
      "Johnny non è collegato adesso. Il messaggio resta in coda: risponde appena torna.";
    expect(key()?.textContent).toBe("Johnny non è collegato ora");
    expect(key()?.className).toContain("truncate");
    expect(key()?.getAttribute("aria-expanded")).toBe("false");
    // Who points at it, or listens to it, gets the whole sentence without opening.
    expect(key()?.getAttribute("title")).toBe(long);
    await act(() => key()?.click());
    expect(key()?.textContent).toBe(long);
    expect(key()?.className).not.toContain("truncate");
    expect(key()?.className).toContain("whitespace-normal");
    expect(key()?.getAttribute("aria-expanded")).toBe("true");
    await act(() => key()?.click());
    expect(key()?.textContent).toBe("Johnny non è collegato ora");
    expect(key()?.className).toContain("truncate");
    // The short lines are plain words: nothing to open.
    answered(aCase({ deliveredAt: at(1_000) }));
    await view.draw();
    expect(key()).toBeNull();
  });

  it("passes from «received» to «not connected» after 60 seconds, by itself", async () => {
    answered(aCase());
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("received");
    await pass(57_000);
    expect(view.line()?.getAttribute("data-phase")).toBe("received");
    await pass(1_200);
    expect(view.line()?.getAttribute("data-phase")).toBe("offline");
  });

  it("says «has not answered yet» 15 minutes after the hand-over without a note", async () => {
    answered(aCase({ deliveredAt: at(0) }));
    const view = await show();
    await pass(14 * 60_000 + 55_000);
    expect(view.line()?.getAttribute("data-phase")).toBe("working");
    await pass(4_000);
    expect(view.line()?.getAttribute("data-phase")).toBe("silent");
    expect(view.text()).toBe("Johnny non ha ancora risposto");
  });

  it("counts on the server's clock, whatever the device's says", async () => {
    // The device is ten minutes ahead: the case is still two seconds old for the server.
    vi.setSystemTime(start + 10 * 60_000);
    answered(aCase(), start + 2_000);
    const view = await show();
    expect(view.line()?.getAttribute("data-phase")).toBe("received");
  });

  it("leaves when the case closes, and tells the transcript every time it changes", async () => {
    const changed = vi.fn();
    answered(aCase());
    const view = await show(changed);
    const first = changed.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    answered(aCase({ deliveredAt: at(3_000) }));
    await view.draw();
    expect(view.line()?.getAttribute("data-phase")).toBe("working");
    expect(changed.mock.calls.length).toBeGreaterThan(first);
    const second = changed.mock.calls.length;
    answered(null);
    await view.draw();
    expect(view.line()).toBeNull();
    expect(changed.mock.calls.length).toBeGreaterThan(second);
  });

  it("asks once and never on a timer: the chat's own events ask again", async () => {
    answered(aCase());
    await show();
    const options = api.asked.at(-1)!;
    expect(options).toMatchObject({
      input: { threadId: "chat-inventata" },
      enabled: true,
      staleTime: Number.POSITIVE_INFINITY,
    });
    expect(options.refetchInterval).toBeUndefined();
  });

  it("draws Johnny's koala smaller than an agent's, in the agents' line", async () => {
    answered(aCase());
    const view = await show();
    const avatar = view.host.querySelector('[data-testid="avatar"]');
    expect(avatar?.getAttribute("data-names")).toBe("Johnny");
    expect(avatar?.getAttribute("data-size")).toBe("22");
    const row = view.host.querySelector('[role="status"]');
    expect(row?.className).toContain("min-h-10");
    expect(row?.className).toContain("min-w-0");
  });
});
