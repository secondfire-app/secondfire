// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { KoalaEmailDraftView } from "./koala-access-email";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

it("screen 16 copies the draft and opens a mail composer, with no send operation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const access = vi.fn();
  try {
    await act(async () =>
      root.render(
        <KoalaEmailDraftView
          draft={{
            to: ["client@example.test"],
            subject: "Agreement & plans",
            body: "Hello\nDraft text",
            botName: "Legal",
          }}
          emailBlocked
          onAccess={access}
        />,
      ),
    );
    expect(host.textContent).toContain("Draft, not sent");
    expect(host.textContent).toContain("Legal does not send email for you");
    const anchor = host.querySelector("a")!;
    expect(anchor.href).toBe(
      "mailto:client%40example.test?subject=Agreement%20%26%20plans&body=Hello%0ADraft%20text",
    );
    const click = async (label: string) => {
      await act(async () =>
        [...host.querySelectorAll("button")]
          .find((button) => button.textContent === label)!
          .click(),
      );
    };
    await click("Copy");
    expect(writeText).toHaveBeenCalledWith("Agreement & plans\n\nHello\nDraft text");
    await click("What it does for me");
    expect(access).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
