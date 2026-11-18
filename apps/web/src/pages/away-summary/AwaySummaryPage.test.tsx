// @vitest-environment jsdom
import type { AwaySummary, AwaySummaryRow } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { AwaySummaryCard, AwaySummaryPage, awaySummaryChatPath } from "./AwaySummaryPage";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((text, part, index) => text + part + (values[index] ?? ""), ""),
    i18n: { locale: "it" },
  }),
  Trans: ({ children }: { children: import("react").ReactNode }) => children,
  Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
    (value === 1 ? one : other).replace("#", String(value)),
}));
vi.mock("@rakazo/ui-web", () => ({ BotAvatar: () => <span data-avatar /> }));
const row = (id: number, group: AwaySummaryRow["group"] = "done"): AwaySummaryRow => ({
  runId: `r${id}`,
  botId: "agent",
  botName: "Legale",
  color: "#2A92FE",
  koalaAppearance: null,
  group,
  task: { kind: "request", text: `Compito ${id}` },
  preview: `Risposta ${id}`,
  hasAttachment: false,
  occurredAt: "2026-11-15T11:00:00Z",
  threadId: "chat",
  groupId: null,
  groupName: null,
  messageId: `m${id}`,
});
const summary = (rows: AwaySummaryRow[]): AwaySummary => ({
  since: "2026-11-14T17:40:00Z",
  asOf: "2026-11-15T10:00:00Z",
  hasMore: false,
  rows,
});
const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render(rows: AwaySummaryRow[], ack = async () => {}, hasMore = false) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const open = vi.fn();
  const back = vi.fn();
  await act(async () =>
    root.render(
      <>
        <AwaySummaryCard summary={summary(rows)} active={false} mini={false} onOpen={() => {}} />
        <AwaySummaryPage
          summary={{ ...summary(rows), hasMore }}
          onAcknowledge={ack}
          onOpen={open}
          onBack={back}
        />
      </>,
    ),
  );
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  return { container, open, back, root };
}
const button = (container: HTMLElement, label: string) =>
  [...container.querySelectorAll("button")].find((node) => node.textContent === label)!;
it("hides empty groups and limits done to five until expanded", async () => {
  const { container } = await render(Array.from({ length: 25 }, (_, i) => row(i)));
  expect(container.querySelectorAll("[data-away-row]")).toHaveLength(5);
  expect(container.textContent).not.toContain("Waiting for you");
  expect(container.textContent).not.toContain("Failed");
  await act(async () => button(container, "Show 20 more").click());
  expect(container.querySelectorAll("[data-away-row]")).toHaveLength(25);
  await act(async () => button(container, "Show fewer").click());
  expect(container.querySelectorAll("[data-away-row]")).toHaveLength(5);
});
it("keeps all waiting and failed work, with the most important card label", async () => {
  const { container } = await render([
    row(0, "waiting"),
    row(1, "waiting"),
    row(2, "failed"),
    row(3),
  ]);
  expect([...container.querySelectorAll("h2")].map((node) => node.textContent)).toEqual([
    "Waiting for you2",
    "Failed1",
    "Done1",
  ]);
  expect(container.querySelector("[data-testid=sidebar-away-summary]")?.textContent).toContain(
    "2 waiting for you",
  );
  expect(button(container, "Mark as seen")).toBeDefined();
});
it("shows only waiting work after acknowledgment, without a dismiss button", async () => {
  const { container } = await render([row(0, "waiting")]);
  expect(button(container, "Mark as seen")).toBeUndefined();
  expect(container.querySelector("[data-testid=sidebar-away-summary]")?.textContent).toContain(
    "1 waiting for you",
  );
});
it("hides the card when empty", async () => {
  const { container } = await render([]);
  expect(container.querySelector("[data-testid=sidebar-away-summary]")).toBeNull();
});
it("opens a row, navigates with arrows and returns with Escape", async () => {
  const { container, open, back } = await render([row(0), row(1)]);
  const rows = container.querySelectorAll<HTMLButtonElement>("[data-away-row]");
  await act(async () => rows[0]!.click());
  expect(open).toHaveBeenCalledWith(row(0));
  rows[0]!.focus();
  await act(async () =>
    rows[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })),
  );
  expect(document.activeElement).toBe(rows[1]);
  await act(async () =>
    rows[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  expect(back).toHaveBeenCalledTimes(1);
});
it("keeps a failed acknowledgment reviewable and allows retry", async () => {
  const ack = vi.fn(async () => {
    throw new Error("offline");
  });
  const { container } = await render([row(0)], ack);
  await act(async () => button(container, "Mark as seen").click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Try again");
  expect(button(container, "Mark as seen").disabled).toBe(false);
  expect(container.querySelectorAll("[data-away-row]")).toHaveLength(1);
});
it("targets the exact message in direct and group chats", () => {
  expect(awaySummaryChatPath(row(0))).toBe("/app/agent?m=m0&chat=chat");
  expect(awaySummaryChatPath({ ...row(0), groupId: "group" })).toBe("/app/g/group?m=m0");
});

it("accepts Escape immediately after opening, before a row receives focus", async () => {
  const { back } = await render([row(0)]);
  await act(async () =>
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(back).toHaveBeenCalledTimes(1);
});

it("shows a safe incoming label and a translated attachment fallback", async () => {
  const { container } = await render([
    { ...row(1), task: { kind: "message", from: "" }, preview: "", hasAttachment: true },
  ]);
  expect(container.querySelector(".away-task")?.textContent).toBe("Incoming message");
  expect(container.querySelector(".away-preview")?.textContent).toBe("Replied with an attachment");
});
it("shows overflow guidance after Done, only when the server reports more work", async () => {
  const { container } = await render([row(1)], undefined, true);
  expect(container.querySelector(".away-group:last-child")?.textContent).toContain(
    "There are more: find them in Activity",
  );
});

it("keeps empty groups hidden when overflow consists only of pending work", async () => {
  const { container } = await render([row(1, "waiting")], undefined, true);
  expect([...container.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual([
    "Waiting for you1",
  ]);
  expect(container.textContent).toContain("There are more: find them in Activity");
});

it("leaves the preview blank when the server reports no response attachment", async () => {
  const { container } = await render([
    { ...row(1), preview: "", messageId: null, hasAttachment: false },
  ]);
  expect(container.querySelector(".away-preview")?.textContent).toBe("");
});

// Leonardo's comparison v3, point F: the page in the second look. A round key back and the title
// in the middle; what waits for the person is a row with the agent's koala, its name, «Needs an
// answer» and an arrow, with no time; finished work keeps its task, its answer and its time.
it("draws a request waiting for the person as the agent's name, «Needs an answer» and an arrow", async () => {
  const { container } = await render([row(1, "waiting"), row(2)]);
  const back = container.querySelector<HTMLButtonElement>('button[aria-label="Back to the list"]');
  expect(back?.getAttribute("data-koala-glass")).toBe("round");
  const waiting = container.querySelector<HTMLElement>('[data-away-row="r1"]')!;
  expect(waiting.querySelector(".away-name")?.textContent).toBe("Legale");
  expect(waiting.querySelector("[data-koala-away-need]")?.textContent).toBe("Needs an answer");
  expect(waiting.querySelector("[data-koala-away-row-arrow]")).not.toBeNull();
  expect(waiting.querySelector("time")).toBeNull();
  expect(waiting.textContent).not.toContain("Compito 1");
  const done = container.querySelector<HTMLElement>('[data-away-row="r2"]')!;
  expect(done.querySelector(".away-task")?.textContent).toBe("Compito 2");
  expect(done.querySelector("time")).not.toBeNull();
  expect(done.querySelector("[data-koala-away-row-arrow]")).toBeNull();
  // Each group's rows sit together in one white group, under the group's title.
  expect(container.querySelectorAll(".away-group [data-koala-away-rows]")).toHaveLength(2);
});
