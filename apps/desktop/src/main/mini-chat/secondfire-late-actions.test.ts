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
async function connect({ older = false } = {}) {
  const page = {};
  let state: ScreenAnswer = "free";
  let shut = false;
  const reveal = vi.fn();
  const asked: string[] = [];
  const packets: MiniChatUpdate[] = [];
  const starts = vi.fn();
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
      starts();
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
  const ready = () => receive(older ? { type: "ready" } : { type: "ready", answersHide: true });
  ready();
  await flush();
  return {
    ready,
    starts,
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
    /** The words of the panel running now, even after another took its place. */
    said() {
      const from = receive;
      return (action: object) => from({ session: packets[0]?.session, ...action });
    },
    swift: (action: object) => receive({ session: packets[0]?.session, ...action }),
  };
}

const SAID: { type: string; covered?: boolean; [field: string]: unknown }[] = [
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
  // Asked to show again, by a preview, still before the last of them.
  expect(f.chat.alert("one", "Done", "message", false)).toBe(true);
  await flush();
  const shown = outcome(f);
  for (const action of SAID) f.swift(action);
  await flush();
  expect(outcome(f)).toEqual(shown);
  f.swift({ type: "hidden" });
  for (const action of SAID.slice(0, 2)) f.swift(action);
  await flush();
  expect(f.covered()).toBe(true);
  expect(outcome(f).asked).toBeGreaterThan(shown.asked);
  f.swift({ type: "open", ...target });
  expect(f.reveal).toHaveBeenCalledTimes(1);
});

it("starts an older panel again, which cannot answer, and hears its clicks as before", async () => {
  const f = await connect({ older: true });
  const late = f.said();
  for (let opening = 1; opening < 3; opening++) {
    expect(f.chat.toggle()).toBe(true);
    for (const action of SAID.slice(0, 2)) f.swift(action);
    f.swift({ type: "open", ...target });
    await flush();
    expect(f.covered()).toBe(true);
    expect(f.reveal).toHaveBeenCalledTimes(opening);
    f.guard.leave("locked");
    expect(f.covered()).toBe(false);
    expect(f.starts).toHaveBeenCalledTimes(opening + 1);
    f.guard.comeBack("locked");
    f.ready();
    await flush();
  }
  expect(f.packets.map(({ type }) => type)).not.toContain("hide");
  expect(f.chat.toggle()).toBe(true);
  const before = outcome(f);
  for (const action of SAID) late(action);
  await flush();
  expect(outcome(f)).toEqual(before);
});

it("holds for long runs of closings, returns and words the panel had already said", async () => {
  let seed = 174;
  const pick = (count: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * count);
  };
  let dropped = 0;
  let droppedOpen = 0;
  let heard = 0;
  for (let run = 0; run < 60; run++) {
    const f = await connect();
    const hides = () => f.packets.filter(({ type }) => type === "hide").length;
    /** What the panel said and the app has not read yet, with the hides it had read by then. */
    const queue: { action: (typeof SAID)[number] | { type: "hidden" }; after: number }[] = [];
    let read = 0;
    let after = 0;
    let covered = false;
    const say = (...actions: typeof SAID) =>
      queue.push(...actions.map((action) => ({ action, after })));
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
      },
      preview: () => f.chat.alert("one", "Done", "message", false),
      say: () => say(SAID[pick(SAID.length)]!),
      "say more": () => say(...SAID.slice(0, 3)),
      "panel reads": () => {
        for (const { type } of f.packets.slice(read))
          if (type === "hide") queue.push({ action: { type: "hidden" }, after: ++after });
        read = f.packets.length;
      },
      "opened by the person": () => {
        f.says("free");
        for (const why of ["locked", "asleep"] as const) f.guard.comeBack(why);
        f.begin();
        f.report();
      },
      hear: async () => {
        for (const said of queue.splice(0)) {
          const before = outcome(f);
          const old = said.after < hides();
          f.swift(said.action);
          await flush();
          if (old || f.closed() || said.action.type === "hidden") {
            expect(outcome(f), order.join(", ")).toEqual(before);
            dropped++;
            if (old && !f.closed()) droppedOpen++;
            continue;
          }
          heard++;
          if ("covered" in said.action) covered = said.action.covered === true;
        }
      },
    };
    const often = ["opened by the person", "toggle", "preview", "panel reads", "hear", "hear"];
    const names = [...Object.keys(steps), ...often];
    const order: string[] = [];
    for (let step = 0; step < 40; step++) {
      const name = names[pick(names.length)]!;
      order.push(name);
      const before = hides();
      await steps[name]!();
      if (hides() > before) covered = false;
      expect(f.covered(), order.join(", ")).toBe(covered);
      await flush();
    }
    f.chat.dispose();
  }
  expect(Math.min(dropped, droppedOpen, heard)).toBeGreaterThan(10);
});
