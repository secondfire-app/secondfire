import { expect, it } from "vitest";
import { expoPushData } from "../../notifications/expo-push.js";
import { proposalLink, proposalNotice } from "./secondfire-proposal-notice.js";

it("opens the committed card without shipping text, sender, an approval answer or a secret", () => {
  const message = proposalNotice("bot", "thread", "card");
  expect(expoPushData(message, "space", "delivery")).toEqual({
    kind: "help",
    messageId: "card",
    botId: "bot",
    threadId: "thread",
    spaceId: "space",
    deliveryId: "delivery",
  });
  expect(proposalLink(message)).toEqual({ messageId: "card" });
  expect(proposalLink({ ...message, kind: "completion" })).toEqual({});
  expect(proposalLink(proposalNotice("bot", "thread"))).toEqual({});
});
