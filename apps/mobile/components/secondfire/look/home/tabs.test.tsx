// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import type { PhoneFrameProps, PhoneInbox } from "./tabs";
import { PhoneFrame, usePhoneTabs } from "./tabs";

function Pages({ chat, tab, switchTo }: PhoneFrameProps) {
  const [detail, open] = useState(false);
  return (
    <>
      {tab === "chat" ? chat : detail ? "Request" : tab}
      <button type="button" onClick={() => open(true)}>
        Read
      </button>
      <button type="button" onClick={() => switchTo("chat")}>
        Chat
      </button>
    </>
  );
}

function Inbox({ space, standalone }: { space: string; standalone: boolean }) {
  const tabs = usePhoneTabs(standalone);
  const inbox = { me: { userId: "reader", spaceId: space } } as PhoneInbox;
  return (
    tabs?.wrap(
      "Conversations",
      inbox,
      () => {},
      async () => {},
      {
        data: undefined,
        expanded: false,
        visible: false,
        layoutKey: "",
        refresh: async () => {},
        toggleExpanded: () => {},
        dismiss: () => {},
      },
    ) ?? "Original"
  );
}

it("keeps off and embedded inboxes intact and leaves one Space's open request behind on a switch", () => {
  const node = document.createElement("div");
  const root = createRoot(node);
  const draw = (space: string, enabled = true, standalone = true) =>
    act(() => {
      root.render(
        <PhoneFrame.Provider value={enabled ? Pages : null}>
          <Inbox space={space} standalone={standalone} />
        </PhoneFrame.Provider>,
      );
    });
  try {
    draw("office", false);
    expect(node.textContent).toBe("Original");
    draw("office", true, false);
    expect(node.textContent).toBe("Original");
    draw("office");
    expect(node.textContent).toContain("home");
    act(() => node.querySelector("button")?.click());
    expect(node.textContent).toContain("Request");
    draw("site");
    expect(node.textContent).toContain("home");
    act(() => node.querySelectorAll("button")[1]?.click());
    expect(node.textContent).toContain("Conversations");
    draw("site", true, false);
    expect(node.textContent).toBe("Original");
    draw("site");
    expect(node.textContent).toContain("Conversations");
  } finally {
    act(() => root.unmount());
  }
});
