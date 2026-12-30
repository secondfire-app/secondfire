// @vitest-environment jsdom
import type { HomeMail } from "@secondfire/contracts";
import { deferred } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bot,
  card,
  endWindow,
  NOW,
  openApp,
  press,
  SPACE,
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
