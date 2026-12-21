// @vitest-environment jsdom

import { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { markRemoteImageLoaded, RemoteImagesContext, remoteImageRenders } from "./markdown";
import { MarkdownLinkPromptProvider, useMarkdownLinkTrust } from "./markdown-link-prompt";
import {
  chatsReserved,
  RemoteImageScopeContext,
  ReservedChatContent,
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
