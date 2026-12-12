// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type {
  AppBootstrap,
  Bot,
  ComputerStatus,
  Group,
  ProductEvent,
  ThreadMessage,
  ThreadSnapshot,
} from "@rakazo/contracts";
import { deferred, flush as flushTimer } from "@rakazo/core/test-async";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dictation } from "../../../lib/calls/dictation";
import { clearComposerDrafts } from "../../../lib/composer/composer-draft";
import { uploadArtifactFile } from "../../../lib/pages/artifact-open";
import { createPageSession } from "../../../lib/pages/pages";
import { queryClient, spaceQueries } from "../../../lib/query/query";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { useThreadState } from "../chat/use-thread-state";
import { useThreadSync } from "../chat/use-thread-sync";
import type { ComputerState } from "../computers/use-computer";
import { ChatComposerArea } from "./chat-composer-area";
import { STAR_PROMPT_SENT_KEY } from "./github-star-prompt";
import { useComposerActions } from "./use-composer-actions";

vi.mock("../../../lib/query/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/query/rpc")>()),
  rpcForSpace: () => rpc,
  createSpaceRpc: () => rpc,
}));
vi.mock("../../../lib/composer/prepare-image", () => ({
  canPrepareImage: () => false,
  prepareImage: async (file: File) => file,
}));
vi.mock("../../../lib/pages/artifact-open", () => ({
  uploadArtifactFile: vi.fn(),
}));

const USER = "user-1";
const bot = { id: "bot-1", name: "Ada", threadId: "t1" } as Bot;
const group = { id: "group-1", name: "Sales", threadId: "tg" } as Group;
const earlier = { id: "m-1", seq: 1, role: "assistant", blocks: [] } as unknown as ThreadMessage;
type Methods = Record<string, ReturnType<typeof vi.fn>>;
let calls: Record<string, Methods>;
/** Every RPC the page makes is recorded, including ones this test does not expect. */
let rpc: { threads: Record<"get" | "send" | "subscribe", ReturnType<typeof vi.fn>> };
/** Which chat is open: a bot, or a group. */
let inGroup = false;
let root: ReturnType<typeof createQueryRoot>;
let container: HTMLDivElement;
let actions: ReturnType<typeof useComposerActions>;
let snapshot: ThreadSnapshot | null;
const ref = <T,>(current: T) => ({ current });
const activeBotId = ref<string | undefined>(bot.id);
const refs = {
  activeGroupId: ref<string | undefined>(undefined),
  botsRef: ref<Bot[]>([bot]),
  terminalRunReceipts: ref(new Set<string>()),
  computerRef: ref<ComputerStatus | null>(null),
  refreshThreadRef: ref(async () => snapshot),
  refreshGroupThreadRef: ref(async () => ({}) as ThreadSnapshot),
};
const noop = () => undefined;
const pageSession = createPageSession();

function chatSnapshot(status: string | null, cursor = 1): ThreadSnapshot {
  const runs = status ? [{ id: "run-1", status, botId: bot.id }] : [];
  return {
    ...(inGroup
      ? { groupId: group.id, threadId: group.threadId }
      : { botId: bot.id, threadId: "t1" }),
    cursor,
    olderCursor: null,
    run: runs[0] ?? null,
    activeRuns: runs,
    messages: [earlier],
  } as never;
}

function Harness() {
  actions = useComposerActions({
    ...refs,
    rpc: rpc as unknown as ReturnType<typeof createSpaceRpc>,
    pageSession,
    activeId: inGroup ? undefined : bot.id,
    inGroup,
    groupId: inGroup ? group.id : undefined,
    activeBotId,
    bootstrapMe: null,
    activeSnapshot: snapshot,
    navigate: vi.fn() as never,
    refreshBots: async () => undefined,
    updateSnapshot: noop,
    commitComputer: noop,
    clearReadBoundary: noop,
    flushPendingBrowserNotifications: noop,
  } as unknown as Parameters<typeof useComposerActions>[0]);
  return (
    <ChatComposerArea
      composer={actions}
      inGroup={inGroup}
      groupId={inGroup ? group.id : undefined}
      active={inGroup ? undefined : bot}
      activeGroup={inGroup ? group : undefined}
      activeSnapshot={snapshot}
      meId={USER}
      memberName={() => undefined}
      recordingSkill={false}
      running={Boolean(snapshot?.activeRuns?.length)}
      enterToSend
      sendColors={undefined}
      modelPicker={null}
      onBotSaved={noop}
      space={{ spaceId: "space-1", phoneCallsEnabled: true }}
      dictationTranscribe={undefined}
      artifactTarget={inGroup ? { groupId: group.id } : { botId: bot.id }}
      mentionTargets={[]}
      agentSkills={[]}
      onSlashOpen={noop}
      openSettings={noop}
      openChatSettings={noop}
      setPanel={noop}
      setModelFocusRequest={noop}
    />
  );
}

async function show(status: string | null) {
  snapshot = chatSnapshot(status);
  await act(async () => root.render(<Harness />));
  await settle();
}

async function settle() {
  await act(async () => {
    for (let index = 0; index < 30; index++) await flushTimer();
  });
}

const textarea = () => container.querySelector<HTMLTextAreaElement>("textarea")!;
const queued = () =>
  [...container.querySelectorAll('[data-testid="koala-queued-message"]')].map(
    (row) => row.querySelector("span")?.textContent,
  );

async function write(value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(textarea(), value);
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

async function send(value: string) {
  await write(value);
  act(() => {
    textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

beforeEach(async () => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= () =>
    ({ matches: true, addEventListener() {}, removeEventListener() {} }) as never;
  const newMethod = (): ReturnType<typeof vi.fn> => vi.fn(async () => undefined);
  calls = {
    threads: recording<ReturnType<typeof vi.fn>>(
      { send: vi.fn(async () => ({ seq: 2 })) },
      newMethod,
    ),
  };
  rpc = recording(calls, () => recording({}, newMethod)) as unknown as typeof rpc;
  vi.mocked(uploadArtifactFile).mockReset();
  vi.mocked(uploadArtifactFile).mockResolvedValue({ id: "artifact-1" } as never);
  container = document.createElement("div");
  document.body.append(container);
  root = createQueryRoot(container);
  await show("running");
});

afterEach(() => {
  pageSession.dock.set({ page: null });
  act(() => root.unmount());
  container.remove();
  clearComposerDrafts();
  localStorage.clear();
  sessionStorage.clear();
  inGroup = false;
  activeBotId.current = bot.id;
  refs.activeGroupId.current = undefined;
  vi.restoreAllMocks();
});

/** Hands out, and keeps, a new entry for any name the page asks for. */
function recording<T>(table: Record<string, T>, create: () => T) {
  return new Proxy(table, {
    get(entries, name: string) {
      entries[name] ??= create();
      return entries[name];
    },
  });
}

/** The RPCs the page made, by name. */
const used = () =>
  Object.entries(calls).flatMap(([namespace, methods]) =>
    Object.entries(methods)
      .filter(([, method]) => method.mock.calls.length)
      .map(([method]) => `${namespace}.${method}`),
  );

it("sends a queued message to its own chat, without a reply or page opened after it was written", async () => {
  await send("first");
  expect(queued()).toEqual(["first"]);
  act(() => actions.replyToMessage(earlier));
  act(() => pageSession.dock.set({ page: { id: "p1", title: "Sales" } }));

  await show(null);

  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({
    botId: bot.id,
    text: "first",
    expectedThreadId: "t1",
    replyToMessageId: undefined,
    queued: { questionsOnScreen: [] },
  });
  // The reply waits for the message the person writes next.
  expect(actions.replyTarget).toBe(earlier);
  expect(queued()).toEqual([]);
});

it("answers the model's picture question for the queued message, not the draft", async () => {
  const photo = new File(["x"], "photo.png", { type: "image/png" });
  act(() => void actions.onAttachmentPick([photo]));
  await send("what is this?");
  expect(queued()).toEqual(["what is this?"]);
  await write("draft in progress");
  rpc.threads.send.mockRejectedValueOnce({
    status: 409,
    data: { reason: "model_image_input_unsupported" },
  });

  await show(null);
  const nonce = rpc.threads.send.mock.calls[0]?.[0].clientNonce;
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({ imageHandling: "confirm" });
  // Only the queued message's row offers it; the composer's own question would send the draft.
  const offers = [...container.querySelectorAll("button")].filter(
    (candidate) =>
      candidate.getAttribute("aria-label") === "Send as file" ||
      candidate.textContent?.trim() === "Send as file",
  );
  expect(offers).toHaveLength(1);
  expect(offers[0]?.closest('[data-testid="koala-queued-message"]')).not.toBeNull();
  act(() => offers[0]?.click());
  await settle();

  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  expect(rpc.threads.send.mock.calls[1]?.[0]).toMatchObject({
    clientNonce: nonce,
    text: "what is this?",
    imageHandling: "file",
    artifactIds: ["artifact-1"],
  });
  expect(textarea().value).toBe("draft in progress");
  expect(queued()).toEqual([]);
});

it("sends a refused queued message's saved file again after Edit, without saving it twice", async () => {
  // The server hands back the file an upload id already saved.
  vi.mocked(uploadArtifactFile).mockImplementation(
    async (_target, _file, meta) => ({ id: `saved:${meta.clientNonce}` }) as never,
  );
  const notes = new File(["x"], "notes.pdf", { type: "application/pdf" });
  act(() => void actions.onAttachmentPick([notes]));
  await send("with the notes");
  rpc.threads.send.mockRejectedValueOnce(
    Object.assign(new Error("The bot just asked you something."), { code: "QUESTION_WAITING" }),
  );
  await show(null);
  const [saved] = rpc.threads.send.mock.calls[0]?.[0].artifactIds ?? [];
  expect(saved).toBeDefined();
  expect(queued()).toEqual(["with the notes"]);

  // Changed words are a new message, carrying the file the refused send saved.
  const edit = container.querySelector<HTMLButtonElement>(
    '[data-testid="koala-queued-message"] button[aria-label="Edit"]',
  );
  act(() => edit?.click());
  await settle();
  await send("with the notes, read them first");

  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  expect(rpc.threads.send.mock.calls[1]?.[0]).toMatchObject({
    text: "with the notes, read them first",
    artifactIds: [saved],
  });
  expect(queued()).toEqual([]);
});

it("keeps each file with the message it was attached to when two are sent at once", async () => {
  act(() => void actions.onAttachmentPick([new File(["x"], "photo.png", { type: "image/png" })]));
  const enter = () =>
    act(() => {
      textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
  await write("with the photo");
  enter();
  // The second message goes before the first one's turn in the queue's lock comes up.
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(textarea(), "without it");
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
  enter();
  await settle();
  const [stored] = Object.entries(sessionStorage).filter(([key]) =>
    key.startsWith(`koala.chatSendQueue.${USER}.`),
  );
  expect(
    JSON.parse(stored![1]).map((item: { text: string; attachmentNames: string[] }) => [
      item.text,
      item.attachmentNames,
    ]),
  ).toEqual([
    ["with the photo", ["photo.png"]],
    ["without it", []],
  ]);
});

it("queues words dictated while the bot answers", async () => {
  let onFinal!: (text: string) => void;
  const listen = vi.spyOn(dictation, "listen").mockImplementation(async (options) => {
    onFinal = options.onFinal;
  });
  try {
    const mic = container.querySelector<HTMLButtonElement>('button[aria-label="Hold to talk"]');
    act(() => mic?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    act(() => onFinal("dictated words"));
    await settle();
    expect(rpc.threads.send).not.toHaveBeenCalled();
    expect(queued()).toEqual(["dictated words"]);

    await show(null);
    expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({ text: "dictated words" });
  } finally {
    listen.mockRestore();
  }
});

it("sends a queued group message only to the group thread it was written in", async () => {
  act(() => root.unmount());
  inGroup = true;
  activeBotId.current = undefined;
  refs.activeGroupId.current = group.id;
  root = createQueryRoot(container);
  await show("running");
  act(() => void actions.onAttachmentPick([new File(["x"], "plan.pdf")]));
  await send("for the group");
  expect(queued()).toEqual(["for the group"]);

  await show(null);

  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({
    groupId: group.id,
    text: "for the group",
    expectedThreadId: group.threadId,
  });
  expect(vi.mocked(uploadArtifactFile).mock.calls[0]?.[0]).toEqual({ groupId: group.id });
  expect(vi.mocked(uploadArtifactFile).mock.calls[0]?.[2]).toMatchObject({
    expectedThreadId: group.threadId,
  });
});

it("in a Reserved chat, sends nothing beyond the normal send, and keeps nothing after sign-out", async () => {
  // The chat holds a Reserved contract: its words must not reach anything but the chat itself.
  snapshot = {
    ...chatSnapshot("running"),
    messages: [
      {
        ...earlier,
        blocks: [{ kind: "text", text: "Contratto riservato Acero allegato." }],
      } as unknown as ThreadMessage,
    ],
  };
  await act(async () => root.render(<Harness />));
  await settle();
  const outward = {
    fetch: vi.fn(async () => new Response(null)),
    beacon: vi.fn(() => true),
    broadcast: vi.fn(),
  };
  vi.stubGlobal("fetch", outward.fetch);
  Object.defineProperty(navigator, "sendBeacon", { value: outward.beacon, configurable: true });
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      postMessage = outward.broadcast;
      close() {}
    },
  );
  const kept = vi.spyOn(Storage.prototype, "setItem");

  act(() => void actions.onAttachmentPick([new File(["x"], "contratto.pdf")]));
  await send("Contratto cliente Acero");

  expect(queued()).toEqual(["Contratto cliente Acero"]);
  expect(used()).toEqual([]);
  expect(uploadArtifactFile).not.toHaveBeenCalled();
  // The queue keeps the words in this tab's session only; the sent draft left the shared storage.
  const queueWrites = kept.mock.calls.flatMap(([key], index) =>
    key.startsWith("koala.chatSendQueue.")
      ? [kept.mock.contexts[index] === sessionStorage ? "session" : "local"]
      : [],
  );
  expect(new Set(queueWrites)).toEqual(new Set(["session"]));
  expect(Object.values(localStorage).join()).not.toContain("Acero");

  await show(null);

  expect(used()).toEqual(["threads.send"]);
  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({
    botId: bot.id,
    expectedThreadId: "t1",
    text: "Contratto cliente Acero",
    artifactIds: ["artifact-1"],
  });
  expect(uploadArtifactFile).toHaveBeenCalledTimes(1);
  expect(outward.fetch).not.toHaveBeenCalled();
  expect(outward.beacon).not.toHaveBeenCalled();
  expect(outward.broadcast).not.toHaveBeenCalled();

  // Queued again, then signed out before it went.
  await show("running");
  await send("Seconda bozza riservata");
  clearComposerDrafts();
  await show(null);
  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(
    Object.keys(sessionStorage).filter((key) => key.startsWith("koala.chatSendQueue.")),
  ).toEqual([]);
});

/** The open chat as the Shell runs it: the saved first frame, the live load and the live feed. */
function LiveHarness({ seed }: { seed: AppBootstrap }) {
  const thread = useThreadState(true);
  useThreadSync({
    rpc: rpc as unknown as ReturnType<typeof createSpaceRpc>,
    queries: spaceQueries(USER, null),
    thread,
    computerState: liveComputer,
    seed,
    active: bot,
    inGroup: false,
    groupId: undefined,
    activeGroup: undefined,
    activeBotId,
    activeGroupId: refs.activeGroupId,
    botsRef: refs.botsRef,
    searchParamsRef: ref(new URLSearchParams()),
    refreshBots: async () => undefined,
    notifyBrowserForEvent: noop,
    markBotReadIfVisible: noop,
    markGroupReadOnReply: noop,
    meId: USER,
  });
  snapshot = thread.snapshot;
  return <Harness />;
}

const liveComputer = {
  computerRef: ref(null),
  commitComputer: noop,
  cacheComputerFor: noop,
  showCachedComputer: noop,
  computerOpenRef: ref(false),
  computerBotIdRef: ref(null),
  refreshComputerScreen: async () => undefined,
  isOwnControlEvent: () => false,
  isOwnAnswer: () => false,
} as unknown as ComputerState;

it("waits for the live chat after a reload, and sends once the feed reconnects after the turn ended", async () => {
  // Written while the bot answered; then the tab reloads and the queue comes back.
  await send("written before the reload");
  expect(queued()).toEqual(["written before the reload"]);
  act(() => root.unmount());
  root = createQueryRoot(container);
  vi.spyOn(Math, "random").mockReturnValue(0);
  const firstLoad = deferred<ThreadSnapshot>();
  const reconnectLoad = deferred<ThreadSnapshot>();
  rpc.threads.get.mockReturnValueOnce(firstLoad.promise).mockReturnValueOnce(reconnectLoad.promise);
  const dropped = deferred<void>();
  rpc.threads.subscribe.mockImplementation(async () => ({
    [Symbol.asyncIterator]: () => ({
      // The server closes the stream: the feed is lost and reconnects.
      next: async (): Promise<IteratorResult<ProductEvent>> => {
        await dropped.promise;
        return { done: true, value: undefined };
      },
    }),
  }));
  // The space's saved start says the bot is idle, from before this turn began.
  await act(async () =>
    root.render(<LiveHarness seed={{ thread: chatSnapshot(null, 1) } as AppBootstrap} />),
  );
  await settle();
  expect(queued()).toEqual(["written before the reload"]);
  expect(rpc.threads.send).not.toHaveBeenCalled();

  firstLoad.resolve(chatSnapshot("running", 2));
  await settle();
  expect(rpc.threads.subscribe).toHaveBeenCalledTimes(1);
  expect(rpc.threads.send).not.toHaveBeenCalled();

  // The turn ends while the feed is down; the reconnect reloads the chat.
  dropped.resolve();
  await settle();
  expect(rpc.threads.get).toHaveBeenCalledTimes(2);
  expect(rpc.threads.send).not.toHaveBeenCalled();
  reconnectLoad.resolve(chatSnapshot(null, 3));
  await settle();

  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({
    botId: bot.id,
    expectedThreadId: "t1",
    text: "written before the reload",
  });
  expect(queued()).toEqual([]);
});

it("sends after a reload once the head check confirms the chat kept in memory", async () => {
  await send("written before the reload");
  act(() => root.unmount());
  // Earlier tests leave their chats in the app's shared cache.
  queryClient.clear();
  root = createQueryRoot(container);
  const head = deferred<{ threadId: string; cursor: number }>();
  (rpc.threads as Record<string, ReturnType<typeof vi.fn>>).head!.mockReturnValue(head.promise);
  rpc.threads.subscribe.mockImplementation(async () => ({
    [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }),
  }));
  // The chat kept in memory says the turn ended; the queue waits until the server agrees.
  await act(async () =>
    root.render(<LiveHarness seed={{ thread: chatSnapshot(null, 1) } as AppBootstrap} />),
  );
  await settle();
  expect(rpc.threads.send).not.toHaveBeenCalled();

  head.resolve({ threadId: "t1", cursor: 1 });
  await settle();

  expect(rpc.threads.get).not.toHaveBeenCalled();
  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({
    botId: bot.id,
    expectedThreadId: "t1",
    text: "written before the reload",
  });
});

it("keeps a message's nonce when Edit sends it back unchanged after its answer was lost", async () => {
  const lost = () => rpc.threads.send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const nonces = () => rpc.threads.send.mock.calls.map(([input]) => input.clientNonce);
  const edit = async () => {
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="koala-queued-message"] [aria-label="Edit"]',
        )
        ?.click(),
    );
    await settle();
  };
  const enter = async () => {
    act(() => {
      textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await settle();
  };
  await send("did it arrive?");
  // The server stores it, but its answer never comes back.
  lost();
  await show(null);
  expect(queued()).toEqual(["did it arrive?"]);

  await edit();
  expect(textarea().value).toBe("did it arrive?");
  lost();
  await enter();
  // The composer keeps the words for its own retry, which must still be the same message.
  expect(textarea().value).toBe("did it arrive?");
  await enter();
  const [first] = nonces();
  expect(nonces()).toEqual([first, first, first]);

  // Changed words are a new message, with a nonce of their own.
  await show("running");
  await send("second");
  lost();
  await show(null);
  await edit();
  await write("second, changed");
  await enter();
  const [, , , second, changed] = nonces();
  expect(changed).not.toBe(second);
});

it("counts a queued message as sent only once it goes", async () => {
  await send("one");
  await send("two");
  expect(localStorage.getItem(STAR_PROMPT_SENT_KEY)).toBeNull();

  await show(null);
  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  expect(localStorage.getItem(STAR_PROMPT_SENT_KEY)).toBe("2");
});
