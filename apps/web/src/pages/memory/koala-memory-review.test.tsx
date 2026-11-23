// @vitest-environment jsdom

import type { KoalaKeeperRequestDto, KoalaMemoryCleaningDto } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { KOALA_MEMORY_REVIEW_EVENT, KoalaMemoryReview } from "./koala-memory-review";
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
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null }));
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
  await act(async () => {});
  return container;
}
const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll("button")].find((item) => item.textContent?.includes(name))!;

const contradiction: KoalaKeeperRequestDto = {
  id: "request-1",
  kind: "contradiction",
  first: { path: "legale/contratto.md", revision: "r1", quote: "Dura 12 mesi." },
  second: { path: "amministrazione/fatture.md", revision: "r2", quote: "Dura 24 mesi." },
  document: null,
  question: "Il contratto dura 12 o 24 mesi?",
  botId: null,
  botName: null,
  situation: null,
  proposedRule: null,
  createdAt: "2026-11-19T03:10:00Z",
};
const rule: KoalaKeeperRequestDto = {
  ...contradiction,
  id: "request-2",
  kind: "rule",
  first: { path: "koalamanager/diario.md", revision: null, quote: null },
  second: null,
  question: "Confermi la regola proposta?",
  botId: "bot-1",
  botName: "Koala Manager",
  situation: "Quando scrivi un collegamento.",
  proposedRule: "Scrivi i collegamenti come [[cartella/foglio]].",
};

function keeper(requests: KoalaKeeperRequestDto[], cleanings: KoalaMemoryCleaningDto[] = []) {
  return {
    requests: vi.fn(async () => ({ requests })),
    resolve: vi.fn(async () => ({ ok: true as const, checkId: null })),
    cleanings: vi.fn(async () => ({ cleanings })),
    undoCleaning: vi.fn(async () => ({
      ok: true as const,
      mode: "restored" as const,
      linksLeft: 0,
    })),
  };
}

const notesCleaning: KoalaMemoryCleaningDto = {
  id: "cleaning-1",
  target: "document",
  path: "MEMORY.md",
  document: { botName: "Luca", scope: "bot", name: "MEMORY.md", chatTitle: "Preventivi" },
  original: null,
  removedCount: 2,
  rewrittenCount: 0,
  bytesBefore: 400,
  bytesAfter: 250,
  removed: [
    {
      text: "Per Bianchi il pagamento è a 30 giorni.",
      reason: "duplicate",
      kept: "Bianchi paga a 30 giorni.",
    },
    {
      text: "Il prezzo dell'ottone è 6,95 euro al chilo.",
      reason: "superseded",
      kept: "Il prezzo dell'ottone è 7,10 euro al chilo.",
    },
  ],
  createdAt: "2026-11-23T03:10:00Z",
};
const sheetCleaning: KoalaMemoryCleaningDto = {
  ...notesCleaning,
  id: "cleaning-2",
  target: "sheet",
  path: "legale/copia.md",
  document: null,
  original: "legale/contratto.md",
  removedCount: 1,
  removed: [],
};

it("lists each cleaning with what went and why, and brings one back with a button", async () => {
  const api = keeper(
    [
      {
        ...contradiction,
        id: "request-3",
        first: { path: "MEMORY.md", revision: "4", quote: "Lo sconto è del 5%." },
        second: { path: "MEMORY.md", revision: "4", quote: "Lo sconto è dell'8%." },
        document: { botName: null, scope: "user", name: "clienti.md", chatTitle: null },
        question: "Quale sconto vale?",
      },
    ],
    [notesCleaning, sheetCleaning],
  );
  const opened = vi.fn();
  const container = await render(
    <KoalaMemoryReview
      rpc={{ memoryKeeper: api } as unknown as RpcClient}
      sheetPaths={new Set(["legale/contratto.md"])}
      onOpenSheet={opened}
    />,
  );
  expect(container.textContent).toContain("To review3");
  await act(async () => button(container, "To review").click());
  const items = [...container.querySelectorAll("li.koala-memory-review-item")] as HTMLElement[];
  // A question about two notes names whose notes they are, never a stored path.
  expect(items[0]!.textContent).toContain("Two notes disagree");
  expect(items[0]!.textContent).toContain("Common memory · clienti.md");
  expect(items[0]!.querySelectorAll("button")).toHaveLength(2);
  expect(items[1]!.textContent).toContain("Cleaning: 2 entries removed");
  expect(items[1]!.textContent).toContain("Notes of Luca, in chat «Preventivi»");
  expect(items[1]!.textContent).toContain("Duplicate");
  expect(items[1]!.textContent).toContain("Per Bianchi il pagamento è a 30 giorni.");
  expect(items[1]!.textContent).toContain("Replaced by a newer value");
  expect(items[1]!.textContent).toContain("Il prezzo dell'ottone è 7,10 euro al chilo.");
  expect(items[2]!.textContent).toContain("legale/copia.md");
  expect(items[2]!.textContent).toContain("Identical copy of");
  await act(async () => button(items[2]!, "legale/contratto.md").click());
  expect(opened).toHaveBeenCalledWith("legale/contratto.md");
  await act(async () => button(items[1]!, "Bring back").click());
  expect(api.undoCleaning).toHaveBeenCalledWith({ id: "cleaning-1" });
  expect(container.textContent).not.toContain("Notes of Luca");
  expect(container.textContent).toContain("To review2");
  // A refused undo says so and keeps the cleaning on the screen.
  api.undoCleaning.mockRejectedValueOnce(new Error("conflict"));
  await act(async () =>
    button(container.querySelector("[data-koala-memory-cleaning=sheet]")!, "Bring back").click(),
  );
  expect(container.textContent).toContain("Could not bring the cleaning back. Try again.");
  expect(container.textContent).toContain("legale/copia.md");
});

it("shows each question with its two sources and changes no sheet", async () => {
  const api = keeper([contradiction, rule]);
  const opened = vi.fn();
  const answered = vi.fn();
  window.addEventListener(KOALA_MEMORY_REVIEW_EVENT, answered);
  cleanups.push(() => window.removeEventListener(KOALA_MEMORY_REVIEW_EVENT, answered));
  const container = await render(
    <KoalaMemoryReview
      rpc={{ memoryKeeper: api } as unknown as RpcClient}
      sheetPaths={new Set(["legale/contratto.md", "amministrazione/fatture.md"])}
      onOpenSheet={opened}
    />,
  );
  expect(container.textContent).toContain("To review2");
  await act(async () => button(container, "To review").click());
  expect(container.textContent).toContain("Il contratto dura 12 o 24 mesi?");
  expect(container.textContent).toContain("Dura 12 mesi.");
  expect(container.textContent).toContain("Dura 24 mesi.");
  expect(container.textContent).toContain("Proposed rule for Koala Manager");
  await act(async () => button(container, "amministrazione/fatture.md").click());
  expect(opened).toHaveBeenCalledWith("amministrazione/fatture.md");
  // A rule is confirmed; a content question is done or kept, never confirmed.
  const items = container.querySelectorAll("li.koala-memory-review-item");
  expect(items[0]!.textContent).toContain("Done");
  expect(items[0]!.textContent).not.toContain("Confirm");
  expect(items[1]!.textContent).toContain("Confirm");
  await act(async () => button(items[1] as HTMLElement, "Confirm").click());
  expect(api.resolve).toHaveBeenCalledWith({ id: "request-2", answer: "confirmed" });
  await act(async () => button(container, "Leave as it is").click());
  expect(api.resolve).toHaveBeenLastCalledWith({ id: "request-1", answer: "kept" });
  expect(answered).toHaveBeenCalledTimes(2);
  expect(container.querySelector("[data-koala-memory-review]")).toBeNull();
});

it("stays out of the way when nothing waits or the keeper is not there", async () => {
  expect(
    (
      await render(
        <KoalaMemoryReview
          rpc={{ memoryKeeper: keeper([]) } as unknown as RpcClient}
          sheetPaths={new Set()}
          onOpenSheet={() => {}}
        />,
      )
    ).textContent,
  ).toBe("");
  expect(
    (
      await render(
        <KoalaMemoryReview rpc={{} as RpcClient} sheetPaths={new Set()} onOpenSheet={() => {}} />,
      )
    ).textContent,
  ).toBe("");
});

it("opens a sheet from a wiki link in the text, and leaves a broken one as written", async () => {
  const sheet = (path: string, title: string, body: string) => ({
    path,
    folder: path.split("/")[0]!,
    agentName: "Koala",
    title,
    description: "",
    saidBy: null,
    saidAt: null,
    updatedAt: "2026-11-19",
    revision: `rev-${path}`,
    links: [],
    color: "#8A8A8A",
    content: body,
    body,
  });
  const diary = sheet(
    "koalamanager/diario.md",
    "Diario",
    "Vedi [[legale/limiti|i limiti]] e [[manca-del-tutto]].",
  );
  const limits = sheet("legale/limiti.md", "Limiti", "Cautele inventate.");
  const read = vi.fn(async ({ path }: { path: string }) => (path === diary.path ? diary : limits));
  const rpc = {
    memorySheets: {
      list: vi.fn(async () => ({ sheets: [diary, limits], skipped: 0 })),
      read,
      write: vi.fn(),
    },
    memoryReceipts: { list: vi.fn(async () => ({ receipts: [] })) },
  } as unknown as RpcClient;
  const container = await render(
    <MemoryPage
      rpc={rpc}
      onOpenNavigation={() => {}}
      sheetPath={diary.path}
      onSheetPath={() => {}}
    />,
  );
  await act(async () => {});
  const link = [...container.querySelectorAll(".memory-inline-link")].find(
    (item) => item.textContent === "i limiti",
  );
  expect(link).toBeTruthy();
  expect(container.textContent).toContain("[[manca-del-tutto]]");
});
