// @vitest-environment jsdom
import type { HomeMail } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  NOW,
  OTHER_SPACE,
  openApp,
  part,
  press,
  SPACE,
  SPACE_KEY,
  shown,
  shows,
  standInServer,
  startWindow,
  text,
} from "../look.test-support";

beforeEach(() => {
  startWindow();
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1300);
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(100);
});
afterEach(() => {
  endWindow();
  vi.restoreAllMocks();
});

const author = bot("estimates", "Estimates");
const reviewed = card(author, "Send the estimate", {
  block: {
    kind: "ask",
    status: "pending",
    text: "Send the estimate",
    detailFormat: "text",
    detail: "Read the message",
    approvalEffectId: "effect",
  },
});
const version = "a".repeat(64);
const mail: HomeMail = {
  account: "Business",
  to: "Ari Smith <ari@example.org>",
  cc: "",
  bcc: "",
  html: false,
  reply: false,
  attachments: [],
  subject: "Estimate",
  body: "Your revised estimate.\n\nThank you.",
  review: { version, editable: true },
};
const held = {
  version,
  state: "held" as const,
  serverTime: NOW.toISOString(),
  releaseAt: new Date(NOW.getTime() + 5000).toISOString(),
};

it("checks again on click that the entire letter fits and never authorizes clipped text", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  await openApp("/app");
  await shows("Send to Ari");
  const letter = [...document.querySelectorAll("article p")].find(
    (p) => p.textContent === mail.body,
  )!.parentElement!;
  expect(letter.textContent).toBe(mail.body);
  Object.defineProperty(letter, "scrollHeight", { value: 200 });
  press("Send to Ari");
  await shows("Read and decide");
  expect(server.requests).not.toContain("dashboard/homeSend");
  expect(server.requests).not.toContain("threads/answer");
});

it("cancels the pending version immediately, before the reserve returns", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  const pending = deferred<typeof held>();
  const calls: unknown[] = [];
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/homeSend"] = (input) => {
    calls.push(input);
    return input.action === "reserve" ? pending.promise : { ...held, state: "cancelled" };
  };
  await openApp("/app");
  await shows("Send to Ari");
  press("Send to Ari");
  await shows("Preparing to send");
  press("Undo sending");
  await shows("Sending cancelled");
  pending.resolve(held);
  await vi.advanceTimersByTimeAsync(200);
  expect(text()).not.toContain("The email will go out shortly");
  expect(calls).toEqual(
    ["reserve", "cancel"].map((action) => ({
      botId: author.id,
      threadId: author.threadId,
      messageId: reviewed.messageId,
      runId: reviewed.runId,
      blockIndex: 0,
      approvalEffectId: "effect",
      version,
      action,
    })),
  );
  expect(
    server.calls
      .filter((call) => call.path === "dashboard/homeSend")
      .every((call) => call.space === SPACE),
  ).toBe(true);
  expect(server.requests).not.toContain("threads/answer");
});

it("recovers another device's reservation on a run signal even when the file is absent", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  await openApp("/app");
  await shows("Send to Ari");
  server.answers["dashboard/homeMail"] = () => ({ ...mail, review: { version, held } });
  server.signal({ type: "runs" });
  await shows("The email will go out shortly");
  expect(text()).not.toContain("Send to Ari");
  expect(server.requests).not.toContain("dashboard/homeSend");
});

it("reopens a postponed question without answering it or intercepting text undo", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  await openApp("/app");
  await shows("Send to Ari");
  press("Not now");
  await shows("In an hour");
  press("In an hour");
  await shows("Back in an hour");
  expect(text()).not.toContain("Send to Ari");
  const input = document.createElement("textarea");
  document.body.append(input);
  const undo = () =>
    new KeyboardEvent("keydown", { ctrlKey: true, key: "z", bubbles: true, cancelable: true });
  expect(input.dispatchEvent(undo())).toBe(true);
  input.remove();
  expect(window.dispatchEvent(undo())).toBe(false);
  await shows("Send to Ari");
  expect(server.requests).not.toContain("dashboard/homeSend");
  expect(server.requests).not.toContain("threads/answer");
});

it("identifies even an address-shaped account label as the name of the connection", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  const label = "someone-else@example.test";
  server.answers["dashboard/homeMail"] = () => ({ ...mail, account: label });
  await openApp("/app");
  await shows(label);
  const field = [...document.querySelectorAll("article dd")].find((item) =>
    item.textContent?.includes(label),
  );
  expect(field?.previousElementSibling?.textContent).toBe("Connection name");
});

it.each(["pending", "lost", "held"])(
  "retires the button and shortcut when the %s request runs out of time",
  async (result) => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const server = standInServer({ bots: [author], cards: [reviewed] });
    const pending = deferred<typeof held>();
    const calls: (string | undefined)[] = [];
    server.answers["dashboard/homeMail"] = () => mail;
    server.answers["dashboard/homeSend"] = (input) => {
      calls.push(input.action);
      if (result === "lost") throw new TypeError("Lost acknowledgement");
      return result === "held" ? held : pending.promise;
    };
    await openApp("/app");
    await shows("Send to Ari");
    press("Send to Ari");
    await shows(
      result === "lost"
        ? "Could not confirm"
        : result === "held"
          ? "will go out shortly"
          : "Preparing to send",
    );
    const button = () => document.querySelector("[data-look-undo]");
    expect(button()).toBeTruthy();
    clock = 5000;
    const shortcut = new KeyboardEvent("keydown", {
      ctrlKey: true,
      key: "z",
      bubbles: true,
      cancelable: true,
    });
    expect(window.dispatchEvent(shortcut)).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(button()).toBeNull());
    expect(calls).toEqual(["reserve"]);
    pending.resolve(held);
    await vi.advanceTimersByTimeAsync(1);
    expect(button()).toBeNull();
  },
  15000,
);

it("subtracts the journey of another device's receipt before exposing undo", async () => {
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  const server = standInServer({ bots: [author], cards: [reviewed] });
  const slow = deferred<HomeMail>();
  server.answers["dashboard/homeMail"] = () => slow.promise;
  const actions: (string | undefined)[] = [];
  server.answers["dashboard/homeSend"] = ({ action }) => {
    actions.push(action);
    return { ...held, state: "authorized" };
  };
  await openApp("/app");
  await vi.waitFor(() => expect(server.requests).toContain("dashboard/homeMail"), 5_000);
  clock = 5500;
  slow.resolve({ ...mail, review: { version, held } });
  await shows("Checking the result");
  expect(document.querySelector("[data-look-undo]")).toBeNull();
  await vi.advanceTimersByTimeAsync(1200);
  await shows("Sending authorized");
  expect(actions).toEqual(["status"]);
}, 15000);

it("warns before a marked connection or original draft and offers only the full approval path", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  const marked = {
    ...mail,
    account: "Off\u202eice",
    review: {
      version,
      editable: true as const,
      original: { to: "\u2067old@example.org", subject: "Old\u202b", body: "Old text\u2069" },
    },
  };
  server.answers["dashboard/homeMail"] = () => marked;
  await openApp("/app");
  await shows("Off\\u{202e}ice", "Compare with the first draft");
  const article = document.querySelector("article")!;
  expect(article.querySelectorAll('[role="note"]')).toHaveLength(1);
  expect(article.textContent!.indexOf("invisible characters")).toBeLessThan(
    article.textContent!.indexOf(mail.subject),
  );
  expect(article.textContent).not.toContain("Send to Ari");
  expect(article.textContent).not.toContain("Edit");
  press("Compare with the first draft");
  await shows("\\u{2067}old@example.org", "Old\\u{202b}", "Old text\\u{2069}");
  expect(text()).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/u);
  expect(marked.review.original.subject).toBe("Old\u202b");
  expect(server.requests).not.toContain("dashboard/homeSend");
});

it("shows a removed paste mark and saves only the subject and body visible in the editor", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  const saved: unknown[] = [];
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/reviseHomeMail"] = (input) => {
    saved.push(input);
    return null;
  };
  await openApp("/app");
  await shows("Send to Ari", "Edit");
  press("Edit");
  await shows("Save draft");
  const subject = document.querySelector<HTMLInputElement>('.look-revise input[type="text"]')!;
  const body = document.querySelector<HTMLTextAreaElement>(".look-revise textarea")!;
  for (const [field, value] of [
    [subject, "First\u202e draft"],
    [body, "To\u2068 review\u2069"],
  ] as const) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  await shows("An invisible character that reverses text was removed.");
  expect(subject.value).toBe("First draft");
  expect(body.value).toBe("To review");
  press("Save draft");
  await vi.waitFor(() =>
    expect(saved).toEqual([expect.objectContaining({ subject: subject.value, body: body.value })]),
  );
  expect(server.requests).not.toContain("dashboard/homeSend");
});

const textarea = () => document.querySelector<HTMLTextAreaElement>(".look-revise textarea");
const correction = "The deposit is due on Monday.";
const otherMail = {
  ...mail,
  body: "Saved elsewhere",
  review: { ...mail.review, version: "b".repeat(64), editable: true as const },
};

async function editDraft(deadline?: string, way?: Exit) {
  const cards = [reviewed];
  const bots = [author];
  const server = standInServer({ bots, cards, otherSpace: way === "Space" ? "Shop" : undefined });
  server.answers["dashboard/homeMail"] = () => ({ ...mail, deadline });
  if (way) localStorage.setItem(SPACE_KEY, SPACE);
  await openApp(way === "Back" ? "/app/estimates" : "/app");
  if (way === "Back") {
    await part("look-bar");
    press("Home");
    await arriveAtSection("/app");
  } else if (way === "Forward") {
    await part("look-bar");
    press("Automations");
    await arriveAtSection("/app?automations");
    window.history.back();
    await arriveAtSection("/app");
  }
  await shows("Send to Ari", "Edit");
  press("Edit");
  await shows("Save draft");
  const field = textarea()!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
    field,
    correction,
  );
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLButtonElement>(".look-revise button[type=submit]")?.disabled,
    ).toBe(false),
  );
  return { server, cards, bots };
}

const keepDraft = () => {
  expect(textarea()?.value).toBe(correction);
  expect(text()).not.toContain("Send to Ari");
};

async function settle() {
  for (let i = 0; i < 6; i++) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

it("keeps the edited text and disables saving until the connection returns", async () => {
  const { server } = await editDraft();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    window.dispatchEvent(new Event("offline"));
    await settle();
    keepDraft();
    press("Save draft");
    expect(server.requests).not.toContain("dashboard/reviseHomeMail");
  } finally {
    online.mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
  }
  await settle();
  keepDraft();
  expect(
    document.querySelector<HTMLButtonElement>(".look-revise button[type=submit]")?.disabled,
  ).toBe(false);
});

it("retains the editor when a fresh read of the letter fails, then recovers", async () => {
  const { server } = await editDraft();
  const calls = () => server.requests.filter((v) => v === "dashboard/homeMail").length;
  const before = calls();
  server.answers["dashboard/homeMail"] = () => {
    throw new Error("Connection interrupted");
  };
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(calls()).toBeGreaterThan(before));
  await settle();
  keepDraft();
  server.answers["dashboard/homeMail"] = () => mail;
  server.signal({ type: "runs" });
  await vi.waitFor(() => expect(calls()).toBeGreaterThan(before + 1));
  await settle();
  keepDraft();
});

it("keeps editing the selected draft when the same bot asks a newer question", async () => {
  const { server, cards } = await editDraft();
  cards.unshift(
    card(author, "Another question", {
      id: "another:0",
      messageId: "another",
      runId: "other-run",
      createdAt: NOW.toISOString(),
    }),
  );
  server.answers["dashboard/homeMail"] = ({ messageId }) =>
    messageId === reviewed.messageId ? mail : otherMail;
  server.signal({ type: "runs" });
  await settle();
  keepDraft();
  const saved: unknown[] = [];
  server.answers["dashboard/reviseHomeMail"] = (input) => {
    saved.push(input);
    return true;
  };
  press("Save draft");
  await vi.waitFor(() =>
    expect(saved).toEqual([
      expect.objectContaining({ messageId: reviewed.messageId, version, body: correction }),
    ]),
  );
  expect(server.requests).not.toContain("dashboard/homeSend");
  await vi.waitFor(() => expect(textarea()).toBeNull());
});

it("retains the draft when a second bot changes the entire page layout", async () => {
  const { server, bots } = await editDraft();
  bots.push(bot("second", "Second"));
  server.signal({ type: "roster" });
  await settle();
  expect(document.querySelector(".look-ask-whole")).toBeNull();
  keepDraft();
});

it.each(["signal", "rejected save"])(
  "keeps a copyable, unsaved draft and a warning after a conflicting %s",
  async (how) => {
    const { server, cards } = await editDraft();
    cards[0] = { ...reviewed, id: "new:0", messageId: "new" };
    server.answers["dashboard/homeMail"] = () => otherMail;
    server.answers["dashboard/reviseHomeMail"] = () => null;
    if (how === "signal") server.signal({ type: "runs" });
    else press("Save draft");
    await settle();
    keepDraft();
    expect(textarea()?.disabled).toBe(false);
    expect(document.querySelector(".look-revise [role=alert]")?.textContent).toContain(
      "may have changed",
    );
    expect(
      document.querySelector<HTMLButtonElement>(".look-revise button[type=submit]")?.disabled,
    ).toBe(true);
    press("Save draft");
    await settle();
    expect(server.requests.filter((v) => v === "dashboard/reviseHomeMail")).toHaveLength(
      how === "signal" ? 0 : 1,
    );
    expect(server.requests).not.toContain("dashboard/homeSend");
  },
);

it.each(["Escape", "Close", "Cancel"])(
  "asks before %s can discard a changed draft",
  async (action) => {
    const { server } = await editDraft();
    if (action === "Escape")
      textarea()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    else if (action === "Close")
      document.querySelector<HTMLButtonElement>(".look-revise .look-dialog-close")!.click();
    else press("Cancel");
    await settle();
    expect(textarea()?.value).toBe(correction);
    const choice = document.querySelector<HTMLElement>('[role="alertdialog"]');
    expect(choice).toBeTruthy();
    choice!.querySelector<HTMLButtonElement>("button")!.click();
    await settle();
    keepDraft();
    press("Cancel");
    await shows("Discard changes");
    press("Discard changes");
    await vi.waitFor(() => expect(textarea()).toBeNull());
    expect(server.requests).not.toContain("dashboard/reviseHomeMail");
  },
);

it("starts email editing on the message and immediately undoes a keyboard send from the focused button", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/homeSend"] = ({ action }) => ({
    ...held,
    state: action === "reserve" ? "held" : "cancelled",
  });
  await openApp("/app");
  await shows("Edit");
  press("Edit");
  await shows("Save draft");
  await settle();
  expect(document.activeElement === textarea()).toBe(true);
  press("Cancel");
  await vi.waitFor(() => expect(textarea()).toBeNull());
  await shows("Send to Ari");
  press("Send to Ari");
  await shows("Undo");
  expect(document.activeElement?.hasAttribute("data-look-undo")).toBe(true);
  (document.activeElement as HTMLElement).click();
  await shows("Sending cancelled");
});

it.each(["short letter", "narrow page", "another tool"])(
  "respects the approval deadline for a %s without an attachment",
  async (scene) => {
    if (scene === "narrow page")
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(480);
    const item = scene === "another tool" ? card(author, "Publish the post?") : reviewed;
    const server = standInServer({
      bots: scene === "short letter" ? [author, bot("b", "Invoices")] : [author],
      cards: [{ ...item, approvalDeadline: new Date(NOW.getTime() + 20 * 60000).toISOString() }],
    });
    server.answers["dashboard/homeMail"] = () => null;
    await openApp("/app");
    await shows("Read and decide");
    expect(text()).not.toContain("Not now");
    expect(text()).toContain("Due ");
  },
);

it("shows the other waiting question when the newest one is postponed", async () => {
  const older = card(author, "Check the renewal", {
    id: "older:0",
    messageId: "older",
    createdAt: new Date(NOW.getTime() - 3600000).toISOString(),
  });
  const server = standInServer({ bots: [author], cards: [reviewed, older] });
  server.answers["dashboard/homeMail"] = () => mail;
  await openApp("/app");
  await shows("Send to Ari");
  press("Not now");
  await shows("In an hour");
  press("In an hour");
  await settle();
  expect(document.querySelector(".look-ask")?.textContent).toContain("Check the renewal");
  expect(server.requests).not.toContain("dashboard/homeSend");
});

it("reports an unstarted send after a long server restart", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/homeSend"] = ({ action }) =>
    action === "reserve"
      ? held
      : { ...held, state: "invalid", serverTime: new Date(NOW.getTime() + 36000).toISOString() };
  await openApp("/app");
  await shows("Send to Ari");
  press("Send to Ari");
  await shows("Undo");
  window.dispatchEvent(new Event("focus"));
  await settle();
  expect(text()).toContain("The email was not sent. Try again.");
});

it("keeps Undo above the floating chats instead of behind the veil", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {}
      observe(node: Element) {
        this.callback([{ target: node, intersectionRatio: 1, isIntersecting: true }]);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/homeSend"] = () => held;
  server.answers["bots/listArchived"] = () => [];
  server.answers["groups/listArchived"] = () => [];
  await openApp("/app");
  await shows("Send to Ari");
  const button = [...document.querySelectorAll<HTMLButtonElement>("article button")].find((item) =>
    item.textContent?.includes("Send to Ari"),
  )!;
  button.dispatchEvent(
    new MouseEvent("click", { bubbles: true, detail: 1, clientX: 240, clientY: 120 }),
  );
  await vi.waitFor(() => expect(!!document.querySelector("article [data-look-undo]")).toBe(true));
  document.querySelector<HTMLElement>('[data-testid="look-bar"] [aria-label="Chat"]')!.click();
  await settle();
  expect(!!document.querySelector('[data-testid="look-chats"]')).toBe(true);
  expect(document.querySelector("[data-look-undo]")).toBeTruthy();
  expect(document.querySelector("article [data-look-undo]")).toBeNull();
  expect(server.requests.filter((v) => v === "dashboard/homeSend")).toHaveLength(1);
});

it("prevents the second mouse down from blurring Undo after a double click", async () => {
  const server = standInServer({ bots: [author], cards: [reviewed] });
  server.answers["dashboard/homeMail"] = () => mail;
  server.answers["dashboard/homeSend"] = () => held;
  await openApp("/app");
  await shows("Send to Ari");
  const button = [...document.querySelectorAll<HTMLButtonElement>("article button")].find((item) =>
    item.textContent?.includes("Send to Ari"),
  )!;
  const point = { bubbles: true, clientX: 210, clientY: 113, cancelable: true };
  button.dispatchEvent(new MouseEvent("click", { ...point, detail: 1 }));
  await shows("Undo");
  expect(document.body.dispatchEvent(new MouseEvent("mousedown", { ...point, detail: 2 }))).toBe(
    false,
  );
  expect(document.activeElement?.hasAttribute("data-look-undo")).toBe(true);
});

it("keeps a confirmed change warning and the unsaved copy through a subsequent network error", async () => {
  const { server } = await editDraft();
  server.answers["dashboard/homeMail"] = () => otherMail;
  server.signal({ type: "runs" });
  await settle();
  const notice = () => document.querySelector(".look-revise [role=alert]")?.textContent;
  expect(notice()).toContain("may have changed");
  server.answers["dashboard/homeMail"] = () => {
    throw new Error("Connection interrupted");
  };
  server.signal({ type: "integrations" });
  await settle();
  keepDraft();
  expect(notice()).toContain("may have changed");
  press("Save draft");
  await settle();
  expect(server.requests).not.toContain("dashboard/reviseHomeMail");
});

it("withdraws a send when a reminder deadline no longer leaves five seconds within this minute", async () => {
  const deadline = new Date(NOW.getTime() + 18000).toISOString();
  const server = standInServer({
    bots: [author],
    cards: [{ ...reviewed, approvalDeadline: deadline }],
  });
  server.answers["dashboard/homeMail"] = () => ({ ...mail, deadline });
  await openApp("/app");
  await shows("Send to Ari");
  await vi.advanceTimersByTimeAsync(Date.parse(deadline) - Date.now() - 5001);
  expect(text()).toContain("Send to Ari");
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(text()).not.toContain("Send to Ari"));
  expect(text()).toContain("Read and decide");
  expect(server.requests).not.toContain("dashboard/homeSend");
  await vi.advanceTimersByTimeAsync(Date.parse(deadline) - Date.now());
  await vi.waitFor(() => expect(text()).not.toContain("Edit"));
});

it("keeps the typed text but prevents saving the instant its deadline passes", async () => {
  const deadline = new Date(NOW.getTime() + 18000).toISOString();
  const { server } = await editDraft(deadline);
  await vi.advanceTimersByTimeAsync(Date.parse(deadline) - Date.now());
  await vi.waitFor(() => expect(document.querySelector(".look-revise [role=alert]")).toBeTruthy());
  keepDraft();
  expect(document.querySelector(".look-revise [role=alert]")?.textContent).toContain(
    "may have changed",
  );
  press("Save draft");
  await settle();
  expect(server.requests).not.toContain("dashboard/reviseHomeMail");
});

type Exit = "Back" | "Forward" | "chat" | "link" | "Space";
const place = () => window.location.pathname + window.location.search;
const arrive = (path: string) => vi.waitFor(() => expect(place()).toBe(path));

// BrowserRouter can still be showing Automations after the address has changed.
// A programmatic click would reach Edit even behind the open dialog.
const arriveAtSection = (path: "/app" | "/app?automations") =>
  vi.waitFor(() => {
    expect(place()).toBe(path);
    const section = shown("look-bar")?.querySelector('[aria-current="page"]');
    expect(section?.getAttribute("href")).toBe(path);
    expect(Boolean(shown("home-list-automations"))).toBe(path === "/app?automations");
  });

async function move(way: Exit) {
  switch (way) {
    case "Back":
      window.history.back();
      break;
    case "Forward":
      window.history.forward();
      break;
    case "chat":
      document.querySelector<HTMLAnchorElement>('a[href="/app/estimates"]')!.click();
      break;
    case "link":
      press("Automations");
      break;
    case "Space":
      (await part("look-space-menu")).click();
      await vi.waitFor(() => press("Shop"));
      break;
  }
  await settle();
}

it.each(["Back", "Forward", "chat", "link", "Space"] as const)(
  "keeps the message and current Space until the user actually discards it on %s",
  async (way) => {
    const { server } = await editDraft(undefined, way);
    const index = window.history.state.idx;
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    await move(way);
    await shows("Discard changes");
    expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
    expect(place()).toBe("/app");
    expect(window.history.state.idx).toBe(index);
    expect(localStorage.getItem(SPACE_KEY)).toBe(SPACE);
    expect(textarea()?.value).toBe(correction);
    document.querySelector<HTMLButtonElement>('[role="alertdialog"] button')!.click();
    await settle();
    keepDraft();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(place()).toBe("/app");
    expect(window.history.state.idx).toBe(index);
    expect(localStorage.getItem(SPACE_KEY)).toBe(SPACE);
    await move(way);
    await shows("Discard changes");
    press("Discard changes");
    await vi.waitFor(() => expect(textarea()).toBeNull());
    if (way === "Space")
      await vi.waitFor(() => expect(localStorage.getItem(SPACE_KEY)).toBe(OTHER_SPACE));
    else await arrive(way === "Back" || way === "chat" ? "/app/estimates" : "/app?automations");
    expect(server.requests).not.toContain("dashboard/reviseHomeMail");
    expect(server.requests).not.toContain("dashboard/homeSend");
  },
  15_000,
);

it("uses the browser unload warning only while the message has unsaved edits", async () => {
  await editDraft();
  const leaves = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  expect(leaves()).toBe(false);
  press("Cancel");
  await shows("Discard changes");
  press("Discard changes");
  await vi.waitFor(() => expect(textarea()).toBeNull());
  expect(leaves()).toBe(true);
});

it("does not claim the edit was lost when the save reply was lost but a new version arrived", async () => {
  const { server } = await editDraft();
  server.answers["dashboard/reviseHomeMail"] = () => {
    server.answers["dashboard/homeMail"] = () => ({ ...otherMail, body: correction });
    throw new Error("No reply");
  };
  press("Save draft");
  await settle();
  keepDraft();
  const warning = document.querySelector(".look-revise [role=alert]")?.textContent;
  expect(warning).toContain("may have changed");
  expect(warning).not.toContain("were not saved");
  expect(server.requests).not.toContain("dashboard/homeSend");
});

it("lets history move normally once the author restores the original text", async () => {
  const { server } = await editDraft(undefined, "Back");
  const field = textarea()!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
    field,
    mail.body,
  );
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
  window.history.back();
  await arrive("/app/estimates");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(server.requests).not.toContain("dashboard/reviseHomeMail");
  expect(server.requests).not.toContain("dashboard/homeSend");
});
