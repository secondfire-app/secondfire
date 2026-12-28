// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type {
  Bot,
  ChatQueueCard,
  ChatQueueView,
  ComputerStatus,
  Group,
  ThreadMessage,
  ThreadSnapshot,
} from "@secondfire/contracts";
import { MODEL_IMAGE_INPUT_UNVERIFIED } from "@secondfire/core";
import { deferred, flush as flushTimer } from "@secondfire/core/test-async";
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { toast } from "@secondfire/ui-web";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearComposerDrafts } from "../../../lib/composer/composer-draft";
import { migrateTabQueues } from "../../../lib/composer/secondfire-chat-queue";
import { uploadArtifactFile } from "../../../lib/pages/artifact-open";
import { createPageSession, PagesProvider } from "../../../lib/pages/pages";
import { queryClient } from "../../../lib/query/query";
import { createQueryRoot } from "../../../lib/query/query-root.test-support";
import type { createSpaceRpc } from "../../../lib/query/rpc";
import { spaceChanged } from "../../../lib/query/space-changes";
import { ChatComposerArea } from "./chat-composer-area";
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

const bot = { id: "bot-1", name: "Ada", threadId: "t1" } as Bot;
const group = { id: "group-1", name: "Sales", threadId: "tg" } as Group;
const earlier = { id: "m-1", seq: 1, role: "assistant", blocks: [] } as unknown as ThreadMessage;
let rpc: {
  pilot: Record<"chat", ReturnType<typeof vi.fn>>;
  threads: Record<"get" | "send" | "stop", ReturnType<typeof vi.fn>>;
  notifications: { subscribe: ReturnType<typeof vi.fn> };
  spacePolicy: { get: ReturnType<typeof vi.fn> };
  models: Record<"credentials" | "list", ReturnType<typeof vi.fn>>;
};
let inGroup = false;
let chatSend: "queue" | "steer" = "queue";
let enterToSend = true;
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

/** The queue's routes, kept in memory: what each request asked, and the queue they answer with. */
let server: {
  view: ChatQueueView;
  requests: { method: string; path: string; body?: Record<string, unknown> }[];
  /** The answer of the next POST, when a test needs one other than the stored queue. */
  next?: { status: number; body: unknown };
  /** Holds every POST's answer until it settles, as a slow server does. */
  slow?: Promise<unknown>;
};

function card(id: string, text: string, extra: Partial<ChatQueueCard> = {}): ChatQueueCard {
  return { id, text, mentions: [], files: [], state: "waiting", editing: false, ...extra };
}

function queueView(cards: ChatQueueCard[], extra: Partial<ChatQueueView> = {}): ChatQueueView {
  return { threadId: "t1", cards, paused: null, busy: true, asking: false, ...extra };
}

function chatSnapshot(status: string | null): ThreadSnapshot {
  const runs = status ? [{ id: "run-1", status, botId: bot.id }] : [];
  return {
    ...(inGroup
      ? { groupId: group.id, threadId: group.threadId }
      : { botId: bot.id, threadId: "t1" }),
    cursor: 1,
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
    <PagesProvider value={{ open: noop, session: pageSession }}>
      <SecondfirePreferencesContext.Provider
        value={{
          data: { theme: "system", agents: {}, chatSend },
          error: null,
          save: async () => {},
        }}
      >
        <ChatComposerArea
          composer={actions}
          inGroup={inGroup}
          groupId={inGroup ? group.id : undefined}
          active={inGroup ? undefined : bot}
          activeGroup={inGroup ? group : undefined}
          activeSnapshot={snapshot}
          meId="user-1"
          memberName={() => undefined}
          recordingSkill={false}
          running={Boolean(snapshot?.activeRuns?.length)}
          enterToSend={enterToSend}
          sendColors={undefined}
          modelPicker={null}
          onBotSaved={noop}
          space={{ spaceId: "space-1" }}
          phoneCallsEnabled
          voiceCall={undefined}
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
      </SecondfirePreferencesContext.Provider>
    </PagesProvider>
  );
}

async function show(status: string | null) {
  snapshot = chatSnapshot(status);
  await act(async () => root.render(<Harness />));
  await settle();
}

/** The server's queue changes, and the Shell's one stream brings its signal. */
async function serve(view: ChatQueueView) {
  server.view = view;
  await act(async () => spaceChanged("chatQueue", root.queryClient));
  await settle();
}

async function settle() {
  await act(async () => {
    for (let index = 0; index < 30; index++) await flushTimer();
  });
}

const textarea = () =>
  container.querySelector<HTMLTextAreaElement>('textarea[name="chat-message"]')!;
const rows = () => [...container.querySelectorAll('[data-testid="koala-queued-message"]')];
const queued = () => rows().map((row) => row.querySelector("[data-queue-text]")?.textContent);
const posted = (path: string) =>
  server.requests
    .filter((request) => request.path === `/api/secondfire/chat-queue${path}`)
    .map((request) => request.body);
const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find(
    (candidate) => candidate.getAttribute("aria-label") === label,
  );

async function type(target: HTMLTextAreaElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  act(() => {
    setValue?.call(target, value);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
}

async function send(value: string, keys: KeyboardEventInit = {}) {
  await type(textarea(), value);
  act(() => {
    textarea().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...keys }),
    );
  });
  await settle();
}

async function click(target: HTMLElement | undefined) {
  expect(target).toBeDefined();
  act(() => target?.click());
  await settle();
}

async function press(target: HTMLElement | undefined, key: string) {
  expect(target).toBeDefined();
  act(() => {
    target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
  await settle();
}

/** The stored queue's answer to a submit: queued while the bot works, sent when idle. */
function submitted(body: { clientNonce: string; text?: string }) {
  if (!server.view.busy) return { queued: false, sent: { seq: 2 } };
  server.view = queueView([...server.view.cards, card(body.clientNonce, body.text ?? "")]);
  return { queued: true, queue: server.view };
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
  server = { view: queueView([]), requests: [] };
  rpc = {
    pilot: { chat: vi.fn(async () => ({ working: false, unconfirmed: [], untold: [] })) },
    threads: {
      get: vi.fn(async () => snapshot),
      send: vi.fn(async () => ({ seq: 2 })),
      stop: vi.fn(async () => undefined),
    },
    notifications: { subscribe: vi.fn() },
    spacePolicy: { get: vi.fn(async () => null) },
    models: { credentials: vi.fn(async () => []), list: vi.fn(async () => []) },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const { pathname } = new URL(url, "http://koala.test");
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      server.requests.push({ method: init.method ?? "GET", path: pathname, body });
      const answer = init.method === "POST" ? server.next : undefined;
      server.next = undefined;
      if (init.method === "POST") await server.slow;
      const json =
        answer?.body ??
        (pathname.endsWith("/submit")
          ? submitted(body)
          : body
            ? { queue: server.view }
            : server.view);
      return new Response(JSON.stringify(json), {
        status: answer?.status ?? 200,
        headers: { "content-type": "application/json" },
      });
    }),
  );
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
  queryClient.clear();
  localStorage.clear();
  inGroup = false;
  chatSend = "queue";
  enterToSend = true;
  activeBotId.current = bot.id;
  refs.activeGroupId.current = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("queues what is written while the bot works on the server, where every device sees it", async () => {
  await send("first");

  expect(posted("/submit")).toEqual([
    expect.objectContaining({ botId: bot.id, text: "first", expectedThreadId: "t1" }),
  ]);
  expect(rpc.threads.send).not.toHaveBeenCalled();
  expect(queued()).toEqual(["first"]);
  expect(textarea().value).toBe("");
});

it("hands an idle bot the message at once through the same route", async () => {
  server.view = queueView([], { busy: false });
  await show(null);
  await send("hello");

  expect(posted("/submit")).toEqual([expect.objectContaining({ text: "hello" })]);
  expect(rpc.threads.send).not.toHaveBeenCalled();
  expect(queued()).toEqual([]);
});

it("sends into the running turn with Cmd or Ctrl+Enter, the other way round from the setting", async () => {
  await send("steer this", { ctrlKey: true });
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({ botId: bot.id, text: "steer this" });
  expect(posted("/submit")).toEqual([]);

  chatSend = "steer";
  await show("running");
  await send("straight in");
  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  await send("wait for the turn", { metaKey: true });
  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  expect(posted("/submit")).toEqual([expect.objectContaining({ text: "wait for the turn" })]);
});

it("sends a reply or an open page as in the original, never through the queue", async () => {
  act(() => actions.replyToMessage(earlier));
  await send("about that");
  act(() => pageSession.dock.set({ page: { id: "p1", title: "Sales" } }));
  await send("about the page");

  expect(rpc.threads.send).toHaveBeenCalledTimes(2);
  expect(rpc.threads.send.mock.calls[0]?.[0]).toMatchObject({ replyToMessageId: earlier.id });
  expect(posted("/submit")).toEqual([]);
});

it("keeps the uploaded files with the queued message", async () => {
  act(() => void actions.onAttachmentPick([new File(["x"], "notes.pdf")]));
  await send("read these");

  expect(vi.mocked(uploadArtifactFile).mock.calls[0]?.[2]).toMatchObject({
    expectedThreadId: "t1",
  });
  expect(posted("/submit")).toEqual([
    expect.objectContaining({ text: "read these", artifactIds: ["artifact-1"] }),
  ]);
  expect(actions.activePendingAttachments).toEqual([]);
});

it("queues a group message for the group thread", async () => {
  act(() => root.unmount());
  inGroup = true;
  activeBotId.current = undefined;
  refs.activeGroupId.current = group.id;
  root = createQueryRoot(container);
  await show("running");
  await send("for the group");

  expect(posted("/submit")).toEqual([
    expect.objectContaining({ groupId: group.id, text: "for the group" }),
  ]);
});

it("shows the server's queue and sends each action for the card it names", async () => {
  await serve(queueView([card("c1", "first"), card("c2", "second")]));
  expect(queued()).toEqual(["first", "second"]);

  await click(button("Send now", rows()[1]));
  await click(button("Delete", rows()[0]));
  await click(button("Clear queue"));
  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "send-now", id: "c2" },
    { botId: bot.id, expectedThreadId: "t1", action: "delete", id: "c1" },
    { botId: bot.id, expectedThreadId: "t1", action: "clear" },
  ]);
  // Send all joins the cards into one message, so it waits for the bot to be idle.
  expect(button("Send all")).toBeUndefined();
});

it("pauses after Stop until Resume, and offers Send all while the bot is idle", async () => {
  server.view = queueView([card("c1", "first"), card("c2", "second")], {
    busy: false,
    paused: "stopped",
  });
  await show(null);
  expect(container.textContent).toContain("Paused because you stopped the bot");

  await click(button("Resume"));
  await click(button("Send all"));
  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "resume" },
    // The cards on screen: one queued or opened for editing elsewhere meanwhile refuses it.
    { botId: bot.id, expectedThreadId: "t1", action: "send-all", ids: ["c1", "c2"] },
  ]);
});

it("says why Send now waits while the bot asks a question", async () => {
  server.view = queueView([card("c1", "first")], { busy: false, asking: true });
  await show("waiting_input");
  expect(container.textContent).toContain("Waiting for your answer");
  server.next = {
    status: 409,
    body: { error: "A question waits", code: "QUESTION_WAITING", status: 409 },
  };

  const shown = vi.spyOn(toast, "error");
  await click(button("Send now", rows()[0]));

  expect(shown).toHaveBeenCalledWith(
    "The bot just asked you something. Answer it, then send the queued message.",
  );
});

it("edits a card under a lease that stops the queue there, and saves only the words", async () => {
  await serve(queueView([card("c1", "first"), card("c2", "second")]));
  server.next = {
    status: 200,
    body: {
      queue: queueView([card("c1", "first", { editing: true }), card("c2", "second")]),
      lease: "L1",
    },
  };
  await click(button("Edit", rows()[0]));
  const editor = rows()[0]?.querySelector("textarea");
  expect(editor?.value).toBe("first");

  await type(editor!, "first, but better");
  await click(button("Save", rows()[0]));

  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "edit-start", id: "c1" },
    {
      botId: bot.id,
      expectedThreadId: "t1",
      action: "edit-save",
      id: "c1",
      lease: "L1",
      text: "first, but better",
    },
  ]);
  expect(rows()[0]?.querySelector("textarea")).toBeNull();
});

it("edits one card at a time, so an open edit's lease never outlives its editor", async () => {
  await serve(queueView([card("c1", "first"), card("c2", "second")]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  expect(button("Edit", rows()[1])?.disabled).toBe(true);
  await click(button("Edit", rows()[1]));
  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "edit-start", id: "c1" },
  ]);
});

it("drops an open edit whose card leaves the queue, so Edit works on the cards that follow", async () => {
  await serve(queueView([card("c1", "first"), card("c2", "second")]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  // Another tab deletes the card under edit.
  await serve(queueView([card("c2", "second")]));
  expect(rows()[0]?.querySelector("textarea")).toBeNull();
  expect(button("Edit", rows()[0])?.disabled).toBe(false);

  // Clear queue empties it, and a new message queues later.
  await serve(queueView([]));
  await serve(queueView([card("c3", "third")]));
  expect(button("Edit", rows()[0])?.disabled).toBe(false);
});

it("moves a card with the keyboard as dragging does", async () => {
  await serve(queueView([card("c1", "first"), card("c2", "second"), card("c3", "third")]));
  await press(button("Drag to reorder", rows()[2]), "ArrowUp");
  await press(button("Drag to reorder", rows()[0]), "ArrowDown");

  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "move", id: "c3", before: "c2" },
    { botId: bot.id, expectedThreadId: "t1", action: "move", id: "c1", before: "c3" },
  ]);
});

it("asks the server to send the next card when the chat on screen goes idle", async () => {
  await serve(queueView([card("c1", "first")]));
  expect(posted("/action")).toEqual([]);

  server.view = queueView([card("c1", "first")], { busy: false });
  await show(null);

  expect(posted("/action")).toEqual([{ botId: bot.id, expectedThreadId: "t1", action: "drain" }]);
});

it("marks a card the server holds, with its reason, and offers Send as file for pictures", async () => {
  await serve(
    queueView([
      card("c1", "what is this?", {
        state: "held",
        hold: { reason: "picture" },
        files: [{ id: "a1", name: "photo.png" }],
      }),
      card("c2", "and this", { state: "held", hold: { reason: "refused", message: "Too long" } }),
    ]),
  );

  expect(rows()[0]?.textContent).toContain("The model can't see pictures");
  expect(rows()[1]?.textContent).toContain("Too long");
  expect(button("Send now", rows()[0])).toBeUndefined();
  await click(button("Send as file", rows()[0]));
  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "send-as-file", id: "c1" },
  ]);
});

it("says why a picture could not be checked, and offers to try again or send it as a file", async () => {
  await serve(
    queueView([
      card("c1", "what is this?", {
        state: "held",
        hold: { reason: "picture", message: MODEL_IMAGE_INPUT_UNVERIFIED },
        files: [{ id: "a1", name: "photo.png" }],
      }),
    ]),
  );

  expect(rows()[0]?.textContent).toContain(MODEL_IMAGE_INPUT_UNVERIFIED);
  expect(rows()[0]?.textContent).not.toContain("The model can't see pictures");
  expect(button("Send as file", rows()[0])).toBeDefined();
  await click(button("Send now", rows()[0]));
  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "send-now", id: "c1" },
  ]);
});

it("follows the Shell's queue signal and opens no stream of its own", async () => {
  await serve(queueView([card("c1", "first")]));

  expect(queued()).toEqual(["first"]);
  expect(rpc.notifications.subscribe).not.toHaveBeenCalled();
});

it("with Enter to send off, Cmd or Ctrl+Enter sends as the setting says", async () => {
  enterToSend = false;
  await show("running");
  await send("wait for the turn", { metaKey: true });

  expect(rpc.threads.send).not.toHaveBeenCalled();
  expect(posted("/submit")).toEqual([expect.objectContaining({ text: "wait for the turn" })]);
});

it("keeps the editor open until the save succeeds, and saves an emptied caption on a card with files", async () => {
  await serve(queueView([card("c1", "caption", { files: [{ id: "a1", name: "photo.png" }] })]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));
  const editor = () => rows()[0]?.querySelector("textarea");
  await type(editor()!, "");
  server.next = {
    status: 409,
    body: { error: "Gone", code: "CHAT_QUEUE_GONE", status: 409 },
  };
  await click(button("Save", rows()[0]));
  expect(editor()?.value).toBe("");

  await click(button("Save", rows()[0]));
  expect(editor()).toBeNull();
  expect(posted("/action")?.slice(1)).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "edit-save", id: "c1", lease: "L1", text: "" },
    { botId: bot.id, expectedThreadId: "t1", action: "edit-save", id: "c1", lease: "L1", text: "" },
  ]);
});

it("saves no empty words from the keyboard on a card without files", async () => {
  await serve(queueView([card("c1", "first")]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));
  const editor = rows()[0]!.querySelector("textarea")!;
  await type(editor, " ");
  await press(editor, "Enter");
  act(() => {
    editor.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await settle();

  expect(posted("/action")).toEqual([
    { botId: bot.id, expectedThreadId: "t1", action: "edit-start", id: "c1" },
  ]);
});

it("lets go of an edit when the person opens another chat", async () => {
  await serve(queueView([card("c1", "first")]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  inGroup = true;
  activeBotId.current = undefined;
  refs.activeGroupId.current = group.id;
  await show("running");

  expect(posted("/action")).toContainEqual({
    botId: bot.id,
    expectedThreadId: "t1",
    action: "edit-cancel",
    id: "c1",
    lease: "L1",
  });
});

it("leaves a pause to the server when a new message goes straight to the bot", async () => {
  chatSend = "steer";
  server.view = queueView([card("c1", "first")], { busy: false, paused: "stopped" });
  await show(null);
  // The server clears the pause where the message landed.
  server.view = queueView([card("c1", "first")], { busy: false });

  await send("start again");

  expect(rpc.threads.send).toHaveBeenCalledTimes(1);
  expect(posted("/action")).toEqual([]);
  expect(container.textContent).not.toContain("Paused because you stopped the bot");
});

it("words a held card's refusal and a refused request in the person's language", async () => {
  await serve(
    queueView([
      card("c1", "for the old chat", {
        state: "held",
        hold: { reason: "refused", message: "raw server words", code: "CHAT_MOVED" },
      }),
    ]),
  );
  expect(rows()[0]?.textContent).toContain("This chat changed. Open it again to send.");
  expect(rows()[0]?.textContent).not.toContain("raw server words");

  server.next = {
    status: 400,
    body: { error: "Invalid request", code: "CHAT_QUEUE_INVALID", status: 400 },
  };
  const shown = vi.spyOn(toast, "error");
  await click(button("Delete", rows()[0]));
  expect(shown).toHaveBeenCalledWith(
    "The queue could not take this request. Reload the page and try again.",
  );
});

/** Opens the group chat, as the person does from the chat list. */
async function openGroup() {
  inGroup = true;
  activeBotId.current = undefined;
  refs.activeGroupId.current = group.id;
  await show("running");
}

it("sends the queue's words as the server holds them when an edit opens", async () => {
  await serve(queueView([card("c1", "old words")]));
  // Another window saved new words before this one heard of them.
  server.next = {
    status: 200,
    body: { queue: queueView([card("c1", "new words", { editing: true })]), lease: "L1" },
  };

  await click(button("Edit", rows()[0]));

  expect(rows()[0]?.querySelector("textarea")?.value).toBe("new words");
});

it("lets go of an edit whose lease comes back after the person opened another chat", async () => {
  await serve(queueView([card("c1", "first")]));
  const answer = deferred();
  server.slow = answer.promise;
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  await openGroup();
  server.slow = undefined;
  act(() => answer.resolve());
  await settle();

  expect(posted("/action")).toContainEqual({
    botId: bot.id,
    expectedThreadId: "t1",
    action: "edit-cancel",
    id: "c1",
    lease: "L1",
  });
});

it("lets go of an edit whose lease comes back after the bot moved to another thread", async () => {
  await serve(queueView([card("c1", "first")]));
  const answer = deferred();
  server.slow = answer.promise;
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  // The same bot's chat moved from the shared thread to a private one meanwhile.
  await serve(queueView([card("c9", "private")], { threadId: "t2" }));
  server.slow = undefined;
  act(() => answer.resolve());
  await settle();

  expect(posted("/action")).toContainEqual({
    botId: bot.id,
    expectedThreadId: "t1",
    action: "edit-cancel",
    id: "c1",
    lease: "L1",
  });
  expect(rows().map((row) => row.textContent)).toEqual([expect.stringContaining("private")]);
  expect(rows()[0]?.querySelector("textarea")).toBeNull();
});

/** The composer moves to the bot's other thread before that thread's queue arrives. */
async function showThread(threadId: string) {
  snapshot = { ...chatSnapshot("running"), threadId } as ThreadSnapshot;
  await act(async () => root.render(<Harness />));
  await settle();
}

it("lets go of an edit whose lease comes back after the composer moved to the bot's other thread", async () => {
  await serve(queueView([card("c1", "first")]));
  const answer = deferred();
  server.slow = answer.promise;
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));

  await showThread("t2");
  server.slow = undefined;
  act(() => answer.resolve());
  await settle();

  expect(posted("/action")).toContainEqual(
    expect.objectContaining({ action: "edit-cancel", id: "c1", lease: "L1" }),
  );
  expect(container.querySelector("[data-testid='koala-chat-queue'] textarea")).toBeNull();
});

it("lets go of an open edit when the bot's other thread's queue arrives before the composer moves", async () => {
  await serve(queueView([card("c1", "first")]));
  server.next = { status: 200, body: { queue: server.view, lease: "L1" } };
  await click(button("Edit", rows()[0]));
  expect(rows()[0]?.querySelector("textarea")).not.toBeNull();

  // The composer still shows t1 when the queue of the private thread t2 comes in.
  await serve(queueView([card("c9", "private")], { threadId: "t2" }));

  expect(posted("/action")).toContainEqual({
    botId: bot.id,
    expectedThreadId: "t1",
    action: "edit-cancel",
    id: "c1",
    lease: "L1",
  });
});

it("never shows a queued answer for the thread the composer left", async () => {
  const answer = deferred();
  server.slow = answer.promise;
  server.next = {
    status: 200,
    body: { queued: true, queue: queueView([card("n1", "For the shared chat")]) },
  };
  await send("For the shared chat");

  await showThread("t2");
  server.view = queueView([], { threadId: "t2" });
  server.slow = undefined;
  act(() => answer.resolve());
  await settle();

  expect(queued()).toEqual([]);
});

const formerOwner = "koala.chatSendQueue.owner";
const formerChat = "koala.chatSendQueue.space-1:bot:bot-1";

it("does not assign a different or missing owner's saved queues to the previous owner", async () => {
  sessionStorage.setItem(formerOwner, "user-1");
  sessionStorage.setItem(formerChat, '[{"id":"pending"}]');
  sessionStorage.setItem("secondfire.chatSendQueue.space-2:bot:bot-2", '[{"id":"other"}]');
  try {
    for (const owner of [null, "user-2"]) {
      if (owner) sessionStorage.setItem("secondfire.chatSendQueue.owner", owner);
      const before = { ...sessionStorage };
      await migrateTabQueues();
      expect({ ...sessionStorage }).toEqual(before);
    }
  } finally {
    sessionStorage.clear();
  }
});

it("preserves old queues once without replaying them", async () => {
  sessionStorage.setItem(formerOwner, "user-1");
  sessionStorage.setItem(formerChat, '[{"id":"pending"}]');
  sessionStorage.setItem("other.key", "kept");

  act(() => root.unmount());
  root = createQueryRoot(container);
  await show("running");

  await migrateTabQueues();
  expect({ ...sessionStorage }).toEqual({
    "other.key": "kept",
    "secondfire.chatSendQueue.owner": "user-1",
    "secondfire.chatSendQueue.space-1:bot:bot-1": '[{"id":"pending"}]',
  });
  expect(queued()).toEqual([]);
  sessionStorage.clear();
});
