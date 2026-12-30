import { flush } from "@secondfire/core/test-async";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { ScreenAnswer } from "../secondfire-activity/activity-guard.js";
import { createActivityGuard } from "../secondfire-activity/activity-guard.js";
import { createMiniChat } from "./controller.js";
import type { MiniChatUpdate } from "./protocol.js";

const bot = {
  id: "a",
  name: "Studio",
  spaceId: "design",
  threadId: "one",
  preview: "",
  color: "blue",
  unread: true,
  notifyOnFinish: true,
};
const target = { botId: bot.id, threadId: bot.threadId };
const thread = {
  ...target,
  spaceId: bot.spaceId,
  cursor: 1,
  olderCursor: 1,
  run: null,
  messages: [
    { id: "m1", seq: 1, threadId: "one", role: "bot", blocks: [{ kind: "text", text: "Hello" }] },
  ],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setImmediate", "performance"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** The menu bar chat under the guard that decides for it, with a pipe that can hold its words. */
async function connect() {
  const page = {};
  let state: ScreenAnswer = "free";
  let shut = false;
  const reveal = vi.fn();
  const asked: string[] = [];
  const packets: MiniChatUpdate[] = [];
  let receive!: (value: unknown) => void;
  let covered = false;
  let round = -1;
  const guard = createActivityGuard<object, { round: number }>({
    screen: () => state,
    filled: () => {},
    changed: sync,
    readAgain: begin,
  });
  function begin() {
    round = guard.begin(page);
  }
  const chat = createMiniChat({
    origin: "https://chat.example.test",
    spaceId: "design",
    anchor: () => ({ x: 0, y: 0, width: 24, height: 24 }),
    changed: () => {},
    failed: () => expect.unreachable("the menu bar chat gave up"),
    reveal,
    previewSource: () => "page",
    coverTray(next) {
      covered = next;
    },
    closed,
    start(input) {
      receive = input;
      return { write: (packet) => !!packets.push(packet), stop: () => {} };
    },
    async fetch(url, init) {
      const path = new URL(url).pathname.slice(5);
      asked.push(path);
      if (path.endsWith("/subscribe"))
        return new Response(
          new ReadableStream({
            start: (stream) =>
              init.signal?.addEventListener("abort", () => stream.error(init.signal?.reason)),
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      const answers: Record<string, unknown> = {
        me: { userId: "viewer", spaceId: "design", chatPreferences: {} },
        "bots/list": [bot],
        "threads/get": thread,
        "threads/head": { threadId: "one", cursor: 1 },
        "threads/send": { seq: 2 },
      };
      return Response.json({ json: answers[path] ?? { ok: true } });
    },
  });
  onTestFinished(chat.dispose);
  function closed() {
    return guard.isShut() || (guard.holds(page) && !guard.shown(page));
  }
  // As `install.ts` does each time the menu is refreshed.
  function sync() {
    if (shut === closed()) return;
    shut = !shut;
    if (shut) chat.hide(guard.holds(page));
    else chat.resume(guard.holds(page));
  }
  guard.own(page);
  await flush();
  receive({ type: "ready" });
  await flush();
  return {
    guard,
    chat,
    asked,
    packets,
    reveal,
    closed,
    covered: () => covered,
    says(next: ScreenAnswer) {
      state = next;
    },
    begin,
    report: () => guard.report(page, { round }),
    swift: (action: object) => receive({ session: packets[0]?.session, ...action }),
  };
}

const SAID = [
  { type: "tray", covered: true },
  { type: "select", ...target },
  { type: "older", ...target },
  { type: "send", ...target, nonce: "n", text: "Hello" },
  { type: "read", ...target, displayedSeq: 1 },
  { type: "image", ...target, messageId: "m1", artifactId: "picture" },
  { type: "open", ...target },
  { type: "tray", covered: false, nonce: "closing" },
];
type Chat = Awaited<ReturnType<typeof connect>>;
const outcome = (f: Chat) => ({
  asked: f.asked.filter((path) => path.startsWith("threads/")).length,
  packets: f.packets.length,
  revealed: f.reveal.mock.calls.length,
  covered: f.covered(),
});

it("gives the icon back and hears nothing the panel had said before it was put away", async () => {
  const f = await connect();
  f.chat.toggle();
  for (const action of SAID.slice(0, 2)) f.swift(action);
  await flush();
  expect(f.covered()).toBe(true);
  expect(outcome(f).asked).toBeGreaterThan(0);
  f.guard.leave("locked");
  expect(f.covered()).toBe(false);
  const before = outcome(f);
  for (const action of SAID) f.swift(action);
  await flush();
  expect(outcome(f)).toEqual(before);
  // Free again before the last of its old words came through.
  f.guard.comeBack("locked");
  const open = outcome(f);
  for (const action of SAID) f.swift(action);
  await flush();
  expect(outcome(f)).toEqual(open);
  expect(f.chat.toggle()).toBe(true);
  for (const action of SAID.slice(0, 2)) f.swift(action);
  await flush();
  expect(f.covered()).toBe(true);
  expect(outcome(f).asked).toBeGreaterThan(open.asked);
});

it("holds for long runs of closings, returns and words the panel had already said", async () => {
  let seed = 174;
  const pick = (count: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * count);
  };
  let dropped = 0;
  let heard = 0;
  for (let run = 0; run < 60; run++) {
    const f = await connect();
    /** What the panel said and the app has not read yet. */
    const queue: object[] = [];
    /** Put away, and not asked to show since. */
    let away = false;
    const steps: Record<string, () => unknown> = {
      lock: () => f.guard.leave("locked"),
      unlock: () => f.guard.comeBack("locked"),
      sleep: () => f.guard.leave("asleep"),
      wake: () => f.guard.comeBack("asleep"),
      "says free": () => f.says("free"),
      "says locked": () => f.says("locked"),
      "says nothing": () => f.says("unknown"),
      "a while": () => vi.advanceTimersByTime(2000),
      press: () => f.guard.pressed(),
      begin: f.begin,
      report: f.report,
      toggle: () => {
        const may = f.chat.toggle();
        if (f.closed()) expect(may).toBe(false);
        if (may) away = false;
      },
      say: () => queue.push(SAID[pick(SAID.length)]!),
      "say more": () => queue.push(...SAID.slice(0, 3)),
      "opened by the person": () => {
        f.says("free");
        for (const why of ["locked", "asleep"] as const) f.guard.comeBack(why);
        f.begin();
        f.report();
      },
      hear: () => {
        for (const action of queue.splice(0)) f.swift(action);
      },
    };
    const names = [...Object.keys(steps), "opened by the person", "toggle", "toggle", "hear"];
    const order: string[] = [];
    for (let step = 0; step < 40; step++) {
      const name = names[pick(names.length)]!;
      order.push(name);
      const before = outcome(f);
      const hears = name === "hear" && queue.length > 0;
      const deaf = away || f.closed();
      steps[name]!();
      if (f.closed()) away = true;
      if (hears && deaf) {
        await flush();
        expect(outcome(f), order.join(", ")).toEqual(before);
        dropped++;
      } else if (hears) heard++;
      if (away) expect(f.covered(), order.join(", ")).toBe(false);
      await flush();
    }
    f.chat.dispose();
  }
  expect(Math.min(dropped, heard)).toBeGreaterThan(10);
});
