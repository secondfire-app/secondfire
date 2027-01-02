// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { act } from "react";
import { expect, it, vi } from "vitest";
import type { AskCardProps } from "../components/messages/AskCard";
import { createQueryRoot } from "../lib/query/query-root.test-support";
import { bot, card, standInServer } from "./look.test-support";
import { QueueAsk } from "./missing-card";

it("keeps an answer typed in the queue before the attachment tools load", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  i18n.loadAndActivate({ locale: "en", messages: {} });
  const author = bot("office", "Office");
  const block: AskCardProps["block"] = {
    kind: "ask",
    status: "pending",
    text: "Which city?",
    actions: [{ id: "berlin", label: "Berlin" }],
  };
  const item = card(author, block.text, { block });
  standInServer({ bots: [author], cards: [item] });
  const container = document.createElement("div");
  const root = createQueryRoot(container);
  const answer = vi.fn(async () => {});
  try {
    act(() =>
      root.render(
        <Portraits value={new Map()}>
          <QueueAsk
            card={item}
            block={block}
            canAnswer
            canDismiss
            onAnswer={answer}
            onDismiss={answer}
          />
        </Portraits>,
      ),
    );
    const other = [...container.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Something else"),
    );
    act(() => other!.click());
    const field = () => container.querySelector<HTMLInputElement>("input");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        field(),
        "Tokyo",
      );
      field()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(field()?.value).toBe("Tokyo");
    await act(() => vi.dynamicImportSettled());
    expect(field()?.value).toBe("Tokyo");
    expect(answer).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
