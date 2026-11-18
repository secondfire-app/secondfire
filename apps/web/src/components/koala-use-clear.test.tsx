// @vitest-environment jsdom
import { deferred, flush } from "@rakazo/core/test-async";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ClearConversationDialog } from "../pages/shell/create-delete-dialogs";

const fixture = vi.hoisted(() => ({ state: null as unknown }));
vi.mock("../pages/shell/koala-chats-data", () => ({ useKoalaChatsContext: () => fixture.state }));
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) =>
      parts.reduce((text, part, index) => `${text}${index ? values[index - 1] : ""}${part}`, ""),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
afterEach(() => {
  fixture.state = null;
  vi.unstubAllGlobals();
});
it("checks private contents before enabling clear and explains what remains", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const pending = deferred<{ hasPrivateData: boolean }>();
  const open = vi.fn(() => pending.promise);
  fixture.state = {
    botId: "agent",
    threadId: "chat",
    list: { data: { multiPerson: true } },
    rpc: { koalaChats: { open } },
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <ClearConversationDialog
          bot={{ id: "agent", name: "Invented agent" } as never}
          onCancel={() => {}}
          onConfirm={async () => {}}
        />,
      ),
    );
    const clear = () =>
      [...document.body.querySelectorAll("button")].find(
        (button) => button.textContent === "Clear",
      )!;
    expect(clear().disabled).toBe(true);
    await act(async () => {
      pending.resolve({ hasPrivateData: true });
      await flush();
    });
    expect(clear().disabled).toBe(false);
    expect(document.body.textContent).toContain(
      "Memories, notes, tickets and files belonging to this chat will be deleted. Items made common will remain.",
    );
    expect(open).toHaveBeenCalledWith({ threadId: "chat" });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
