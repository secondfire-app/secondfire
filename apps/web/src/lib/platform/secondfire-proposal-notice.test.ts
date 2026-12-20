import { expect, it } from "vitest";
import { i18n } from "../locale/i18n";
import { browserNotificationMessage } from "./browser-notifications";
import { proposalMessageId, withProposal } from "./secondfire-proposal-notice";

it("keeps a Freefall card private in the thread stream and navigates to the encoded message", () => {
  i18n.load("en", {});
  i18n.activate("en");
  const payload = {
    messageId: "card&other",
    blocks: [{ kind: "ask", computerProposal: true, text: "private text" }],
  };
  const notice = browserNotificationMessage(
    { type: "thread.message.created", payload },
    "private bot",
  );
  expect(notice.title).not.toContain("private bot");
  expect(JSON.stringify(notice)).not.toContain("private text");
  expect(withProposal("/app/g/team", proposalMessageId(payload))).toBe(
    "/app/g/team?m=card%26other",
  );
  const ordinary = { ...payload, blocks: [{ kind: "ask" }] };
  expect(
    browserNotificationMessage({ type: "thread.message.created", payload: ordinary }, "Bot name")
      .title,
  ).toBe("Bot name");
  expect(withProposal("/app/bot", proposalMessageId(ordinary))).toBe("/app/bot");
});
