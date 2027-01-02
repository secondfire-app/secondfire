import type { DashboardCardItem } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { markedRequest, requestPreview } from "./request-words";

const card = {
  title: "Estimate",
  botName: "Orders",
  block: { kind: "ask", text: "Review" },
} as DashboardCardItem;

it("warns before the short line even when only the omitted detail or bot name changes direction", () => {
  for (const request of [
    { ...card, block: { ...card.block, detail: "Total\u202e" } },
    { ...card, botName: "Orders\u2066" },
  ]) {
    expect(requestPreview(request, "Review")).toMatch(/^⚠.+\nReview$/);
  }
  expect(markedRequest(card, "Office\u202a")).toBe(true);
  expect(requestPreview({ ...card, botName: "שלום\u200f" }, "Review")).toBe("Review");
});
