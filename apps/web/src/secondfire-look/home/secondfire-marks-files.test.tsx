// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import type { DashboardCardItem, HomeMail } from "@secondfire/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

const read = vi.hoisted(() => ({ mail: undefined as unknown }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ isSuccess: true, isLoading: false, data: read.mail }),
}));
vi.mock("../look-reads", () => ({
  cardsQuery: () => ({}),
  useLookQueries: () => ({ dashboard: { homeMail: { queryOptions: () => ({}) } } }),
}));

import { ReviewFiles } from "./mail-files";

const RLO = "\u202E";
const LITERAL = "\\u{202e}";
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeAll(() => {
  i18n.load("en", {});
  i18n.activate("en");
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

it("warns about an attachment name before the decision, and still opens it", async () => {
  const name = `invoice ${RLO}fdp.exe`;
  read.mail = {
    attachments: [{ name, previewable: true, mimeType: "image/png" }],
  } as unknown as HomeMail;
  const card = {
    id: "card",
    canAnswer: true,
    status: "pending",
    runId: "run",
    block: { kind: "ask", approvalEffectId: "effect-1", detailFormat: "text", detail: "d" },
  } as unknown as DashboardCardItem;
  await act(async () => root.render(<ReviewFiles card={card} />));
  expect(container.textContent).toContain(`invoice ${LITERAL}fdp.exe`);
  expect(container.textContent).not.toContain(RLO);
  const open = container.querySelector("button")!;
  const notice = container.querySelector('[data-testid="reversing-marks-notice"]')!;
  expect(notice.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(open.getAttribute("aria-describedby")).toBe(notice.id);
});
