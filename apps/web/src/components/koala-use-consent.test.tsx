// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import type { MessageBlock } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskCard } from "./messages/AskCard";

vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable() {} }),
}));
vi.mock("./vault/use-vault-contacts", () => ({ useVaultContacts: () => [] }));
it("renders the publication audience and complete text from structured consent", async () => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const content = "Invented private line\n".repeat(300);
  const block = {
    kind: "ask",
    text: "Legacy fallback title",
    detail: "Legacy fallback detail",
    approvalEffectId: "effect",
    status: "pending",
    useConsent: {
      operation: "publish",
      subject: "memory",
      audience: { kind: "agents", names: ["Invented agent"] },
      preview: ["MEMORY.md", content],
    },
    actions: [
      { id: "allow", label: "Allow once" },
      { id: "deny", label: "Deny" },
    ],
  } as unknown as Extract<MessageBlock, { kind: "ask" }>;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <AskCard
          block={block}
          canAnswer
          canDismiss={false}
          onDismiss={async () => {}}
          onAnswer={async () => {}}
        />,
      ),
    );
    expect(host.textContent).toContain("Make this memory common?");
    expect(host.textContent).toContain("Everyone who uses Invented agent will see it.");
    expect(host.querySelector('[data-testid="ask-detail"]')?.textContent).toContain(content);
    expect(host.textContent).not.toContain("Legacy fallback");
    expect(host.textContent).not.toContain("Always allow");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
