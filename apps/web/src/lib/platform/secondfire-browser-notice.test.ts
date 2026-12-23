import { expect, it } from "vitest";
import { i18n } from "../locale/i18n";
import { browserNotificationMessage } from "./browser-notifications";

it("uses generic copy for OS notices from a protected chat", () => {
  i18n.load("en", {});
  i18n.activate("en");
  const payload = { role: "bot", blocks: [{ kind: "text", text: "Checking the fixture" }] };
  const event = { type: "thread.message.created", payload } as const;
  expect(browserNotificationMessage(event, "Planner")).toEqual({
    title: "Planner",
    body: "Checking the fixture",
  });
  expect(
    browserNotificationMessage(
      { ...event, payload: { ...payload, koalaGenericNotice: true } },
      "Planner",
    ),
  ).toEqual({ title: "Chat update", body: "Open the chat to see the update." });
});
