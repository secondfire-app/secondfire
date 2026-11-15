// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { MessageBlock } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { AskCard } from "./AskCard";

vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <span>{children}</span>,
  useLinkFavicon: () => ({ icon: null, unusable() {} }),
}));
vi.mock("./vault/use-vault-contacts", () => ({ useVaultContacts: () => [] }));
it.each(["send_email", "delete_email"])(
  "renders %s summary above the untouched detail",
  async (tool) => {
    i18n.load("en", {});
    i18n.activate("en");
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const block: Extract<MessageBlock, { kind: "ask" }> = {
      kind: "ask",
      text: "Review before action",
      approvalEffectId: "fixture-effect",
      detail: "to: alice@example.test\nsubject: Incontro\nbody: Domani\nids: mail-1",
      status: "pending",
      approvalSummary:
        tool === "send_email"
          ? { kind: "email", target: "alice@example.test", subject: "Incontro", preview: "Domani" }
          : { kind: "delete", target: "mail-1" },
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    };
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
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
      const summary = container.querySelector('[data-testid="koala-approval-summary"]');
      const detail = container.querySelector('[data-testid="ask-detail"]');
      expect(summary?.textContent).toContain(
        tool === "send_email" ? "Send an email to alice@example.test" : "Delete mail-1",
      );
      if (tool === "delete_email") expect(summary?.textContent).toContain("This cannot be undone");
      expect(detail?.textContent).toBe(block.detail);
      expect(
        summary &&
          detail &&
          summary.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.unstubAllGlobals();
    }
  },
);
