// @vitest-environment jsdom
import type { KoalaMemoryAnswerView, KoalaMemorySourceView } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";
import { memorySourcePath } from "./MemoryAsk";
import { MemoryPage } from "./MemoryPage";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null }));
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./MemoryMap", () => ({ MemoryMap: () => <section aria-label="Map of memory sheets" /> }));

const sheet = {
  path: "fornitori/metalli.md",
  folder: "fornitori",
  agentName: "Acquisti",
  title: "Metalli",
  description: "I prezzi dei metalli",
  saidBy: "Dario",
  saidAt: "2026-11-19",
  updatedAt: "2026-11-19",
  revision: "rev-1",
  links: [],
  color: "#2A92FE",
  content: "# Metalli\n\nI prezzi\n\nOttone 7,10",
  body: "Ottone 7,10",
};
const chatSource: KoalaMemorySourceView = {
  key: "message:m1",
  deposit: "chat",
  title: "Riassunto dei prezzi (Acquisti)",
  who: "Acquisti",
  when: "2026-11-19T09:30:00.000Z",
  snippet: "A oggi: barre di ottone 7,10 euro al chilo; acciaio inox 4,20; alluminio 3,15.",
  link: { kind: "message", threadId: "t1", messageId: "m1", seq: 2, botId: "b1", groupId: null },
};
const sheetSource: KoalaMemorySourceView = {
  key: "sheet:fornitori/metalli.md",
  deposit: "foglio",
  title: "Metalli",
  who: "Dario",
  when: "2026-10-30T00:00:00.000Z",
  snippet: "Barre di ottone a 7,35 euro al chilo.",
  link: { kind: "sheet", path: "fornitori/metalli.md" },
};
const answer = (over: Partial<KoalaMemoryAnswerView>): KoalaMemoryAnswerView => ({
  kind: "risposta",
  answer: "Sì: l'ottone costa 7,10 euro al chilo, l'acciaio 4,20 e l'alluminio 3,15.",
  notFound: false,
  sources: [chatSource],
  superseded: [],
  mode: "significato",
  ...over,
});

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});

async function render(options: { enabled?: boolean; reply?: KoalaMemoryAnswerView | "fail" } = {}) {
  const ask = vi.fn(async () => {
    if (options.reply === "fail") throw new Error("down");
    return options.reply ?? answer({});
  });
  const list = vi.fn(async (input: { query?: string }) => ({
    sheets: input.query && !"metalli".includes(input.query.toLowerCase()) ? [] : [sheet],
    skipped: 0,
  }));
  const navigate = vi.fn();
  const rpc = {
    memorySheets: { list, read: vi.fn(async () => sheet), write: vi.fn() },
    ...(options.enabled === undefined
      ? {}
      : { koalaMemory: { status: vi.fn(async () => ({ enabled: options.enabled })), ask } }),
  } as unknown as RpcClient;
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => {
    root.render(
      <MemoryPage
        rpc={rpc}
        onOpenNavigation={() => {}}
        receiptContext={{ bots: [], groups: [], navigate } as never}
      />,
    );
  });
  const field = () => container.querySelector<HTMLInputElement>(".memory-search")!;
  const type = async (value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const submit = async () => {
    await act(async () => {
      container
        .querySelector("form[data-koala-memory-ask]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  };
  return { container, ask, list, navigate, field, type, submit };
}

it("keeps «Search sheets» where the installation has no search of the memory", async () => {
  for (const enabled of [undefined, false]) {
    const { container, field } = await render({ enabled });
    expect(field().placeholder).toBe("Search sheets");
    expect(container.querySelector("[data-koala-memory-ask]")).toBeNull();
  }
});

it("asks a normal question and shows a short answer with who, when, a fragment and a link", async () => {
  const { container, ask, navigate, field, type, submit } = await render({ enabled: true });
  expect(field().placeholder).toBe("Ask the memory");
  await type("Sappiamo quanto ci costano le materie prime?");
  await submit();
  expect(ask).toHaveBeenCalledWith({ question: "Sappiamo quanto ci costano le materie prime?" });
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.textContent).toContain("l'ottone costa 7,10 euro al chilo");
  // A written answer is experimental, and says so above itself.
  expect(panel.querySelector("[data-koala-memory-experimental]")?.textContent).toBe(
    "Experimental answer: check the sources",
  );
  const source = panel.querySelector<HTMLAnchorElement>("a.memory-source")!;
  expect(source.textContent).toContain("Chat");
  expect(source.textContent).toContain("Riassunto dei prezzi (Acquisti)");
  expect(source.textContent).toContain("Acquisti · ");
  expect(source.textContent).toContain("2026");
  expect(source.textContent).toContain("barre di ottone 7,10");
  expect(source.getAttribute("href")).toBe("/app/b1?m=m1&chat=t1");
  await act(async () => source.click());
  expect(navigate).toHaveBeenCalledWith("/app/b1?m=m1&chat=t1");
  // Book and map are still there, under the answer.
  expect(container.textContent).toContain("Metalli");
});

it("says «Non ne abbiamo parlato.» with no source when the agent found nothing", async () => {
  const { container, type, submit } = await render({
    enabled: true,
    reply: answer({ answer: "Non ne abbiamo parlato.", notFound: true, sources: [] }),
  });
  await type("Qual è il prezzo del bronzo?");
  await submit();
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.textContent).toContain("Non ne abbiamo parlato.");
  expect(panel.querySelector(".memory-source")).toBeNull();
  expect(panel.querySelector("[data-koala-memory-experimental]")).toBeNull();
});

it("shows a nearby source as «something close», never as an answer", async () => {
  const { container, type, submit } = await render({
    enabled: true,
    reply: answer({ kind: "vicina", answer: null, sources: [chatSource] }),
  });
  await type("Che penale paga Valtorta quando consegna in ritardo?");
  await submit();
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.textContent).toContain("I did not find this. I found something close:");
  expect(panel.querySelector("[data-koala-memory-experimental]")).toBeNull();
  expect(panel.textContent).not.toContain("These are the places found.");
  expect(panel.querySelectorAll(".memory-source")).toHaveLength(1);
});

it("shows the list of the places found, and no error, when no model is connected", async () => {
  const { container, type, submit } = await render({
    enabled: true,
    reply: answer({
      kind: "elenco",
      answer: null,
      sources: [chatSource, sheetSource],
      mode: "parole",
    }),
  });
  await type("prezzo ottone");
  await submit();
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.querySelector('[role="alert"]')).toBeNull();
  expect(panel.textContent).toContain("These are the places found.");
  expect(panel.textContent).toContain("Search by words only");
  expect(panel.querySelectorAll(".memory-source")).toHaveLength(2);
  // A sheet opens inside the page.
  const sheetButton = panel.querySelector<HTMLButtonElement>("button.memory-source")!;
  await act(async () => sheetButton.click());
  expect(container.textContent).toContain("Ottone 7,10");
});

it("names a replaced source as replaced", async () => {
  const { container, type, submit } = await render({
    enabled: true,
    reply: answer({ superseded: [sheetSource] }),
  });
  await type("Qual è l'ultimo prezzo dell'ottone?");
  await submit();
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.textContent).toContain("Superseded sources");
  expect(panel.querySelector(".memory-source-old")?.textContent).toBe("Superseded");
});

it("closes the answer and says when the memory could not be asked", async () => {
  const { container, type, submit } = await render({ enabled: true, reply: "fail" });
  await type("prezzo ottone");
  await submit();
  const panel = container.querySelector("[data-koala-memory-answer]")!;
  expect(panel.querySelector('[role="alert"]')?.textContent).toContain("Could not ask the memory");
  await act(async () => panel.querySelector<HTMLButtonElement>(".memory-answer-close")!.click());
  expect(container.querySelector("[data-koala-memory-answer]")).toBeNull();
});

it("gives every kind of source its address", () => {
  expect(
    memorySourcePath({
      kind: "message",
      threadId: "t",
      messageId: "m",
      seq: 1,
      botId: null,
      groupId: "g 1",
    }),
  ).toBe("/app/g/g%201?m=m");
  expect(memorySourcePath({ kind: "practice", practiceId: "p1", item: "fact", id: "f" })).toBe(
    "/app/projects/p1",
  );
  expect(
    memorySourcePath({ kind: "note", documentId: "d", botId: "b1", path: "MEMORY.md", line: 3 }),
  ).toBe("/app/b1");
  expect(memorySourcePath({ kind: "sheet", path: "a/b.md" })).toBeNull();
});
