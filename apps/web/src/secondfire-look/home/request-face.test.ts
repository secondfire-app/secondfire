import { expect, it } from "vitest";
import { requestMark } from "./request-face";

it("marks the provider on a connection card, never an app mentioned in the question", () => {
  const block = {
    kind: "app_connect",
    status: "pending",
    name: "Mail",
    description: "Read a calendar invitation",
    provider: "google_calendar",
    logo: null,
  } as const;
  expect(requestMark(block)).toBe("calendar");
  expect(requestMark({ ...block, provider: "unlisted" })).toBe("key");
  expect(requestMark({ kind: "ask", status: "pending", text: "Open the calendar?" })).toBeNull();
});
