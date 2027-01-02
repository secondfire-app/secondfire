// @vitest-environment jsdom
import type { MessageBlock } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  at,
  bot,
  card,
  endWindow,
  openApp,
  part,
  press,
  shows,
  standInServer,
  startWindow,
  text,
  USER,
} from "../look.test-support";

beforeEach(() => startWindow());
afterEach(endWindow);

const stopped = Array.from({ length: 30 }, (_, index) =>
  bot(`desk-${index}`, `Desk ${index}`, {
    threadStatus: "waiting_takeover",
    conversationMode: "shared",
  }),
);
const takeovers = stopped.map(({ id, threadId }) => ({ botId: id, threadId, groupId: null }));
const quote = card(stopped[0]!, "Send quote 14");

it.each(["first read", "refresh"])(
  "times out a silent request page on the %s and recovers on the next signal",
  async (phase) => {
    // Native AbortSignal timers run outside the fake clock.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);
      return controller.signal;
    });
    const server = standInServer({ bots: stopped.slice(0, 3), cards: [quote] });
    if (phase === "refresh") {
      await openApp("/app");
      await shows("1 waits for you");
    }

    const firstPage = deferred();
    const next = { threadId: quote.threadId, seq: 1, createdAt: at(12) };
    let pages = 0;
    server.answers["dashboard/list"] = async () => {
      pages++;
      if (phase === "first read" || pages === 2) return new Promise(() => {});
      await firstPage.promise;
      return { items: [quote], pendingCount: 1, bots: [], home: { takeovers: [], next } };
    };
    if (phase === "first read") await openApp("/app");
    else server.signal({ type: "runs" });
    // The page loads in parts, so its first read can take as long as any other wait here.
    await vi.waitFor(() => expect(pages).toBe(1), 5_000);
    if (phase === "refresh") {
      await vi.advanceTimersByTimeAsync(10_000);
      firstPage.resolve();
      await vi.waitFor(() => expect(pages).toBe(2));
    }
    // A slow but successful page must not use up the next page's time.
    await vi.advanceTimersByTimeAsync(25_000);
    expect(text()).not.toContain("Not up to date");
    await vi.advanceTimersByTimeAsync(5_000);
    await shows("Not up to date", "Retry");
    expect(text()).not.toMatch(/Nothing waits|Nothing to confirm|\d+ waits? for you/);
    expect(pages).toBe(phase === "first read" ? 1 : 2);

    const recovery = deferred();
    server.answers["dashboard/list"] = async () => {
      pages++;
      await recovery.promise;
      const items = [quote, card(stopped[1]!, "Review the order")];
      return { items, pendingCount: items.length, bots: [], home: { takeovers: [] } };
    };
    server.signal({ type: "runs" });
    await vi.waitFor(() => expect(pages).toBe(phase === "first read" ? 2 : 3));
    // A follow-up read can stall too. It has not yet made the list current.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(text()).toContain("Not up to date");
    recovery.resolve();
    await shows("2 wait for you", "Review the order");
    expect(text()).not.toContain("Not up to date");
  },
  15_000,
);

it("finishes a paged count through repeated signals and then reads the latest requests once", async () => {
  const server = standInServer({ bots: stopped.slice(0, 3) });
  const lastPage = deferred();
  const update = deferred();
  const pages: number[] = [];
  const next = { threadId: quote.threadId, seq: 1, createdAt: at(12) };
  server.answers["dashboard/list"] = async ({ home }) => {
    const continued = home && typeof home === "object" && "before" in home;
    pages.push(continued ? 2 : 1);
    if (pages.length === 1)
      return { items: [quote], pendingCount: 1, bots: [], home: { takeovers: [], next } };
    if (continued) await lastPage.promise;
    else await update.promise;
    const items = continued ? [card(stopped[1]!, "Review the order")] : [quote];
    return { items, pendingCount: items.length, bots: [], home: { takeovers: [] } };
  };
  await openApp("/app");
  await vi.waitFor(() => expect(pages).toContain(2));
  const rosters = () => server.requests.filter((path) => path === "spaces/list").length;
  const before = rosters();
  for (let i = 0; i < 5; i++) server.signal({ type: "runs" });
  // The roster refresh tells us the stream has delivered the preceding signals.
  server.signal({ type: "roster" });
  await vi.waitFor(() => expect(rosters()).toBeGreaterThan(before));
  expect(text()).not.toMatch(/Nothing waits|Nothing to confirm|\d+ waits? for you/);
  expect(pages).toEqual([1, 2]);
  lastPage.resolve();
  await shows("2 wait for you", "Review the order");
  update.resolve();
  await shows("1 waits for you", "Send quote 14");
  expect(pages).toEqual([1, 2, 1]);
  expect(text()).not.toContain("Review the order");
}, 15_000);

it.each([false, true])(
  "lists every computer request with its chat and keeps cards separate (mixed %s)",
  async (mixed) => {
    const bots = stopped.map((item) => ({ ...item, conversationMode: "private" as const }));
    const items = mixed ? [quote] : [];
    const server = standInServer({ bots });
    server.answers["dashboard/list"] = () => ({
      items,
      bots: [],
      pendingCount: items.length,
      home: { takeovers },
    });
    const path = await openApp("/app");
    await shows("Desk 1");
    const more = await vi.waitFor(() => {
      const button = document.querySelector<HTMLElement>(".look-more");
      expect(button).toBeTruthy();
      return button!;
    });
    more.click();
    const list = await part("home-list-requests");
    expect(path()).toBe("/app");
    expect(list.querySelectorAll("li")).toHaveLength(30 + items.length);
    const links = [...list.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    expect(links).toContain("/app/desk-29");
    if (mixed) expect(links).toContain("/app/dashboard?card=message-desk-0%3A0");
    expect(server.requests).not.toContain("threads/markRead");
  },
  15_000,
);

it("takes the authorized computer requests in one read even with thirty shared chats", async () => {
  const server = standInServer({ bots: stopped });
  server.answers["dashboard/list"] = () => ({
    items: [],
    pendingCount: 0,
    bots: [],
    home: { takeovers: takeovers.slice(0, 2) },
  });
  server.answers["threads/get"] = () => {
    throw new Error("unavailable");
  };
  await openApp("/app");
  await shows("2 wait for you", "Desk 0", "Desk 1");
  expect(server.requests.filter((path) => path === "dashboard/list")).toHaveLength(1);
  expect(server.requests).not.toContain("threads/get");
}, 15_000);

it.each([0, 1])(
  "withholds even a positive count on an incomplete reply and offers to read again (%i known)",
  async (count) => {
    const server = standInServer({ bots: stopped.slice(0, 3) });
    const items = Array.from({ length: 50 }, (_, index) => ({
      ...quote,
      id: `card-${index}`,
      canAnswer: index < count,
    }));
    server.answers["dashboard/list"] = () => ({ items, pendingCount: 51, bots: [] });
    await openApp("/app");
    await shows("Not up to date");
    expect(text()).not.toMatch(/Nothing waits|Nothing to confirm|\d\+? waits? for you/);
    server.answers["dashboard/list"] = () => ({
      items: [quote],
      pendingCount: 1,
      bots: [],
      home: { takeovers: [] },
    });
    press("Retry");
    await shows("Send quote 14", "1 waits for you");
  },
  15_000,
);

it("keeps the verified mail mark in the full list without opening other sends", async () => {
  const bots = stopped.slice(0, 3);
  const items = bots.map((bot, index) =>
    card(bot, "Review", {
      block: {
        kind: "ask",
        status: "pending",
        text: "Review",
        detailFormat: "text",
        approvalEffectId: `effect-${index}`,
        detail: "Long letter",
      },
    }),
  );
  const server = standInServer({ bots, cards: items });
  server.answers["dashboard/homeMail"] = () => ({
    to: "client@example.test",
    cc: "",
    bcc: "",
    subject: "Work order",
    body: "Review",
    html: false,
    reply: false,
    attachments: [{ name: "order.pdf" }],
  });
  await openApp("/app");
  await shows("order.pdf");
  press("All requests");
  const list = await part("home-list-requests");
  await vi.waitFor(() => expect(list.querySelector(".look-app")).toBeTruthy());
  expect(list.querySelector("a")?.textContent).toContain("client@example.test");
  expect(list.querySelector("a")?.textContent).not.toContain("Long letter");
  expect(server.requests.filter((path) => path === "dashboard/homeMail")).toHaveLength(1);
});

it("warns before a decision and shows direction overrides as text without changing the saved file", async () => {
  const author = bot("mail", "Mail");
  const name = "invoice\u202efdp.exe\u2069";
  const detail = `Files: ${name}`;
  const proposal = card(author, "Review the invoice", {
    block: {
      kind: "ask",
      status: "pending",
      text: "Send the invoice?",
      detailFormat: "text",
      approvalEffectId: "send",
      detail,
      actions: [
        { id: "allow", label: "Send invoice" },
        { id: "deny", label: "Keep draft" },
      ],
    },
  });
  const server = standInServer({ bots: [author], cards: [proposal] });
  const files = [{ name }, { name: "plan.png", mimeType: "image/png", previewable: true }];
  server.answers["dashboard/homeMail"] = () => ({
    to: "info@example.test",
    cc: "",
    bcc: "",
    subject: "Invoice",
    body: "Please review",
    html: false,
    reply: false,
    attachments: files,
  });
  await openApp("/app");
  const shown = "invoice\\u{202e}fdp.exe\\u{2069}";
  await shows(shown, "invisible characters", "plan.png");
  expect(text()).not.toContain(name);
  expect(document.querySelector(".look-attachments button")?.textContent).toMatch(
    /Preview\s*plan.png/,
  );
  press("Read and decide");
  const question = await part("dashboard-active-card");
  await shows("invisible characters", "plan.png");
  expect(document.querySelectorAll('[role="note"]')).toHaveLength(1);
  expect(question.textContent).toContain(shown);
  expect(question.querySelector("button")).not.toBeNull();
  const links = document.querySelector(".look-file-review")!;
  expect(question.contains(links)).toBe(true);
  const buttons = [...question.querySelectorAll("button")].filter(
    (button) => !links.contains(button),
  );
  expect(
    buttons.at(-1)!.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(files[0]!.name).toBe(name);
  expect(server.requests).not.toContain("threads/answer");
});

it("drops the attachment on loss of access and leaves the original request available", async () => {
  const author = bot("mail", "Mail");
  const proposal = card(author, "Read this letter", {
    block: {
      kind: "ask",
      status: "pending",
      text: "Read this letter",
      detailFormat: "text",
      approvalEffectId: "effect",
      detail: "For review",
    },
  });
  const server = standInServer({ bots: [author], cards: [proposal] });
  server.answers["dashboard/homeMail"] = () => ({
    to: "info@example.test",
    cc: "copy@example.test",
    bcc: "hidden@example.test",
    subject: "Plan",
    body: "Please review",
    html: false,
    reply: false,
    attachments: [{ name: "plans.pdf", mimeType: "application/pdf", pages: 2 }],
  });
  await openApp("/app");
  await shows("plans.pdf", "copy@example.test", "hidden@example.test");
  server.answers["dashboard/homeMail"] = () => null;
  server.signal({ type: "integrations" });
  await vi.waitFor(() => expect(text()).not.toContain("plans.pdf"));
  await shows("Read this letter");
  expect(server.requests).not.toContain("threads/answer");
});

it("removes the file in chat when a different proposal replaces the pending card", async () => {
  const author = bot("quotes", "Quotes", { threadStatus: "waiting_input" });
  const block = {
    kind: "ask",
    status: "pending",
    text: "Send the estimate?",
    approvalEffectId: "send",
    detailFormat: "text",
    detail: "For review",
    actions: [
      { id: "allow", label: "Send" },
      { id: "deny", label: "Cancel" },
    ],
  } satisfies MessageBlock;
  const proposal = card(author, block.text, { block });
  const { threadId, botId, runId, createdAt, messageId } = proposal;
  const cards = [proposal];
  const server = standInServer({ bots: [author], cards });
  const thread = {
    threadId,
    botId,
    cursor: 1,
    olderCursor: null,
    messages: [
      { id: messageId, role: "bot", threadId, botId, seq: 1, runId, createdAt, blocks: [block] },
    ],
    run: {
      id: runId,
      status: "waiting_input",
      userId: USER,
      trigger: "user",
      createdAt,
      startedAt: createdAt,
    },
  };
  server.answers["threads/get"] = () => thread;
  const file = deferred();
  server.answers["dashboard/homeMail"] = () =>
    file.promise.then(() => ({
      to: "client@example.test",
      cc: "",
      bcc: "",
      subject: "Work",
      body: "Details",
      html: false,
      reply: false,
      attachments: [{ name: "quote.pdf" }],
    }));
  await openApp("/app/quotes");
  await shows(block.text);
  const list = await part("transcript");
  const follow = vi.spyOn(list, "scrollTo");
  Object.defineProperty(list, "scrollHeight", { value: 950 });
  file.resolve();
  await shows(block.text, "quote.pdf");
  expect(follow).toHaveBeenCalledWith({ top: 950, behavior: "auto" });
  cards[0] = { ...proposal, block: { ...block, detail: "A different proposal" } };
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(text()).not.toContain("quote.pdf"));
  expect(text()).toContain(block.text);
  expect(server.requests.filter((path) => path === "dashboard/homeMail")).toHaveLength(1);
});
