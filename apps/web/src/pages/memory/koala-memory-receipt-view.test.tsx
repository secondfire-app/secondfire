// @vitest-environment jsdom

import { KoalaMemoryReceiptMarkdown } from "@rakazo/chat-ui/web";
import type { MemoryReceipt } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { MemoryReceiptHistory, MemoryReceiptLatest } from "./koala-memory-receipt-view";
import { MemoryPage } from "./MemoryPage";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, other }: { value: number; other: string }) =>
      other.replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./MemoryMap", () => ({ MemoryMap: () => null }));
const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render(node: import("react").ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(node));
  return container;
}
const receipt = (changes: Partial<MemoryReceipt> = {}): MemoryReceipt => ({
  id: "receipt-1",
  botId: "bot-1",
  botName: "Amministrazione",
  userName: "Marta Bianchi",
  sourceAuthorName: null,
  toolName: "write",
  startedByPerson: true,
  originType: "person",
  routineName: null,
  createdAt: "2026-11-16T10:42:00Z",
  sourceThreadId: "thread-1",
  sourceMessageId: "message-1",
  ...changes,
});
const context = {
  bots: [{ id: "bot-1", name: "Amministrazione", threadId: "thread-1", color: "#00C972" }],
  groups: [],
  navigate: vi.fn(),
};
const three = [
  receipt(),
  receipt({
    id: "2",
    botName: "Legale",
    startedByPerson: false,
    originType: "routine",
    routineName: "Scadenze dei contratti",
    sourceThreadId: null,
    sourceMessageId: null,
  }),
  receipt({ id: "3", botName: null, sourceThreadId: null, sourceMessageId: null }),
];
it("renders three real receipt rows, manual attribution and only authorized message links", async () => {
  const container = await render(<MemoryReceiptHistory receipts={three} context={context} />);
  expect(container.querySelectorAll(".koala-memory-receipt-row")).toHaveLength(3);
  expect(container.textContent).toContain("for Marta Bianchi");
  expect(container.textContent).toContain("scheduled activity «Scadenze dei contratti»");
  expect(container.textContent).toContain("by hand");
  expect(container.querySelectorAll("a")).toHaveLength(1);
  expect(container.querySelector("a")?.getAttribute("href")).toBe("/app/bot-1?m=message-1");
  expect(container.querySelectorAll(".koala-memory-receipt-person")).toHaveLength(1);
});
it("uses the saved agent identity even after a rename or with duplicate names", async () => {
  const container = await render(
    <MemoryReceiptHistory
      receipts={[receipt()]}
      context={{
        ...context,
        bots: [
          {
            ...context.bots[0]!,
            id: "another-bot",
            koalaAppearance: { ears: "classiche", nose: "classico", fur: "chiaro" },
          },
          {
            ...context.bots[0]!,
            name: "Renamed",
            koalaAppearance: { ears: "piegate", nose: "largo", fur: "medio" },
          },
        ],
      }}
    />,
  );
  expect(container.querySelector("[data-ears]")?.getAttribute("data-ears")).toBe("piegate");
  expect(container.querySelector("[data-nose]")?.getAttribute("data-nose")).toBe("largo");
});
it("shows five receipts, then all twenty, and can collapse them", async () => {
  const container = await render(
    <MemoryReceiptHistory
      receipts={Array.from({ length: 20 }, (_, i) => receipt({ id: String(i) }))}
      context={context}
    />,
  );
  expect(container.querySelectorAll(".koala-memory-receipt-row")).toHaveLength(5);
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".koala-memory-receipt-toggle")!.click(),
  );
  expect(container.querySelectorAll(".koala-memory-receipt-row")).toHaveLength(20);
  expect(container.textContent).toContain("Show less");
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".koala-memory-receipt-toggle")!.click(),
  );
  expect(container.querySelectorAll(".koala-memory-receipt-row")).toHaveLength(5);
});
it("keeps an empty history but omits the last change", async () => {
  const container = await render(
    <>
      <MemoryReceiptLatest receipts={[]} />
      <MemoryReceiptHistory receipts={[]} context={context} />
    </>,
  );
  expect(container.textContent).toContain("No history before November 16.");
  expect(container.textContent).not.toContain("Last change");
});
it("opens a group message through the shell and hides incomplete source identifiers", async () => {
  const navigate = vi.fn();
  const container = await render(
    <MemoryReceiptHistory
      receipts={[receipt(), receipt({ id: "incomplete", sourceMessageId: null })]}
      context={{ bots: [], groups: [{ id: "group-1", threadId: "thread-1" }], navigate }}
    />,
  );
  const link = container.querySelector("a")!;
  expect(link.getAttribute("href")).toBe("/app/g/group-1?m=message-1");
  expect(container.querySelectorAll("a")).toHaveLength(1);
  await act(async () => link.click());
  expect(navigate).toHaveBeenCalledExactlyOnceWith("/app/g/group-1?m=message-1");
});
it("distinguishes a failed history request from a sheet without history", async () => {
  const retry = vi.fn();
  const container = await render(<MemoryReceiptHistory receipts={[]} error retry={retry} />);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Could not load history.",
  );
  expect(container.textContent).not.toContain("No history before");
  await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
  expect(retry).toHaveBeenCalledOnce();
});
it.each([
  ["external", "message received from outside"],
  ["agent", "passed from another agent"],
  ["other", "other origin"],
] as const)("does not label the owner as the speaker for %s", async (originType, label) => {
  const container = await render(
    <MemoryReceiptHistory
      receipts={[
        receipt({
          startedByPerson: false,
          originType,
          sourceThreadId: null,
          sourceMessageId: null,
        }),
      ]}
      context={context}
    />,
  );
  expect(container.textContent).toContain(label);
  expect(container.textContent).not.toContain("Marta Bianchi");
  expect(container.querySelector("a")).toBeNull();
});
it("scrolls the last change to history", async () => {
  const container = await render(
    <>
      <MemoryReceiptLatest receipts={three} />
      <MemoryReceiptHistory receipts={three} context={context} />
    </>,
  );
  const history = container.querySelector(".koala-memory-receipt-history")!;
  const scroll = vi.fn();
  Object.defineProperty(history, "scrollIntoView", { value: scroll });
  await act(async () =>
    container.querySelector<HTMLButtonElement>(".koala-memory-receipt-latest")!.click(),
  );
  expect(scroll).toHaveBeenCalledOnce();
});
it.each([
  "Sostituito il 14 novembre, deciso da Marta Bianchi",
  "Confermato il 14 novembre da Marta Bianchi",
])("styles a decision following a fact: %s", async (note) => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown
      renderLink={(_href, label) => label}
    >{`- ~~Il cliente paga a 60 giorni.~~\n  ${note}\n\nUn fatto confermato.\nConfermato il 14 novembre da Marta Bianchi`}</KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelector("del")?.textContent).toBe("Il cliente paga a 60 giorni.");
  expect(container.querySelectorAll(".koala-memory-receipt-note")).toHaveLength(2);
  expect(container.querySelector("del .koala-memory-receipt-note")).toBeNull();
  expect(container.querySelector("li")?.className).toContain("koala-memory-receipt-replaced");
});
it("does not style standalone notes or code and never executes sheet HTML", async () => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown renderLink={(_href, label) => label}>
      {
        "Confermato il 14 novembre da Marta\n\n```\nSostituito il 14 novembre\n```\n\n<script>alert(1)</script>"
      }
    </KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelector(".koala-memory-receipt-note")).toBeNull();
  expect(container.querySelector("script")).toBeNull();
});
it("keeps a confirmed fact unstruck and preserves ordinary hard line breaks", async () => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown renderLink={(_href, label) => label}>
      {
        "- Il cliente paga a 60 giorni.\n  Confermato il 14 novembre da Marta Bianchi\n\nPrima riga.  \nSeconda riga."
      }
    </KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelector("del")).toBeNull();
  expect(container.querySelector(".koala-memory-receipt-note")?.textContent).toContain(
    "Confermato il",
  );
  expect(container.querySelectorAll("br")).toHaveLength(1);
});
it.each([
  "Fact.\nConfermato il contratto con il cliente.",
  "~~Fact.~~\nSostituito il responsabile del progetto.",
  "Fact.\nSostituito il 14 novembre da Marta.",
  "~~Old fact.~~\nCurrent fact.\nSostituito il 14 novembre 2026 da Marta.",
])("keeps ordinary decision-like prose unstyled: %s", async (body) => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown renderLink={(_href, label) => label}>
      {body}
    </KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelector(".koala-memory-receipt-note")).toBeNull();
});
it("styles dated replacements with a year after a struck paragraph", async () => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown renderLink={(_href, label) => label}>
      {"~~Old fact.~~\n\nSostituito il 14 novembre 2026 da Marta."}
    </KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelector(".koala-memory-receipt-note")).not.toBeNull();
});
it("preserves single tildes while striking double tildes", async () => {
  const container = await render(
    <KoalaMemoryReceiptMarkdown renderLink={(_href, label) => label}>
      {"~ordinary~ and ~~replaced~~"}
    </KoalaMemoryReceiptMarkdown>,
  );
  expect(container.querySelectorAll("del")).toHaveLength(1);
  expect(container.textContent).toBe("~ordinary~ and replaced");
});
it("loads history once on open, refreshes after save, and never polls", async () => {
  const sheet = {
    path: "legale/lezioni.md",
    folder: "legale",
    agentName: "Legale",
    title: "Lezioni",
    description: "",
    saidBy: "Marta",
    saidAt: "2026-11-16",
    updatedAt: "2026-11-16",
    revision: "1",
    links: [],
    color: "#2A92FE",
    content: "# Lezioni\n\nTesto",
    body: "Testo",
  };
  const list = vi.fn(async () => ({ receipts: three }));
  const rpc = {
    memorySheets: {
      list: async () => ({ sheets: [sheet], skipped: 0 }),
      read: async () => sheet,
      write: async () => sheet,
    },
    memoryReceipts: { list },
  } as unknown as RpcClient;
  const container = await render(<MemoryPage rpc={rpc} onOpenNavigation={() => {}} />);
  expect(list).toHaveBeenCalledExactlyOnceWith({ path: sheet.path });
  const click = async (text: string) =>
    act(async () =>
      [...container.querySelectorAll("button")].find((b) => b.textContent === text)!.click(),
    );
  await click("Edit");
  await click("Save");
  expect(list).toHaveBeenCalledTimes(2);
  await click("Map");
  expect(container.querySelector(".koala-memory-receipt-history")).toBeNull();
  expect(list).toHaveBeenCalledTimes(2);
});
