// @vitest-environment jsdom

import { deferred, flush } from "@rakazo/core/test-async";
import { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { markRemoteImageLoaded, RemoteImagesContext, remoteImageRenders } from "./markdown";
import { MarkdownLinkPromptProvider, useMarkdownLinkTrust } from "./markdown-link-prompt";
import {
  chatsReserved,
  RemoteImageScopeContext,
  ReservedChatContent,
  useConfirmedChatLevel,
} from "./secondfire-reserved-images";

const image = "https://images.example.test/photo.png";

type Seen = { image: boolean; sites: unknown; canTrust: boolean };

function Probe({ seen }: { seen: { current: Seen | null } }) {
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

async function read(device: boolean, reserved: boolean | undefined, chatId = "chat-a") {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const seen = { current: null as Seen | null };
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <MarkdownLinkPromptProvider trustedSites="all" trustSite={() => {}}>
        <RemoteImagesContext.Provider value={device}>
          <ReservedChatContent reserved={reserved} chatId={chatId}>
            <Probe seen={seen} />
          </ReservedChatContent>
        </RemoteImagesContext.Provider>
      </MarkdownLinkPromptProvider>,
    ),
  );
  act(() => root.unmount());
  return seen.current!;
}

async function loads(device: boolean, reserved: boolean | undefined, chatId = "chat-a") {
  return (await read(device, reserved, chatId)).image;
}

it("keeps web images waiting in a Reserved or unclassified chat and follows the device elsewhere", async () => {
  expect(await loads(true, true)).toBe(false);
  expect(await loads(true, undefined)).toBe(false);
  expect(await loads(true, false)).toBe(true);
  expect(await loads(false, false)).toBe(false);
});

it("counts a tap in a Reserved chat for that chat only", async () => {
  markRemoteImageLoaded(image);
  expect(await loads(false, false)).toBe(true);
  expect(await loads(false, true)).toBe(false);
  markRemoteImageLoaded(image, "/chat-a");
  expect(await loads(false, true)).toBe(true);
  expect(await loads(false, true, "chat-b")).toBe(false);
});

it("reads a side chat as Reserved when its parent is", () => {
  const open = { voiceLocalOnly: false };
  expect(chatsReserved(open, { voiceLocalOnly: true })).toBe(true);
  expect(chatsReserved(open, {})).toBe(false);
  expect(chatsReserved(open, null)).toBeUndefined();
});

it("asks before every external link in a Reserved or unclassified chat", async () => {
  expect(await read(true, false)).toMatchObject({ sites: "all", canTrust: true });
  for (const reserved of [true, undefined])
    expect(await read(true, reserved)).toMatchObject({ sites: [], canTrust: false });
});

type Level = { voiceLocalOnly?: boolean; threadId?: string } | undefined;
type Chat = { threadId: string; voiceLocalOnly?: boolean; messages: { id: string }[] };

function LevelProbe({
  chat,
  read,
  seen,
}: {
  chat: Chat;
  read: () => Promise<Level>;
  seen: { reserved?: boolean; recheck?: () => void };
}) {
  const { level, recheck } = useConfirmedChatLevel(chat, read);
  seen.reserved = chatsReserved(chat, level);
  seen.recheck = recheck;
  return null;
}

function openLevelProbe() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const reads: ReturnType<typeof deferred<Level>>[] = [];
  const read = () => {
    const next = deferred<Level>();
    reads.push(next);
    return next.promise;
  };
  const seen: { reserved?: boolean; recheck?: () => void } = {};
  const root = createRoot(document.createElement("div"));
  const show = (chat: Chat) =>
    act(async () => root.render(<LevelProbe chat={chat} read={read} seen={seen} />));
  const answer = (level: Level) =>
    act(async () => {
      reads.at(-1)!.resolve(level);
      await flush();
    });
  return { reads, seen, show, answer, close: () => act(() => root.unmount()) };
}

it("treats a stored level as unknown until the server confirms it, and again after a change signal", async () => {
  const probe = openLevelProbe();
  const chat = { threadId: "chat-a", voiceLocalOnly: false, messages: [{ id: "m1" }] };
  await probe.show(chat);
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: false });
  expect(probe.seen.reserved).toBe(false);

  await act(async () => probe.seen.recheck!());
  expect(probe.seen.reserved).toBeUndefined();
  await probe.answer({ voiceLocalOnly: true });
  expect(probe.seen.reserved).toBe(true);
  probe.close();
});

it("reads the level again on a new message without hiding the chat meanwhile", async () => {
  const probe = openLevelProbe();
  await probe.show({ threadId: "chat-a", voiceLocalOnly: false, messages: [{ id: "m1" }] });
  await probe.answer({ voiceLocalOnly: false });
  await probe.show({
    threadId: "chat-a",
    voiceLocalOnly: false,
    messages: [{ id: "m1" }, { id: "m2" }],
  });
  expect(probe.reads).toHaveLength(2);
  expect(probe.seen.reserved).toBe(false);
  await probe.answer({ voiceLocalOnly: true });
  expect(probe.seen.reserved).toBe(true);
  probe.close();
});

it("keeps a chat guarded when its level cannot be read, and reads nothing without levels", async () => {
  const probe = openLevelProbe();
  await probe.show({ threadId: "chat-a", voiceLocalOnly: false, messages: [] });
  await act(async () => {
    probe.reads[0]!.reject(new Error("offline"));
    await flush();
  });
  expect(probe.seen.reserved).toBeUndefined();
  await act(async () => probe.seen.recheck!());
  await probe.answer({ threadId: "chat-other", voiceLocalOnly: false });
  expect(probe.seen.reserved).toBeUndefined();
  await probe.show({ threadId: "chat-b", messages: [] });
  expect(probe.reads).toHaveLength(2);
  expect(probe.seen.reserved).toBe(false);
  probe.close();
});
