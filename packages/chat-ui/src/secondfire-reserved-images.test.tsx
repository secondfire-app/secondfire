// @vitest-environment jsdom

import { deferred, flush } from "@secondfire/core/test-async";
import { act, useContext, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { markRemoteImageLoaded, RemoteImagesContext, remoteImageRenders } from "./markdown";
import { MarkdownLinkPromptProvider, useMarkdownLinkTrust } from "./markdown-link-prompt";
import {
  RemoteImageScopeContext,
  ReservedChatContent,
  useConfirmedChatLevel,
} from "./secondfire-reserved-images";

// Loaded images are remembered for the session, so each test uses its own address.
const imageFor = (name: string) => `https://images.example.test/${name}.png`;

type Seen = { image: boolean; sites: unknown; canTrust: boolean };

function Probe({ image, seen }: { image: string; seen: { current: Seen | null } }) {
  const load = useContext(RemoteImagesContext);
  const scope = useContext(RemoteImageScopeContext);
  const trust = useMarkdownLinkTrust();
  seen.current = {
    image: remoteImageRenders(image, load, false, scope),
    sites: trust.sites,
    canTrust: trust.trust !== null,
  };
  return null;
}

async function read(
  image: string,
  device: boolean,
  reserved: boolean | undefined,
  chatId = "chat-a",
) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const seen = { current: null as Seen | null };
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <MarkdownLinkPromptProvider trustedSites="all" trustSite={() => {}}>
        <RemoteImagesContext.Provider value={device}>
          <ReservedChatContent reserved={reserved} chatId={chatId}>
            <Probe image={image} seen={seen} />
          </ReservedChatContent>
        </RemoteImagesContext.Provider>
      </MarkdownLinkPromptProvider>,
    ),
  );
  act(() => root.unmount());
  return seen.current!;
}

async function loads(
  image: string,
  device: boolean,
  reserved: boolean | undefined,
  chatId = "chat-a",
) {
  return (await read(image, device, reserved, chatId)).image;
}

it("keeps web images waiting in a Reserved or unclassified chat and follows the device elsewhere", async () => {
  const image = imageFor("device");
  expect(await loads(image, true, true)).toBe(false);
  expect(await loads(image, true, undefined)).toBe(false);
  expect(await loads(image, false, false)).toBe(false);
  expect(await loads(image, true, false)).toBe(true);
});

it("counts a tap in a Reserved chat for that chat only", async () => {
  const image = imageFor("tap");
  markRemoteImageLoaded(image);
  expect(await loads(image, false, false)).toBe(true);
  expect(await loads(image, false, true)).toBe(false);
  markRemoteImageLoaded(image, "/chat-a");
  expect(await loads(image, false, true)).toBe(true);
  expect(await loads(image, false, true, "chat-b")).toBe(false);
  // Messages between bots name the whole conversation, so a tap with one peer stays there.
  markRemoteImageLoaded(image, "/bot-1/peer/bot-2");
  expect(await loads(image, false, undefined, "bot-1/peer/bot-2")).toBe(true);
  expect(await loads(image, false, undefined, "bot-1/peer/bot-3")).toBe(false);
});

it("never lets a render count as consent: a guarded chat waits for a real tap", async () => {
  const image = imageFor("render");
  expect(await loads(image, true, false)).toBe(true);
  expect(await loads(image, true, undefined)).toBe(false);
  expect(await loads(image, true, true)).toBe(false);
});

it("keeps the transcript mounted while the level moves between open and unknown", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const mounts = vi.fn();
  function Counter() {
    useEffect(() => mounts(), []);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  for (const reserved of [false, undefined, false, true])
    await act(async () =>
      root.render(
        <ReservedChatContent reserved={reserved} chatId="chat-a">
          <Counter />
        </ReservedChatContent>,
      ),
    );
  expect(mounts).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});

it("asks before every external link in a Reserved or unclassified chat", async () => {
  const image = imageFor("links");
  expect(await read(image, true, false)).toMatchObject({ sites: "all", canTrust: true });
  for (const reserved of [true, undefined])
    expect(await read(image, true, reserved)).toMatchObject({ sites: [], canTrust: false });
});

type Level = { voiceLocalOnly?: unknown; threadId?: string; cursor?: number };
type Chat = {
  threadId: string;
  voiceLocalOnly?: boolean;
  messages: { id: string; blocks?: unknown[] }[];
};

function LevelProbe({
  levels,
  chat,
  parent,
  read,
  seen,
}: {
  levels: boolean;
  chat: Chat;
  parent?: Chat;
  read: () => Promise<Level>;
  seen: { reserved?: boolean; recheck?: () => void };
}) {
  const { reserved, recheck } = useConfirmedChatLevel(levels, chat, read, parent);
  seen.reserved = reserved;
  seen.recheck = recheck;
  return null;
}

function openLevelProbe(levels = true) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const reads: ReturnType<typeof deferred<Level>>[] = [];
  const read = () => {
    const next = deferred<Level>();
    reads.push(next);
    return next.promise;
  };
  const seen: { reserved?: boolean; recheck?: () => void } = {};
  const root = createRoot(document.createElement("div"));
  const show = (chat: Chat, parent?: Chat) =>
    act(async () =>
      root.render(
        <LevelProbe levels={levels} chat={chat} parent={parent} read={read} seen={seen} />,
      ),
    );
  const answer = (level: Level) =>
    act(async () => {
      reads.at(-1)!.resolve({ threadId: "chat-a", ...level });
      await flush();
    });
  return { reads, seen, show, answer, close: () => act(() => root.unmount()) };
}

const open = (messages: Chat["messages"]): Chat => ({
  threadId: "chat-a",
  voiceLocalOnly: false,
  messages,
});

it("treats a stored level as unknown until the server confirms it, and again after a change signal", async () => {
  const probe = openLevelProbe();
  await probe.show(open([{ id: "m1" }]));
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: false });
  expect(probe.seen.reserved).toBe(false);

  await act(async () => probe.seen.recheck!());
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: true });
  expect(probe.seen.reserved).toBe(true);
  probe.close();
});

it("guards new contents from the render that shows them until the server answers", async () => {
  const probe = openLevelProbe();
  await probe.show(open([{ id: "m1", blocks: [] }]));
  await probe.answer({ voiceLocalOnly: false });
  // A new message, then an attachment added to a message already shown.
  await probe.show(open([{ id: "m1", blocks: [] }, { id: "m2" }]));
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: false });
  expect(probe.seen.reserved).toBe(false);
  await probe.show(open([{ id: "m1", blocks: [{ kind: "file" }] }, { id: "m2" }]));
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: true });
  expect(probe.seen.reserved).toBe(true);
  probe.close();
});

it("guards a side chat when the chat it was opened from changes", async () => {
  const probe = openLevelProbe();
  const side = open([{ id: "s1" }]);
  await probe.show(side, open([{ id: "p1" }]));
  await probe.answer({ voiceLocalOnly: false });
  await probe.show(side, open([{ id: "p1" }, { id: "p2" }]));
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: true });
  expect(probe.seen.reserved).toBe(true);
  probe.close();
});

it("opens a chat as soon as the server says it is no longer Reserved, whatever the stored copy says", async () => {
  const probe = openLevelProbe();
  await probe.show({ threadId: "chat-a", voiceLocalOnly: true, messages: [] });
  await probe.answer({ voiceLocalOnly: false });
  expect(probe.seen.reserved).toBe(false);
  probe.close();
});

it("keeps a chat guarded when its level cannot be read or the answer is not an explicit level for it", async () => {
  const probe = openLevelProbe();
  await probe.show(open([]));
  await act(async () => {
    probe.reads[0]!.reject(new Error("offline"));
    await flush();
  });
  expect(probe.seen.reserved).toBeUndefined();
  // Another chat's answer, and a server from before levels that sends only id and cursor.
  for (const level of [{ threadId: "chat-other", voiceLocalOnly: false }, { cursor: 4 }]) {
    await act(async () => probe.seen.recheck!());
    await probe.answer(level);
    expect(probe.seen.reserved).toBeUndefined();
  }
  probe.close();
});

it("guards a chat without a level field where the installation has levels, and opens it where not", async () => {
  const guarded = openLevelProbe(true);
  await guarded.show({ threadId: "chat-a", messages: [] });
  expect(guarded.seen.reserved).toBeUndefined();
  await guarded.answer({ voiceLocalOnly: false });
  expect(guarded.seen.reserved).toBe(false);
  guarded.close();
  const plain = openLevelProbe(false);
  await plain.show({ threadId: "chat-a", messages: [] });
  expect(plain.reads).toHaveLength(0);
  expect(plain.seen.reserved).toBe(false);
  plain.close();
});
